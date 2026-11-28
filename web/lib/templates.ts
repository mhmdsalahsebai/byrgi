// One-click deploy templates. Each one is a preset for the regular deploy
// form: the quick-start page posts these values (plus the project, server and
// name the user picks) to the same `deploy` action, and "Customize" opens the
// full form with them filled in. Nothing here is trusted by the API; it
// validates the resulting spec like any other deploy.

export type TemplateTier = "cpu" | "gpu-16" | "gpu-24" | "gpu-48" | "gpu-80" | "cpu-big";

/** Section the card is listed under on the Quick start tab. */
export type TemplateGroup = "cpu" | "pii" | "gpu" | "code" | "vision" | "experimental";

export const GROUP_LABEL: Record<TemplateGroup, { title: string; blurb: string }> = {
  cpu: { title: "Runs on CPU", blurb: "No GPU needed. Small models for demos, agents wiring and light workloads; expect a few tokens per second." },
  pii: { title: "PII redaction", blurb: "Strip names, emails, phone numbers, addresses and IDs from text before it reaches another model or your logs. All run on CPU." },
  gpu: { title: "GPU models", blurb: "Larger general-purpose models for a single GPU." },
  code: { title: "Coding", blurb: "Models tuned for writing, explaining and fixing code; use them behind an editor plugin or a coding agent." },
  vision: { title: "Vision", blurb: "Read images as well as text: screenshots, charts, scanned documents and photos, through the same chat API." },
  experimental: { title: "Experiments", blurb: "Unusual setups that work, slowly." },
};

