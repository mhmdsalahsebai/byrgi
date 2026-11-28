import createMDX from "@next/mdx";
import type { NextConfig } from "next";

const config: NextConfig = {
  pageExtensions: ["ts", "tsx", "mdx"],
  poweredByHeader: false,
  output: "standalone",
  async rewrites() {
    // Every docs page also exists as markdown: /docs.md, /docs/<page>.md
    return [
      { source: "/docs.md", destination: "/md" },
      { source: "/docs/:path*.md", destination: "/md/:path*" },
    ];
  },
};

export default createMDX({ options: { remarkPlugins: ["remark-gfm"] } })(config);
