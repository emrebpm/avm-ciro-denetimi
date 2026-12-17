/**
 * Demo ortamı (DEMO_MODE=true): bütün ziyaretçiler aynı demo hesaplarını paylaşır. Bir ziyaretçinin şifre, kullanıcı,
 * kural ya da kişisel bilgi değişikliği öteki ziyaretçileri etkileyeceğinden bu işlemler demoda kapalıdır.
 * Ziyaretçilerin öteki denemeleri (vaka, not, AI koşusu) scripts/gece-sifirla.mjs ile boşta kalınca sıfırlanır.
 */
export const isDemoMode = () => process.env.DEMO_MODE === "true";

/** Sunucu eyleminin döndürdüğü ve ekrandaki notun gösterdiği metin (en-demo.ts'te İngilizcesi var). */
export const DEMO_LOCKED_MESSAGE =
  "Demo ortamında kapalı: demo hesapları bütün ziyaretçiler için ortak olduğundan şifre, kullanıcı ve kural ayarları değiştirilemez. Kendi verinizle açılan pilot ortamında açıktır.";
