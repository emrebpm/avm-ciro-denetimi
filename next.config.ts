import type { NextConfig } from "next";

/**
 * Uygulama tamamen oturuma bağlı (kimlik doğrulamalı) ekranlardan oluştuğu için
 * Cache Components kapalıdır: her istek sunucuda dinamik olarak işlenir.
 * Statik kabuk + akış modeline geçiş Faz 2'de değerlendirilecek.
 */
const nextConfig: NextConfig = {
  cacheComponents: false,
  // Yayın sürümü (Railway commit kimliği). Eski sürümle açık kalan sekme yeni sürüme tam sayfa yenilemeyle geçer.
  deploymentId: process.env.RAILWAY_GIT_COMMIT_SHA ? process.env.RAILWAY_GIT_COMMIT_SHA.slice(0, 12) : undefined,
  partialPrefetching: false,
  poweredByHeader: false,
  devIndicators: false,
  serverExternalPackages: ["exceljs", "pptxgenjs", "docx"],
  // Belge yükleme sınırı dosya başına 5 MB (src/server/services/files.ts); birden çok dosya ve form alanlarıyla birlikte sığsın.
  // Proxy (src/proxy.ts) isteği bellekte tamponlar: sınırı aynı tutulmazsa 10 MB'ı aşan gövde kesilir.
  experimental: { serverActions: { bodySizeLimit: "25mb" }, proxyClientMaxBodySize: "25mb" },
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
          ...(process.env.NODE_ENV === "production"
            ? [
                { key: "Strict-Transport-Security", value: "max-age=31536000" },
                {
                  key: "Content-Security-Policy",
                  value:
                    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
                },
              ]
            : []),
        ],
      },
      {
        // Denetçi saha formu: cihaz konumu ve kamera yalnız bu sayfada, yalnız kendi kaynağımız için açılır.
        source: "/saha",
        headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" }],
      },
      {
        // Service worker güncellemesi önbelleğe takılmasın.
        source: "/saha-sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

export default nextConfig;
