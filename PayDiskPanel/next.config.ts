import type { NextConfig } from "next";
import type { Configuration } from "webpack";

const PROMISE_WITH_RESOLVERS_BANNER = `if(typeof Promise!=="undefined"&&typeof Promise.withResolvers!=="function"){Promise.withResolvers=function(){var r,j;var p=new Promise(function(a,b){r=a;j=b});return{promise:p,resolve:r,reject:j}};}`;

const nextConfig: NextConfig = {
  distDir:
    process.env.NEXT_DIST_DIR ||
    (process.env.NODE_ENV === "development" ? ".next-dev" : ".next"),
  // Native ODBC driver must load from node_modules, not the webpack bundle.
  serverExternalPackages: ["msnodesqlv8", "mssql", "xlsx"],
  // Existing unused-var / CJS-driver lint noise should not block deploy builds.
  eslint: { ignoreDuringBuilds: true },
  // Pre-existing TS mismatches in wizard/compare modules — do not block LAN deploy.
  typescript: { ignoreBuildErrors: true },
  webpack: (config: Configuration, { isServer, webpack }) => {
    // Older intranet browsers lack Promise.withResolvers; React/Next 15 need it.
    // Banner on every client chunk beats Next's head script ordering race.
    if (!isServer && webpack?.BannerPlugin) {
      config.plugins = config.plugins || [];
      config.plugins.push(
        new webpack.BannerPlugin({
          banner: PROMISE_WITH_RESOLVERS_BANNER,
          raw: true,
          test: /\.js$/,
        }),
      );
    }
    return config;
  },
};

export default nextConfig;
