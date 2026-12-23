import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  transpilePackages: [
    "@reeltorack/shared",
    "@reeltorack/compiler",
    "@reeltorack/progression",
    "@reeltorack/hevy-client",
    "@reeltorack/storage",
    "@reeltorack/gemini-video"
  ],
  eslint: {
    ignoreDuringBuilds: true
  },
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"]
    };
    return config;
  }
};

export default nextConfig;
