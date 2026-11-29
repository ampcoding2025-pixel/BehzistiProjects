import type { NextConfig } from "next";

const apiProxyTarget =
  process.env.INTELLIGENCE_API_PROXY_TARGET?.trim() || "http://127.0.0.1:8090";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["10.0.28.31"],
  async rewrites() {
    return [
      {
        source: "/intelligence-api/:path*",
        destination: `${apiProxyTarget}/:path*`,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
