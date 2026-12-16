/**
 * Grafik belirteçleri. Ana seri mavi, kıyas serisi gri (bağlam rengi), beklenen değer koyu kesikli.
 * Renkli seriler (mavi, yeşil-mavi, pas) renk körlüğü doğrulamasından birlikte geçer
 * (dataviz validate_palette, tüm çiftler, açık zemin).
 */
export const SERIES = ["#0969da", "#8c959f", "#1f2328", "#0d8f6f", "#c2410c", "#1f2328", "#0969da", "#cf222e"] as const;
export const INK = { primary: "#1f2328", secondary: "#59636e", grid: "#eaeef2", axis: "#d1d9e0", surface: "#ffffff" };
export const BAND = "rgba(9, 105, 218, 0.10)";
export const STATUS = { good: "#1a7f37", warning: "#bf8700", serious: "#bc4c00", critical: "#cf222e" };
