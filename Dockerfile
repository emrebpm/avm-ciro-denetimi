# AVM Ciro Denetimi: üretim imajı. Bulut servisi ve docker compose (deploy/) bunu kullanır.
# Başlarken önce veritabanını hazırlar (scripts/hazirla.ts), sonra web sunucusunu açar (scripts/baslat.sh).

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS app
ENV NEXT_TELEMETRY_DISABLED=1 \
    TZ=Europe/Istanbul
COPY . .
# Railway derlemede commit kimliğini verir: sürüm kimliği (deploymentId) olur. Yeni yayından sonra eski sekmeden gelen
# istek "Server Action bulunamadı" hatası yerine tam sayfa yenilemeyle yeni sürüme geçer.
ARG RAILWAY_GIT_COMMIT_SHA
ENV RAILWAY_GIT_COMMIT_SHA=${RAILWAY_GIT_COMMIT_SHA}
# Derlemede veritabanına bağlanılmaz; modüller yüklenebilsin diye yer tutucu adres verilir.
RUN DATABASE_URL=postgres://derleme@127.0.0.1:1/derleme npm run build && chown -R node:node .next
ENV NODE_ENV=production \
    PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/saglik').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "scripts/baslat.sh"]
