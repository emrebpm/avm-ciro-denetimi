#!/bin/sh
# Konteyner başlangıcı: veritabanını hazırlar (her açılışta güvenle çalışır, veriyi silmez), sonra web sunucusunu açar.
# HAZIRLA=false ise hazırlık atlanır (ör. barındırma servisi bunu ayrı bir "pre-deploy" adımında yapıyorsa).
set -e
if [ "${HAZIRLA:-true}" = "true" ]; then
  node --import tsx scripts/hazirla.ts
fi
# Demo ortamında demo verisi her gece 03:00'te sıfırlanır (DEMO_GECE_SIFIRLA=false ile kapatılır).
if [ "${DEMO_MODE:-false}" = "true" ] && [ "${DEMO_GECE_SIFIRLA:-true}" = "true" ]; then
  node scripts/gece-sifirla.mjs &
fi
# Bildirim zamanlayıcısı (haftalık özet, beyan hatırlatması). Anahtar verilmemişse her açılışta rastgele üretilir:
# yalnız bu konteynerdeki zamanlayıcı ile web sunucusu arasında kullanılır.
if [ "${BILDIRIM_ZAMANLAYICI:-true}" = "true" ]; then
  if [ -z "${ZAMANLAYICI_ANAHTARI:-}" ]; then
    ZAMANLAYICI_ANAHTARI=$(node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))")
    export ZAMANLAYICI_ANAHTARI
  fi
  node scripts/zamanlayici.mjs &
fi
exec node_modules/.bin/next start --port "${PORT:-3000}"
