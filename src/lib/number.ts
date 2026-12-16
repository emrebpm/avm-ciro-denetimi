/**
 * Türkçe tutar okuyucu (form, hesaplayıcı ve içe aktarım ortak):
 *   "1.234.567,89" · "1234567,89" · "12.500" (binlik) · "14841794.5" (tek nokta, ondalık) · "₺ 1.200"
 * Belirsiz ya da hatalı biçimde (ör. İngilizce "12,500.50", "abc") null döner: sıfır sayılmaz.
 */
export function parseAmount(input: string | number | null | undefined): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (input == null) return null;
  let s = String(input).replace(/\s|₺|TL/gi, "").replace(/^−/, "-");
  if (!s) return null;
  if (!/^-?[\d.,]+$/.test(s)) return null;
  if (s.includes(",")) {
    // Türkçe yazım: nokta binlik ayracı, virgül ondalık ayracı.
    if (!/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(s)) return null;
    s = s.replace(/\./g, "").replace(",", ".");
  } else {
    const dots = (s.match(/\./g) ?? []).length;
    if (dots > 1) {
      if (!/^-?\d{1,3}(\.\d{3})+$/.test(s)) return null;
      s = s.replace(/\./g, "");
    } else if (dots === 1 && /^-?\d{1,3}\.\d{3}$/.test(s)) {
      s = s.replace(".", ""); // "12.500" → 12500 (binlik)
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Kullanıcıya gösterilecek kabul edilen biçim örneği. */
export const AMOUNT_HINT = "Örnek: 1.250.000,50";
