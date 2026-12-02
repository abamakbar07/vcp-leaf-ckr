import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  allowedDevOrigins: ['127.0.0.1'],
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  // exceljs (export Excel streaming di /api/reports/shipments/export) dipakai apa adanya dari node_modules
  serverExternalPackages: ['exceljs'],
  partialPrefetching: true,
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
