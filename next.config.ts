import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Back-office pages read live stock data on every request.
  cacheComponents: false,
  // Lets a tablet on the same Wi-Fi open the development server.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
  // PGlite ships its own WASM build of Postgres: load it with Node's require.
  serverExternalPackages: ["@electric-sql/pglite"],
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
