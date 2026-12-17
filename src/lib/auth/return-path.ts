/**
 * Giriş sonrası dönüş adresi (?donus=): yalnız aynı sitedeki bir yol kabul edilir. "//site", "/\site", "/%5Csite"
 * gibi tarayıcının dış siteye götürdüğü biçimler reddedilir; URL ayrıştırılır, kaynağı değişmediyse yalnız yol,
 * sorgu ve çapa kullanılır. Ayrıştırma "/a/..//site" gibi girdiyi "//site"e çevirebildiğinden yönlendirilecek son yol
 * aynı denetimden bir kez daha geçer (K08). Uygun değilse null (çağıran rolün ana sayfasına gider).
 */
const BASE = "https://giris.invalid";

function isSitePath(p: string): boolean {
  if (!p.startsWith("/") || p.startsWith("//")) return false;
  if (/[\\\s]/.test(p) || /%5c|%2f%2f|%09|%0a|%0d/i.test(p)) return false;
  return true;
}

export function safeReturnPath(donus: string | undefined | null): string | null {
  if (!donus || !isSitePath(donus)) return null;
  try {
    const u = new URL(donus, BASE);
    if (u.origin !== BASE) return null;
    const out = u.pathname + u.search + u.hash;
    // Normalleştirilmiş çıktı da site içi yol olmalı ve yeniden çözüldüğünde aynı kaynakta kalmalı.
    if (!isSitePath(out) || new URL(out, BASE).origin !== BASE) return null;
    return out;
  } catch {
    return null;
  }
}
