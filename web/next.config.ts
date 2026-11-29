import type { NextConfig } from "next";
import path from "node:path";

/**
 * Static export: served by Cloudflare at asinames.xyz and pinned to IPFS for names.asi.
 * No server runtime; every page renders client-side after a static shell.
 */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true, // directory-style URLs resolve on IPFS gateways
  images: { unoptimized: true },
  turbopack: {
    // ~/asi-names has its own package-lock.json; keep the root here.
    root: path.resolve(__dirname),
    resolveAlias: {
      // Optional deps nobody uses here (wagmi tempo connector, pino-pretty).
      accounts: "./lib/empty-stub.ts",
      "pino-pretty": "./lib/empty-stub.ts",
    },
  },
};

export default nextConfig;
