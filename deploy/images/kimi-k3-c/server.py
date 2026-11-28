#!/usr/bin/env python3
"""OpenAI-compatible wrapper around the kimi-k3-in-c CLI (stdlib only).

The engine has no server of its own, so each chat request runs one turn of
`k3 --chat`: the earlier messages go into a --history JSONL file, the last
user message is typed into the REPL, and the reply is read back from the
history file (or from the <response> block on stdout).

On start it downloads the checkpoint and packs the trunk into /models if they
are missing. The HTTP port opens immediately; until the model is ready,
/health and chat requests answer 503 with the current stage.

Environment:
  K3_API_KEY        bearer token required by /v1/*; unset = no auth (internal network only)
  K3_MODEL_NAME     model id reported by /v1/models (default kimi-k3)
  K3_PRESET         laptop | desktop | workstation | server | max | ultra (default desktop)
  K3_MAX_TOKENS     default and ceiling for max_tokens (default 256, engine ceiling 4096)
  K3_TIMEOUT        seconds per request (default 21600)
  K3_SYSTEM         system prompt when the request has none
  K3_SKIP_PREPARE   1 = do not download/pack (weights already in place)
  HF_TOKEN          optional, for faster Hugging Face downloads
"""

import hmac
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL_DIR = os.environ.get("K3_MODEL_DIR", "/models/k3model")
TRUNK_DIR = os.environ.get("K3_TRUNK_DIR", "/models/k3trunk")
SCRIPTS = "/opt/k3/scripts"
NAME = os.environ.get("K3_MODEL_NAME", "kimi-k3")
PRESET = os.environ.get("K3_PRESET", "desktop")
MAX_TOKENS = max(1, min(4096, int(os.environ.get("K3_MAX_TOKENS", "256"))))
TIMEOUT = int(os.environ.get("K3_TIMEOUT", str(6 * 3600)))
DEFAULT_SYSTEM = os.environ.get("K3_SYSTEM", "You are a helpful assistant.")
API_KEY = os.environ.get("K3_API_KEY", "")

state = {"stage": "starting", "error": None}
generate_lock = threading.Lock()  # the engine uses the whole machine; one request at a time


def log(*a):
    print("[k3-server]", *a, file=sys.stderr, flush=True)


def prepare():
    try:
        if os.environ.get("K3_SKIP_PREPARE") != "1":
            if not os.path.exists(os.path.join(MODEL_DIR, ".k3_hf_verified")):
                state["stage"] = "downloading weights (1.56 TB; resumable)"
                log(state["stage"])
                subprocess.run([f"{SCRIPTS}/download-model.sh", MODEL_DIR], check=True)
            if not os.path.exists(os.path.join(TRUNK_DIR, "trunk.bin")):
                state["stage"] = "packing trunk (~109 GB)"
                log(state["stage"])
                subprocess.run([f"{SCRIPTS}/pack-trunk.sh", MODEL_DIR, TRUNK_DIR], check=True)
        state["stage"] = "ready"
        log("ready")
    except Exception as e:  # stays up so /health can say what went wrong
        state["stage"], state["error"] = "failed", str(e)
        log("prepare failed:", e)


