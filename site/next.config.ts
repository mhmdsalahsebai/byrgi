import createMDX from "@next/mdx";
import type { NextConfig } from "next";

const config: NextConfig = {
  pageExtensions: ["ts", "tsx", "mdx"],
  poweredByHeader: false,
  output: "standalone",
};

export default createMDX({ options: { remarkPlugins: ["remark-gfm"] } })(config);
