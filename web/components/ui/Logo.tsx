import { cn } from "./cn";

/**
 * Monochrome publisher logo from /public/logos, drawn as a CSS mask so it
 * takes the current text color in both themes.
 */
export function Logo({ name, className }: { name: string; className?: string }) {
  const url = `url(/logos/${name}.svg)`;
  return (
    <span aria-hidden className={cn("inline-block size-6 shrink-0 bg-current", className)}
      style={{ maskImage: url, WebkitMaskImage: url, maskSize: "contain", WebkitMaskSize: "contain", maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat", maskPosition: "center" }} />
  );
}
