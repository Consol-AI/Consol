import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: {
    // Dynamic /app routes use loading.tsx, so default Link prefetch only
    // caches the skeleton. React then holds content for 300ms after that
    // fallback paints. Keep recently visited pages in the client router
    // cache so revisits skip the skeleton (and the throttle) entirely.
    // Full prefetches (prefetch={true}) use the longer `static` window.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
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
