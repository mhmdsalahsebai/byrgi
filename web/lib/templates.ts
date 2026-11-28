// One-click deploy templates. Each one is a preset for the regular deploy
// form: the quick-start page posts these values (plus the project, server and
// name the user picks) to the same `deploy` action, and "Customize" opens the
// full form with them filled in. Nothing here is trusted by the API; it
// validates the resulting spec like any other deploy.

export type TemplateTier = "cpu" | "gpu-16" | "gpu-24" | "gpu-48" | "gpu-80" | "cpu-big";

export type Template = {
  id: string;
  name: string;
  /** Default service name. */
  service: string;
  publisher: string;
  summary: string;
  tier: TemplateTier;
  /** Free-form hardware line shown on the card. */
  hardware: string;
  /** Minimum VRAM per GPU in GiB (0 = no GPU needed). Used to pick a server. */
  minVramGiB: number;
  /** Minimum free disk on the server in GiB. */
  minDiskGiB: number;
  license: string;
  /** The model is gated on Hugging Face: the project needs an HF_TOKEN secret. */
  gated?: boolean;
  /** Extra notes shown under the card. */
  note?: string;
  kind: "model" | "app";
  /** Deploy form fields (same names as DeployForm). */
  values: Record<string, string>;
};

export const TIER_LABEL: Record<TemplateTier, string> = {
  cpu: "No GPU",
  "gpu-16": "1 GPU · 16 GB",
  "gpu-24": "1 GPU · 24 GB",
  "gpu-48": "1 GPU · 48 GB",
  "gpu-80": "1 GPU · 80 GB",
  "cpu-big": "CPU · huge disk",
};

const vllm = (hf_repo: string, extra: Record<string, string> = {}) => ({ source: "huggingface", hf_repo, gpu_count: "1", ...extra });