def text_of(content):
    """OpenAI content: a string or a list of parts; only text is supported."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(p.get("text", "") for p in content if isinstance(p, dict) and p.get("type") == "text")
    return ""


def one_line(s):
    # The REPL reads one line per turn (getline), so newlines would split the message.
    return re.sub(r"\s*\n\s*", " ", s).strip()


def run_turn(messages, max_tokens, sampling, think):
    system = DEFAULT_SYSTEM
    turns = []
    for m in messages:
        role, content = m.get("role"), text_of(m.get("content"))
        if role in ("system", "developer"):
            system = content if not turns else system
        elif role in ("user", "assistant"):
            turns.append({"role": role, "content": content})
    if not turns or turns[-1]["role"] != "user":
        raise ValueError("the last message must be from the user")
    # History must alternate user/assistant after the system record: merge repeats.
    while turns and turns[0]["role"] == "assistant":  # the transcript must start with the user
        turns.pop(0)
    merged = []
    for t in turns[:-1]:
        if merged and merged[-1]["role"] == t["role"]:
            merged[-1]["content"] += "\n\n" + t["content"]
        else:
            merged.append(dict(t))
    if merged and merged[-1]["role"] == "user":
        merged.append({"role": "assistant", "content": ""})
    system = one_line(system)

    with tempfile.TemporaryDirectory() as tmp:
        hist = os.path.join(tmp, "history.jsonl")
        with open(hist, "w") as f:
            for rec in [{"role": "system", "content": system}] + merged:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        cmd = ["k3", MODEL_DIR, "--trunk", TRUNK_DIR, "--preset", PRESET, "--tok", MODEL_DIR,
               "--chat", "--system", system, "--history", hist, "--incremental",
               "--gen", str(max_tokens), "--out", os.path.join(tmp, "run.json")]
        for flag, key in (("--temperature", "temperature"), ("--top-p", "top_p"), ("--top-k", "top_k"), ("--seed", "seed")):
            if sampling.get(key) is not None:
                cmd += [flag, str(sampling[key])]
        if not think:
            cmd.append("--no-think")
        stdin = one_line(turns[-1]["content"]) + "\n/exit\n"
        t0 = time.time()
        p = subprocess.run(cmd, input=stdin, capture_output=True, text=True, timeout=TIMEOUT, cwd=tmp)
        log(f"turn finished in {time.time() - t0:.0f}s, exit {p.returncode}")
        if p.returncode not in (0,):
            raise RuntimeError(f"k3 exited with {p.returncode}: {(p.stderr or p.stdout)[-2000:]}")

        # Preferred: the assistant record the engine appended to the history file.
        try:
            with open(hist) as f:
                recs = [json.loads(l) for l in f if l.strip()]
            if len(recs) > len(merged) + 1 and recs[-1].get("role") == "assistant":
                return recs[-1].get("content", ""), recs[-1].get("reasoning_content") or None
        except (OSError, ValueError):
            pass
        # Fallback: the canonical record printed on stdout.
        out = p.stdout
        resp = re.findall(r"<response>(.*?)</response>", out, re.S)
        thought = re.findall(r"<think>(.*?)</think>", out, re.S)
        if resp:
            return resp[-1].strip(), (thought[-1].strip() if thought else None)
        raise RuntimeError("could not find the reply in the engine output")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        log(self.address_string(), fmt % args)

    def send(self, code, body, headers=None):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def error(self, code, msg, typ="invalid_request_error"):
        self.send(code, {"error": {"message": msg, "type": typ}})

    def authorized(self):
        if not API_KEY:
            return True
        got = self.headers.get("Authorization", "")
        return hmac.compare_digest(got.encode(), f"Bearer {API_KEY}".encode())

    def do_GET(self):
        if self.path == "/health":
            ok = state["stage"] == "ready"
            return self.send(200 if ok else 503, {"status": state["stage"], "error": state["error"], "busy": generate_lock.locked()})
        if not self.authorized():
            return self.error(401, "invalid API key", "authentication_error")
        if self.path == "/v1/models":
            return self.send(200, {"object": "list", "data": [{"id": NAME, "object": "model", "owned_by": "kimi-k3-in-c"}]})
        self.error(404, "not found")

    def do_POST(self):
        if self.path != "/v1/chat/completions":
            return self.error(404, "not found")
        if not self.authorized():
            return self.error(401, "invalid API key", "authentication_error")
        if state["stage"] != "ready":
            return self.error(503, f"model not ready: {state['stage']}" + (f" ({state['error']})" if state["error"] else ""), "server_error")
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if n > 4 << 20:
                return self.error(413, "request too large")
            req = json.loads(self.rfile.read(n) or b"{}")
        except ValueError:
            return self.error(400, "invalid JSON")
        max_tokens = min(MAX_TOKENS, int(req.get("max_completion_tokens") or req.get("max_tokens") or MAX_TOKENS))
        sampling = {k: req.get(k) for k in ("temperature", "top_p", "top_k", "seed")}
        think = req.get("reasoning_effort") not in ("none", "minimal")
        with generate_lock:
            try:
                content, reasoning = run_turn(req.get("messages") or [], max_tokens, sampling, think)
            except ValueError as e:
                return self.error(400, str(e))
            except subprocess.TimeoutExpired:
                return self.error(504, "generation timed out", "server_error")
            except Exception as e:
                return self.error(500, str(e), "server_error")
        msg = {"role": "assistant", "content": content}
        if reasoning:
            msg["reasoning_content"] = reasoning
        rid, created = f"chatcmpl-{uuid.uuid4().hex}", int(time.time())
        usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}  # the CLI does not report counts here
        if req.get("stream"):
            # Not token streaming: the whole reply arrives as one chunk once it is done.
            chunks = [
                {"id": rid, "object": "chat.completion.chunk", "created": created, "model": NAME,
                 "choices": [{"index": 0, "delta": msg, "finish_reason": None}]},
                {"id": rid, "object": "chat.completion.chunk", "created": created, "model": NAME,
                 "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": usage},
            ]
            data = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n"
            raw = data.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        self.send(200, {"id": rid, "object": "chat.completion", "created": created, "model": NAME,
                        "choices": [{"index": 0, "message": msg, "finish_reason": "stop"}], "usage": usage})


def main():
    threading.Thread(target=prepare, daemon=True).start()
    port = int(os.environ.get("PORT", "8000"))
    log(f"listening on :{port} (model {NAME}, preset {PRESET}, auth {'on' if API_KEY else 'off'})")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
