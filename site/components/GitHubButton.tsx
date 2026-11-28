import { GithubLogo, Star } from "@phosphor-icons/react/dist/ssr";
import { compactCount, githubStars, site } from "@/lib/site";

/**
 * "GitHub | ★ 1.2k" split button linking to the repository. The count comes
 * from the GitHub API (cached for an hour) and is left out when unavailable.
 */
export async function GitHubButton({ tone = "default", className = "" }: { tone?: "default" | "onDark"; className?: string }) {
  const stars = await githubStars();
  const shell =
    tone === "onDark"
      ? "border-white/50 bg-white/15 text-white backdrop-blur-md hover:bg-white/25"
      : "border-border bg-surface text-fg hover:border-border-strong";
  const divider = tone === "onDark" ? "border-white/30" : "border-border";
  return (
    <a
      href={site.github}
      target="_blank"
      rel="noreferrer"
      aria-label={stars === null ? "Star Byrgi on GitHub" : `Star Byrgi on GitHub, ${stars} stars`}
      className={`group inline-flex items-stretch overflow-hidden rounded-pill border text-[13.5px] font-medium transition ${shell} ${className}`}
    >
      <span className="flex items-center gap-2 px-3.5 py-2">
        <GithubLogo weight="fill" className="size-4" />
        GitHub
      </span>
      <span className={`flex items-center gap-1.5 border-l px-3 py-2 tabular-nums ${divider}`}>
        <Star weight="fill" className="size-3.5 text-amber-400 transition group-hover:scale-110" />
        {stars === null ? "Star" : compactCount(stars)}
      </span>
    </a>
  );
}

/** Icon-only GitHub link for tight spaces (the nav on phones). */
export function GitHubIconLink() {
  return (
    <a
      href={site.github}
      target="_blank"
      rel="noreferrer"
      aria-label="Byrgi on GitHub"
      className="grid size-9 place-items-center rounded-pill text-muted transition hover:bg-subtle hover:text-fg"
    >
      <GithubLogo weight="fill" className="size-[18px]" />
    </a>
  );
}
