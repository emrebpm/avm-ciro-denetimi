/**
 * Kural parametrelerinin ekranda gösterimi. Oran parametreleri veritabanında 0,005 gibi saklanır,
 * ekranda ve formda yüzde (%0,5) olarak yazılır.
 */
const RATIO_KEYS = new Set(["tolerans", "faaliyetOrani", "imaEdilenAcik"]);

export const isRatioParam = (key: string, label?: string) => RATIO_KEYS.has(key) || /\(oran\)|oran\)$/i.test(label ?? "");

/** Etiketteki "(oran)" eki yüzde gösterimde gereksiz. */
export const paramLabel = (key: string, label?: string) => (label ?? key).replace(/\s*\(oran\)/i, "").replace(/\(medyan tüketime oran\)/i, "(medyan tüketime göre)");

/** Formda gösterilecek değer: oranlar yüzde, Türkçe ondalık. */
export function paramInputValue(key: string, value: number, label?: string): string {
  const v = isRatioParam(key, label) ? Math.round(value * 100 * 1e6) / 1e6 : value;
  return String(v).replace(".", ",");
}

/** Formdan gelen değeri saklanacak değere çevirir (yüzde → oran). */
export function paramFromInput(key: string, raw: string, label?: string): number {
  const v = Number(raw.replace(/%/g, "").trim().replace(",", "."));
  if (!Number.isFinite(v)) return Number.NaN;
  return isRatioParam(key, label) ? Math.round((v / 100) * 1e8) / 1e8 : v;
}