export const TEMPLATES: Template[] = [
  {
    id: "smollm2-360m-cpu", name: "SmolLM2 360M Instruct", service: "smollm", publisher: "huggingface",
    summary: "A tiny chat model that runs on any server without a GPU. Good for trying the gateway, keys and playground end to end.",
    tier: "cpu", hardware: "Any CPU · ~2 GB RAM", minVramGiB: 0, minDiskGiB: 5, license: "Apache-2.0", kind: "model",
    values: vllm("HuggingFaceTB/SmolLM2-360M-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "4096" }),
  },
  {
    id: "qwen3-0.6b-cpu", name: "Qwen3 0.6B", service: "qwen-tiny", publisher: "qwen",
    summary: "Small reasoning model with tool calling. Runs on CPU; slow, but useful for wiring agents before you have a GPU.",
    tier: "cpu", hardware: "Any CPU · ~4 GB RAM", minVramGiB: 0, minDiskGiB: 6, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-0.6B", { cpu: "on", gpu_count: "0", max_model_len: "8192", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "qwen3-8b", name: "Qwen3 8B", service: "qwen", publisher: "qwen",
    summary: "Strong general model for chat, coding and agents, with tool calling. The usual first pick for a single 24 GB GPU.",
    tier: "gpu-24", hardware: "1× 24 GB GPU (L4, A10, 4090)", minVramGiB: 22, minDiskGiB: 25, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-8B", { max_model_len: "16384", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "phi-4-mini", name: "Phi-4 mini Instruct", service: "phi", publisher: "microsoft",
    summary: "3.8B model with a 128k context window. Fits a 16 GB GPU and is quick for summarizing and extraction.",
    tier: "gpu-16", hardware: "1× 16 GB GPU (T4, A4000)", minVramGiB: 15, minDiskGiB: 15, license: "MIT", kind: "model",
    values: vllm("microsoft/Phi-4-mini-instruct", { max_model_len: "16384" }),
  },
  {
    id: "deepseek-r1-qwen-7b", name: "DeepSeek R1 Distill Qwen 7B", service: "deepseek-r1", publisher: "deepseek",
    summary: "Reasoning model distilled from DeepSeek R1. Thinks step by step before answering; good at math and code.",
    tier: "gpu-24", hardware: "1× 24 GB GPU", minVramGiB: 22, minDiskGiB: 25, license: "MIT", kind: "model",
    values: vllm("deepseek-ai/DeepSeek-R1-Distill-Qwen-7B", { max_model_len: "16384", extra_args: "--reasoning-parser\ndeepseek_r1" }),
  },
  {
    id: "llama-3.1-8b", name: "Llama 3.1 8B Instruct", service: "llama", publisher: "meta",
    summary: "Meta's widely supported 8B model. Gated: accept the license on Hugging Face and add an HF_TOKEN secret first.",
    tier: "gpu-24", hardware: "1× 24 GB GPU", minVramGiB: 22, minDiskGiB: 25, license: "Llama 3.1 Community", gated: true, kind: "model",
    values: vllm("meta-llama/Llama-3.1-8B-Instruct", { max_model_len: "16384", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "gemma-3-12b", name: "Gemma 3 12B", service: "gemma", publisher: "gemma",
    summary: "Google's open model, multilingual and good at writing. Gated: accept the license on Hugging Face and add HF_TOKEN.",
    tier: "gpu-48", hardware: "1× 48 GB GPU (L40S, A6000)", minVramGiB: 40, minDiskGiB: 35, license: "Gemma", gated: true, kind: "model",
    values: vllm("google/gemma-3-12b-it", { max_model_len: "16384", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "gpt-oss-20b", name: "gpt-oss 20B", service: "gpt-oss", publisher: "openai",
    summary: "OpenAI's open-weight mixture-of-experts model (3.6B active). Reasoning and tool use; runs on a single 24 GB+ GPU.",
    tier: "gpu-24", hardware: "1× 24 GB GPU or larger", minVramGiB: 22, minDiskGiB: 20, license: "Apache-2.0", kind: "model",
    values: vllm("openai/gpt-oss-20b"),
  },
  {
    id: "qwen3-30b-a3b", name: "Qwen3 30B A3B", service: "qwen-moe", publisher: "qwen",
    summary: "Mixture-of-experts model with 3B active parameters: near 30B quality at small-model speed. Needs an 80 GB GPU.",
    tier: "gpu-80", hardware: "1× 80 GB GPU (A100, H100)", minVramGiB: 75, minDiskGiB: 70, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-30B-A3B", { max_model_len: "32768", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "kimi-k3-c", name: "Kimi K3 in C (CPU)", service: "kimi-k3", publisher: "kimi",
    summary: "The full 2.78T-parameter Kimi K3 on CPU, no GPU, via the kimi-k3-in-c engine, wrapped in an OpenAI-compatible API. An experiment: seconds per token.",
    tier: "cpu-big", hardware: "AVX2 CPU · 32 GB+ RAM · 1.7 TB disk", minVramGiB: 0, minDiskGiB: 1750, license: "Apache-2.0 (engine) · model license on HF", kind: "app",
    note: "The first start downloads 1.56 TB of weights and packs a 109 GB trunk into the k3model volume, which takes hours. Each reply takes minutes. Apps in the same environment call it at http://kimi-k3:8000/v1.",
    values: {
      image: "ghcr.io/mhmdsalahsebai/byrgi-kimi-k3-c:2.0.0",
      port: "8000",
      env: "K3_PRESET=desktop\nK3_MAX_TOKENS=256",
      volumes: "k3model:/models",
    },
  },
];

export const templateById = (id?: string) => TEMPLATES.find((t) => t.id === id);

/** GiB from the API's byte counts (which may arrive as strings). */
const toGiB = (b: string | number | undefined) => Number(b ?? 0) / 1024 ** 3;

type ServerLike = {
  id: string; status: string;
  capabilities: { gpus?: { memory_total_bytes: string | number }[]; disk_free_bytes?: string | number };
};

/** Why a server cannot run the template, or null when it fits. */
export function misfit(t: Template, s: ServerLike): string | null {
  const gpus = s.capabilities.gpus ?? [];
  if (t.minVramGiB > 0) {
    if (gpus.length === 0) return "no GPU";
    const vram = Math.max(...gpus.map((g) => toGiB(g.memory_total_bytes)));
    if (vram < t.minVramGiB) return `GPU has ${Math.round(vram)} GB, needs ${t.minVramGiB} GB`;
  }
  const disk = toGiB(s.capabilities.disk_free_bytes);
  if (s.capabilities.disk_free_bytes !== undefined && disk < t.minDiskGiB) return `${Math.round(disk)} GB free disk, needs ${t.minDiskGiB} GB`;
  return null;
}
