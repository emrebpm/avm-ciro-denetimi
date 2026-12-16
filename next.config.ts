import type { NextConfig } from "next";

/**
 * Uygulama tamamen oturuma bağlı (kimlik doğrulamalı) ekranlardan oluştuğu için
 * Cache Components kapalıdır: her istek sunucuda dinamik olarak işlenir.
 * Statik kabuk + akış modeline geçiş Faz 2'de değerlendirilecek.
 */
const nextConfig: NextConfig = {
  cacheComponents: false,
  partialPrefetching: false,
  poweredByHeader: false,
  devIndicators: false,
  serverExternalPackages: ["exceljs"],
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
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