export type Template = {
  id: string;
  group: TemplateGroup;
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
    id: "smollm2-360m-cpu", group: "cpu", name: "SmolLM2 360M Instruct", service: "smollm", publisher: "huggingface",
    summary: "A tiny chat model that runs on any server without a GPU. Good for trying the gateway, keys and playground end to end.",
    tier: "cpu", hardware: "Any CPU · ~2 GB RAM", minVramGiB: 0, minDiskGiB: 5, license: "Apache-2.0", kind: "model",
    values: vllm("HuggingFaceTB/SmolLM2-360M-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "4096" }),
  },
  {
    id: "qwen3-0.6b-cpu", group: "cpu", name: "Qwen3 0.6B", service: "qwen-tiny", publisher: "qwen",
    summary: "Small reasoning model with tool calling. Runs on CPU; slow, but useful for wiring agents before you have a GPU.",
    tier: "cpu", hardware: "Any CPU · ~4 GB RAM", minVramGiB: 0, minDiskGiB: 6, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-0.6B", { cpu: "on", gpu_count: "0", max_model_len: "8192", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "qwen3-1.7b-cpu", group: "cpu", name: "Qwen3 1.7B", service: "qwen-small", publisher: "qwen",
    summary: "The sweet spot for CPU: noticeably smarter than 0.6B, with thinking mode and tool calling, and still quick enough to chat with.",
    tier: "cpu", hardware: "4+ cores · ~6 GB RAM", minVramGiB: 0, minDiskGiB: 10, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-1.7B", { cpu: "on", gpu_count: "0", max_model_len: "8192", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "qwen3-4b-cpu", group: "cpu", name: "Qwen3 4B", service: "qwen-4b", publisher: "qwen",
    summary: "The most capable model here that still runs without a GPU. Good for agents and extraction when you can wait a little per reply.",
    tier: "cpu", hardware: "8+ cores · ~12 GB RAM", minVramGiB: 0, minDiskGiB: 15, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-4B", { cpu: "on", gpu_count: "0", max_model_len: "8192", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "smollm2-1.7b-cpu", group: "cpu", name: "SmolLM2 1.7B Instruct", service: "smollm-1b", publisher: "huggingface",
    summary: "Hugging Face's larger SmolLM2. Fully open training data, solid at summarizing and rewriting, light on RAM.",
    tier: "cpu", hardware: "4+ cores · ~5 GB RAM", minVramGiB: 0, minDiskGiB: 9, license: "Apache-2.0", kind: "model",
    values: vllm("HuggingFaceTB/SmolLM2-1.7B-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "smollm3-3b-cpu", group: "cpu", name: "SmolLM3 3B", service: "smollm3", publisher: "huggingface",
    summary: "3B model with long context, a reasoning mode and six languages (English, French, Spanish, German, Italian, Portuguese).",
    tier: "cpu", hardware: "8+ cores · ~10 GB RAM", minVramGiB: 0, minDiskGiB: 12, license: "Apache-2.0", kind: "model",
    values: vllm("HuggingFaceTB/SmolLM3-3B", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "granite-4.0-micro-cpu", group: "cpu", name: "Granite 4.0 Micro", service: "granite", publisher: "ibm",
    summary: "IBM's 3B enterprise model: instruction following, tool calling and RAG, trained on license-cleared data.",
    tier: "cpu", hardware: "8+ cores · ~10 GB RAM", minVramGiB: 0, minDiskGiB: 12, license: "Apache-2.0", kind: "model",
    values: vllm("ibm-granite/granite-4.0-micro", { cpu: "on", gpu_count: "0", max_model_len: "8192", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "phi-4-mini-cpu", group: "cpu", name: "Phi-4 mini (CPU)", service: "phi-cpu", publisher: "microsoft",
    summary: "The same 3.8B Phi-4 mini as the GPU template, on CPU. Strong at math and reasoning for its size; slow but usable.",
    tier: "cpu", hardware: "8+ cores · ~12 GB RAM", minVramGiB: 0, minDiskGiB: 14, license: "MIT", kind: "model",
    values: vllm("microsoft/Phi-4-mini-instruct", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "llama-3.2-1b-cpu", group: "cpu", name: "Llama 3.2 1B Instruct", service: "llama-1b", publisher: "meta",
    summary: "Meta's small Llama, multilingual and fast on CPU. Gated: accept the license on Hugging Face and add an HF_TOKEN secret first.",
    tier: "cpu", hardware: "4+ cores · ~4 GB RAM", minVramGiB: 0, minDiskGiB: 8, license: "Llama 3.2 Community", gated: true, kind: "model",
    values: vllm("meta-llama/Llama-3.2-1B-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "8192", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "llama-3.2-3b-cpu", group: "cpu", name: "Llama 3.2 3B Instruct", service: "llama-3b", publisher: "meta",
    summary: "Better answers than the 1B with tool calling, still CPU-friendly. Gated: accept the license on Hugging Face and add HF_TOKEN.",
    tier: "cpu", hardware: "8+ cores · ~10 GB RAM", minVramGiB: 0, minDiskGiB: 12, license: "Llama 3.2 Community", gated: true, kind: "model",
    values: vllm("meta-llama/Llama-3.2-3B-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "8192", hf_token_secret: "HF_TOKEN", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nllama3_json" }),
  },
  {
    id: "gemma-3-1b-cpu", group: "cpu", name: "Gemma 3 1B", service: "gemma-1b", publisher: "gemma",
    summary: "Google's smallest Gemma 3 chat model, 32k context. Gated: accept the license on Hugging Face and add HF_TOKEN.",
    tier: "cpu", hardware: "4+ cores · ~4 GB RAM", minVramGiB: 0, minDiskGiB: 8, license: "Gemma", gated: true, kind: "model",
    values: vllm("google/gemma-3-1b-it", { cpu: "on", gpu_count: "0", max_model_len: "8192", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "lfm2-1.2b-cpu", group: "cpu", name: "LFM2 1.2B", service: "lfm2", publisher: "liquid",
    summary: "Liquid AI's hybrid model built for on-device use. Among the fastest per token on CPU at this size, with 32k context.",
    tier: "cpu", hardware: "4+ cores · ~4 GB RAM", minVramGiB: 0, minDiskGiB: 6, license: "LFM Open License v1.0", kind: "model",
    values: vllm("LiquidAI/LFM2-1.2B", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "distil-pii-llama-1b", group: "pii", name: "Distil PII · Llama 3.2 1B", service: "pii", publisher: "meta",
    summary: "Small LLM fine-tuned by Distil Labs to redact PII. Returns JSON with redacted_text (e.g. [PERSON], [EMAIL], [CARD_LAST4:1234]) and the entities it replaced.",
    tier: "cpu", hardware: "4+ cores · ~4 GB RAM", minVramGiB: 0, minDiskGiB: 8, license: "Llama 3.2 Community", kind: "model",
    note: "Send the redaction task prompt from the model card as the system message and the text as the user message. English only.",
    values: vllm("distil-labs/Distil-PII-Llama-3.2-1B-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "distil-pii-llama-3b", group: "pii", name: "Distil PII · Llama 3.2 3B", service: "pii-3b", publisher: "meta",
    summary: "The larger Distil Labs redactor: same JSON output and policy as the 1B, more accurate on messy text such as chats, tickets and logs.",
    tier: "cpu", hardware: "8+ cores · ~10 GB RAM", minVramGiB: 0, minDiskGiB: 12, license: "Llama 3.2 Community", kind: "model",
    note: "Send the redaction task prompt from the model card as the system message and the text as the user message. English only.",
    values: vllm("distil-labs/Distil-PII-Llama-3.2-3B-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "distil-pii-gemma-270m", group: "pii", name: "Distil PII · Gemma 3 270M", service: "pii-tiny", publisher: "gemma",
    summary: "The tiniest Distil Labs redactor. Fast on any CPU; use it for high-volume, simple text and check its output on your data.",
    tier: "cpu", hardware: "Any CPU · ~2 GB RAM", minVramGiB: 0, minDiskGiB: 5, license: "Gemma", kind: "model",
    note: "Send the redaction task prompt from the model card as the system message and the text as the user message. English only.",
    values: vllm("distil-labs/Distil-PII-gemma-3-270m-it", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "presidio-analyzer", group: "pii", name: "Presidio Analyzer", service: "presidio-analyzer", publisher: "microsoft",
    summary: "Microsoft Presidio's detection API: NER plus pattern recognizers for 30+ entity types (credit cards, IBANs, SSNs, emails...). Not an LLM; deterministic and fast.",
    tier: "cpu", hardware: "Any CPU · ~2 GB RAM", minVramGiB: 0, minDiskGiB: 5, license: "MIT", kind: "app",
    note: "POST /analyze with {\"text\": ..., \"language\": \"en\"}. Apps in the same environment call it at http://presidio-analyzer:3000. Pair it with Presidio Anonymizer to replace what it finds.",
    values: { image: "mcr.microsoft.com/presidio-analyzer:2.2.362", port: "3000" },
  },
  {
    id: "presidio-anonymizer", group: "pii", name: "Presidio Anonymizer", service: "presidio-anonymizer", publisher: "microsoft",
    summary: "Replaces, masks, hashes or encrypts the spans Presidio Analyzer finds. Deploy both to get a full redaction pipeline.",
    tier: "cpu", hardware: "Any CPU · ~512 MB RAM", minVramGiB: 0, minDiskGiB: 2, license: "MIT", kind: "app",
    note: "POST /anonymize with the text and the analyzer's results. Apps in the same environment call it at http://presidio-anonymizer:3000.",
    values: { image: "mcr.microsoft.com/presidio-anonymizer:2.2.362", port: "3000" },
  },
  {
    id: "qwen3-8b", group: "gpu", name: "Qwen3 8B", service: "qwen", publisher: "qwen",
    summary: "Strong general model for chat, coding and agents, with tool calling. The usual first pick for a single 24 GB GPU.",
    tier: "gpu-24", hardware: "1× 24 GB GPU (L4, A10, 4090)", minVramGiB: 22, minDiskGiB: 25, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-8B", { max_model_len: "16384", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "phi-4-mini", group: "gpu", name: "Phi-4 mini Instruct", service: "phi", publisher: "microsoft",
    summary: "3.8B model with a 128k context window. Fits a 16 GB GPU and is quick for summarizing and extraction.",
    tier: "gpu-16", hardware: "1× 16 GB GPU (T4, A4000)", minVramGiB: 15, minDiskGiB: 15, license: "MIT", kind: "model",
    values: vllm("microsoft/Phi-4-mini-instruct", { max_model_len: "16384" }),
  },
  {
    id: "deepseek-r1-qwen-7b", group: "gpu", name: "DeepSeek R1 Distill Qwen 7B", service: "deepseek-r1", publisher: "deepseek",
    summary: "Reasoning model distilled from DeepSeek R1. Thinks step by step before answering; good at math and code.",
    tier: "gpu-24", hardware: "1× 24 GB GPU", minVramGiB: 22, minDiskGiB: 25, license: "MIT", kind: "model",
    values: vllm("deepseek-ai/DeepSeek-R1-Distill-Qwen-7B", { max_model_len: "16384", extra_args: "--reasoning-parser\ndeepseek_r1" }),
  },
  {
    id: "llama-3.1-8b", group: "gpu", name: "Llama 3.1 8B Instruct", service: "llama", publisher: "meta",
    summary: "Meta's widely supported 8B model. Gated: accept the license on Hugging Face and add an HF_TOKEN secret first.",
    tier: "gpu-24", hardware: "1× 24 GB GPU", minVramGiB: 22, minDiskGiB: 25, license: "Llama 3.1 Community", gated: true, kind: "model",
    values: vllm("meta-llama/Llama-3.1-8B-Instruct", { max_model_len: "16384", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "gemma-3-12b", group: "gpu", name: "Gemma 3 12B", service: "gemma", publisher: "gemma",
    summary: "Google's open model, multilingual and good at writing. Gated: accept the license on Hugging Face and add HF_TOKEN.",
    tier: "gpu-48", hardware: "1× 48 GB GPU (L40S, A6000)", minVramGiB: 40, minDiskGiB: 35, license: "Gemma", gated: true, kind: "model",
    values: vllm("google/gemma-3-12b-it", { max_model_len: "16384", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "gpt-oss-20b", group: "gpu", name: "gpt-oss 20B", service: "gpt-oss", publisher: "openai",
    summary: "OpenAI's open-weight mixture-of-experts model (3.6B active). Reasoning and tool use; runs on a single 24 GB+ GPU.",
    tier: "gpu-24", hardware: "1× 24 GB GPU or larger", minVramGiB: 22, minDiskGiB: 20, license: "Apache-2.0", kind: "model",
    values: vllm("openai/gpt-oss-20b"),
  },
  {
    id: "qwen3-30b-a3b", group: "gpu", name: "Qwen3 30B A3B", service: "qwen-moe", publisher: "qwen",
    summary: "Mixture-of-experts model with 3B active parameters: near 30B quality at small-model speed. Needs an 80 GB GPU.",
    tier: "gpu-80", hardware: "1× 80 GB GPU (A100, H100)", minVramGiB: 75, minDiskGiB: 70, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-30B-A3B", { max_model_len: "32768", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "qwen3-14b", group: "gpu", name: "Qwen3 14B", service: "qwen-14b", publisher: "qwen",
    summary: "A clear step up from 8B in reasoning and instruction following, with thinking mode and tool calling. Needs a 48 GB GPU.",
    tier: "gpu-48", hardware: "1× 48 GB GPU (L40S, A6000)", minVramGiB: 40, minDiskGiB: 40, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-14B", { max_model_len: "16384", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "deepseek-r1-qwen-14b", group: "gpu", name: "DeepSeek R1 Distill Qwen 14B", service: "deepseek-r1-14b", publisher: "deepseek",
    summary: "The larger R1 distill: longer, more reliable chains of thought on math, code and logic puzzles than the 7B.",
    tier: "gpu-48", hardware: "1× 48 GB GPU (L40S, A6000)", minVramGiB: 40, minDiskGiB: 40, license: "MIT", kind: "model",
    values: vllm("deepseek-ai/DeepSeek-R1-Distill-Qwen-14B", { max_model_len: "16384", extra_args: "--reasoning-parser\ndeepseek_r1" }),
  },
  {
    id: "mistral-7b-v0.3", group: "gpu", name: "Mistral 7B Instruct v0.3", service: "mistral", publisher: "mistral",
    summary: "Mistral's compact, well-known 7B model. Fast, good at English and French. Gated: accept the terms on Hugging Face and add HF_TOKEN.",
    tier: "gpu-24", hardware: "1× 24 GB GPU", minVramGiB: 22, minDiskGiB: 20, license: "Apache-2.0", gated: true, kind: "model",
    values: vllm("mistralai/Mistral-7B-Instruct-v0.3", { max_model_len: "16384", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "mistral-small-3.2", group: "gpu", name: "Mistral Small 3.2 24B", service: "mistral-small", publisher: "mistral",
    summary: "Mistral's 24B model with tool calling and image input. Strong all-rounder for agents that need more than a 8B model.",
    tier: "gpu-80", hardware: "1× 80 GB GPU (A100, H100)", minVramGiB: 75, minDiskGiB: 60, license: "Apache-2.0", kind: "model",
    values: vllm("mistralai/Mistral-Small-3.2-24B-Instruct-2506", {
      max_model_len: "32768",
      extra_args: "--tokenizer-mode\nmistral\n--config-format\nmistral\n--load-format\nmistral\n--enable-auto-tool-choice\n--tool-call-parser\nmistral",
    }),
  },
  {
    id: "nemotron-nano-9b-v2", group: "gpu", name: "Nemotron Nano 9B v2", service: "nemotron", publisher: "nvidia",
    summary: "NVIDIA's hybrid Mamba-Transformer reasoning model. High throughput on long inputs; reasoning can be switched off per request.",
    tier: "gpu-24", hardware: "1× 24 GB GPU", minVramGiB: 22, minDiskGiB: 25, license: "NVIDIA Open Model License", kind: "model",
    values: vllm("nvidia/NVIDIA-Nemotron-Nano-9B-v2", { max_model_len: "16384", extra_args: "--trust-remote-code\n--mamba_ssm_cache_dtype\nfloat32" }),
  },
  {
    id: "gemma-3-27b", group: "gpu", name: "Gemma 3 27B", service: "gemma-27b", publisher: "gemma",
    summary: "The largest Gemma 3: multilingual, strong at writing, with image input. Gated: accept the license on Hugging Face and add HF_TOKEN.",
    tier: "gpu-80", hardware: "1× 80 GB GPU (A100, H100)", minVramGiB: 75, minDiskGiB: 65, license: "Gemma", gated: true, kind: "model",
    values: vllm("google/gemma-3-27b-it", { max_model_len: "16384", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "gpt-oss-120b", group: "gpu", name: "gpt-oss 120B", service: "gpt-oss-120b", publisher: "openai",
    summary: "OpenAI's larger open-weight MoE model (5.1B active). Close to frontier reasoning and tool use, on one 80 GB GPU.",
    tier: "gpu-80", hardware: "1× 80 GB GPU (H100, A100)", minVramGiB: 75, minDiskGiB: 75, license: "Apache-2.0", kind: "model",
    values: vllm("openai/gpt-oss-120b"),
  },
  {
    id: "qwen2.5-coder-1.5b-cpu", group: "code", name: "Qwen2.5 Coder 1.5B", service: "coder-small", publisher: "qwen",
    summary: "Small coding model that runs without a GPU. Good for autocomplete, short functions and explaining snippets.",
    tier: "cpu", hardware: "4+ cores · ~6 GB RAM", minVramGiB: 0, minDiskGiB: 8, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen2.5-Coder-1.5B-Instruct", { cpu: "on", gpu_count: "0", max_model_len: "8192" }),
  },
  {
    id: "qwen2.5-coder-7b", group: "code", name: "Qwen2.5 Coder 7B", service: "coder", publisher: "qwen",
    summary: "Code generation, repair and review across 90+ languages. A dependable coding assistant on a single 24 GB GPU.",
    tier: "gpu-24", hardware: "1× 24 GB GPU (L4, A10, 4090)", minVramGiB: 22, minDiskGiB: 25, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen2.5-Coder-7B-Instruct", { max_model_len: "16384", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nhermes" }),
  },
  {
    id: "qwen3-coder-30b-a3b", group: "code", name: "Qwen3 Coder 30B A3B", service: "qwen-coder", publisher: "qwen",
    summary: "Agentic coding MoE (3B active) with long context and native tool calling. Built for coding agents that edit whole repositories.",
    tier: "gpu-80", hardware: "1× 80 GB GPU (A100, H100)", minVramGiB: 75, minDiskGiB: 70, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen3-Coder-30B-A3B-Instruct", { max_model_len: "65536", extra_args: "--enable-auto-tool-choice\n--tool-call-parser\nqwen3_coder" }),
  },
  {
    id: "gemma-3-4b-vision", group: "vision", name: "Gemma 3 4B", service: "gemma-vision", publisher: "gemma",
    summary: "Small multimodal Gemma: describe images, read charts and answer questions about screenshots. Gated: add HF_TOKEN first.",
    tier: "gpu-16", hardware: "1× 16 GB GPU (T4, A4000)", minVramGiB: 15, minDiskGiB: 15, license: "Gemma", gated: true, kind: "model",
    values: vllm("google/gemma-3-4b-it", { max_model_len: "8192", hf_token_secret: "HF_TOKEN" }),
  },
  {
    id: "qwen2.5-vl-7b", group: "vision", name: "Qwen2.5 VL 7B", service: "qwen-vl", publisher: "qwen",
    summary: "Vision-language model that reads documents, forms, tables and UI screenshots well, and can return structured JSON from them.",
    tier: "gpu-24", hardware: "1× 24 GB GPU (L4, A10, 4090)", minVramGiB: 22, minDiskGiB: 25, license: "Apache-2.0", kind: "model",
    values: vllm("Qwen/Qwen2.5-VL-7B-Instruct", { max_model_len: "16384" }),
  },
  {
    id: "kimi-k3-c", group: "experimental", name: "Kimi K3 in C (CPU)", service: "kimi-k3", publisher: "kimi",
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
