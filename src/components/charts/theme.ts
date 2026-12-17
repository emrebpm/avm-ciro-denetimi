/**
 * Grafik belirteçleri. Ana seri petrol yeşili (açık temada #008a7c, koyuda #2bb3a3), kıyas serisi gri (bağlam rengi),
 * beklenen değer koyu kesikli. Renkli seriler (petrol yeşili, mavi, pas) renk körlüğü doğrulamasından birlikte geçer
 * (dataviz validate_palette, tüm çiftler, açık zemin).
 * Değerler CSS değişkenidir (globals.css): açık ve koyu temada ayrı tanımlanır, SVG öznitelikleri doğrudan kullanır.
 */
export const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-3)", "var(--chart-1)", "var(--chart-6)"] as const;
export const INK = { primary: "var(--chart-3)", secondary: "var(--chart-text)", grid: "var(--chart-grid)", axis: "var(--chart-axis)", surface: "var(--chart-surface)" };
export const BAND = "var(--chart-band)";
export const STATUS = { good: "var(--color-good)", warning: "var(--color-risk-orta)", serious: "var(--color-risk-yuksek)", critical: "var(--color-risk-kritik)" };

/**
 * 0'dan başlayan yuvarlak eksen bölmeleri: adım 1, 2, 2,5 ya da 5 × 10ⁿ, en çok 4–5 aralık (5,5 mn gibi ara değer çıkmaz).
 * headroom > 1 ise en büyük değerin üstünde o oranda boşluk bırakılır.
 */
export function niceTicks(max: number, headroom = 1): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const top = Math.ceil((max * headroom) / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => Math.round(i * step * 1e6) / 1e6);
}
