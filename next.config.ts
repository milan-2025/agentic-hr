import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Everything in the product is per-user/per-company and must be fresh, so we use
  // plain dynamic rendering instead of Cache Components for now.
  poweredByHeader: false,
  // Dev-only badge; bottom-left would cover the collapsed sidebar's expand button.
  devIndicators: { position: "bottom-right" },
  // An attendance import sends up to 50,000 compact rows (about 2.5 MB) in one action.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  serverExternalPackages: ["@node-rs/argon2", "mongoose"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
