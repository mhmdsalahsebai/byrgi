// Public links. Change these when the real URLs are known.
export const site = {
  name: "Byrgi",
  description:
    "Self-hosted AI infrastructure: deploy open models, an OpenAI-compatible gateway, agents and MCP tools on servers you own.",
  /** Absolute origin of this site, used in llms.txt and other machine-readable output. */
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3100").replace(/\/$/, ""),
  github: "https://github.com/byrgi/byrgi",
  branch: "main",
  dashboard: "http://localhost:3000/login",
};
