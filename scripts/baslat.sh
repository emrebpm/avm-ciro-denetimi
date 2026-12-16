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
exec node_modules/.bin/next start --port "${PORT:-3000}"
