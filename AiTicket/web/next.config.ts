import type { NextConfig } from "next";

const apiProxyTarget =
  process.env.AITICKET_API_PROXY_TARGET?.trim() || "http://127.0.0.1:5088";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: ["10.0.28.31"],
  async rewrites() {
    return [
      {
        source: "/aiticket-api/:path*",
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
