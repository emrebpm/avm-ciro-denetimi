/**
 * Giriş sonrası dönüş adresi (?donus=): yalnız aynı sitedeki bir yol kabul edilir. "//site", "/\site", "/%5Csite"
 * gibi tarayıcının dış siteye götürdüğü biçimler reddedilir; URL ayrıştırılır, kaynağı değişmediyse yalnız yol,
 * sorgu ve çapa kullanılır. Uygun değilse null (çağıran rolün ana sayfasına gider).
 */
export function safeReturnPath(donus: string | undefined | null): string | null {
  if (!donus || !donus.startsWith("/") || donus.startsWith("//")) return null;
  if (/[\\\s]/.test(donus) || /%5c|%2f%2f|%09|%0a|%0d/i.test(donus)) return null;
  try {
    const base = "https://giris.invalid";
    const u = new URL(donus, base);
    if (u.origin !== base) return null;
    return u.pathname + u.search + u.hash;
  } catch {
    return null;
  }
}
