import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// tailwind-merge must know the custom color tokens, or it would treat
// `text-fg-muted` and `text-sm` as the same group and drop one of them.
const colors = [
  "bg", "surface", "subtle", "border", "border-strong", "fg", "fg-muted", "fg-subtle",
  "primary", "primary-hover", "primary-fg", "primary-soft", "success", "success-soft",
  "warning", "warning-soft", "danger", "danger-soft", "info", "info-soft", "ring",
];

const merge = extendTailwindMerge({ extend: { theme: { color: colors } } });

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
