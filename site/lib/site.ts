// Public links. Change these when the real URLs are known.
export const site = {
  name: "Byrgi",
  description:
    "Self-hosted AI infrastructure: deploy open models, an OpenAI-compatible gateway, agents and MCP tools on servers you own.",
  /** Absolute origin of this site, used in llms.txt and other machine-readable output. */
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3100").replace(/\/$/, ""),
  /** "owner/name" on GitHub. */
  repo: "mhmdsalahsebai/byrgi",
  github: "https://github.com/mhmdsalahsebai/byrgi",
  branch: "main",
};

/**
 * The repository's star count, cached for an hour. Returns null when GitHub
 * cannot be reached or the repository is private, so callers show a plain
 * "Star" label instead.
 */
export async function githubStars(): Promise<number | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${site.repo}`, {
      headers: { Accept: "application/vnd.github+json" },
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { stargazers_count?: number };
    return typeof data.stargazers_count === "number" ? data.stargazers_count : null;
  } catch {
    return null;
  }
}

/** 1234 -> "1.2k". */
export function compactCount(n: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
