import type { CSSProperties } from "react";

export type LogoName =
  | "meta" | "mistral" | "qwen" | "deepseek" | "gemma" | "microsoft" | "nvidia" | "openai"
  | "kimi" | "zhipu" | "minimax" | "huggingface" | "vllm" | "modelscope" | "ollama" | "ibm" | "liquid";

export function Logo({ name, className = "size-6", label }: { name: LogoName; className?: string; label?: string }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`logo-mask shrink-0 ${className}`}
      style={{ "--logo": `url(/logos/${name}.svg)` } as CSSProperties}
    />
  );
}

// Open-weight model families Byrgi can serve with vLLM on your own hardware.
export const modelFamilies: { name: LogoName; label: string }[] = [
  { name: "meta", label: "Llama" },
  { name: "qwen", label: "Qwen" },
  { name: "deepseek", label: "DeepSeek" },
  { name: "mistral", label: "Mistral" },
  { name: "gemma", label: "Gemma" },
  { name: "openai", label: "gpt-oss" },
  { name: "microsoft", label: "Phi" },
  { name: "nvidia", label: "Nemotron" },
  { name: "kimi", label: "Kimi" },
  { name: "zhipu", label: "GLM" },
  { name: "minimax", label: "MiniMax" },
];

export function LogoMarquee() {
  const row = [...modelFamilies, ...modelFamilies];
  return (
    <div className="group relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
      <ul className="flex w-max animate-marquee items-center gap-14 py-2 group-hover:[animation-play-state:paused]">
        {row.map((m, i) => (
          <li
            key={i}
            aria-hidden={i >= modelFamilies.length}
            className="flex items-center gap-2.5 text-fg/80 transition hover:text-fg"
          >
            <Logo name={m.name} className="size-7" />
            <span className="font-display text-[22px] font-medium tracking-tight">{m.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
