// The dashboard's one-click templates are the single source of truth: the
// public /models page reads them straight from the web app so the two never
// drift. Only plain data and pure helpers live in that file.
import type { LogoName } from "@/components/Logos";
import { GROUP_LABEL, TEMPLATES, TIER_LABEL, type Template, type TemplateGroup } from "../../web/lib/templates";

export { GROUP_LABEL, TEMPLATES, TIER_LABEL, type Template, type TemplateGroup };

export const GROUP_ORDER: TemplateGroup[] = ["cpu", "pii", "gpu", "code", "vision", "experimental"];

export const publisherLogo = (p: string) => p as LogoName;

/** Where the weights or image come from; models link to their Hugging Face card. */
export function sourceOf(t: Template): { label: string; href?: string } | null {
  if (t.values.hf_repo) return { label: t.values.hf_repo, href: `https://huggingface.co/${t.values.hf_repo}` };
  if (t.values.image) return { label: t.values.image };
  return null;
}

/**
 * The CLI equivalent of the template, or null when the template uses
 * something only the dashboard can set (app volumes).
 */
export function cliCommand(t: Template): string | null {
  const v = t.values;
  const head = `byrgi deploy ${t.kind} --project demo --server <server> --name ${t.service}`;
  const flags: string[] = [];
  if (t.kind === "model") {
    flags.push(`--repo ${v.hf_repo}`);
    if (v.cpu === "on") flags.push("--cpu");
    if (v.max_model_len) flags.push(`--max-model-len ${v.max_model_len}`);
    if (v.hf_token_secret) flags.push(`--hf-token-secret ${v.hf_token_secret}`);
    // Extra vLLM args are one token per line; join each flag with its value.
    const args = (v.extra_args ?? "").split("\n").filter(Boolean);
    for (let i = 0; i < args.length; i++) {
      const next = args[i + 1];
      if (next && !next.startsWith("-")) {
        flags.push(`--vllm-arg=${args[i]} --vllm-arg=${next}`);
        i++;
      } else flags.push(`--vllm-arg=${args[i]}`);
    }
    flags.push("--accept-license");
  } else {
    if (v.volumes) return null;
    flags.push(`--image ${v.image}`);
    if (v.port) flags.push(`--port ${v.port}`);
    for (const e of (v.env ?? "").split("\n").filter(Boolean)) flags.push(`--env ${e}`);
  }
  return [head, ...flags].join(" \\\n  ");
}
