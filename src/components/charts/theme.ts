/**
 * Grafik belirteçleri. Ana seri siyah mürekkep, kıyas serisi çelik gri (bağlam rengi).
 * Ek seriler (kobalt, yeşil-mavi, pas) renk körlüğü doğrulamasından birlikte geçer
 * (dataviz validate_palette, tüm çiftler, açık zemin).
 */
export const SERIES = ["#16191d", "#9aa5ae", "#2b5fd9", "#0d8f6f", "#c2410c", "#16191d", "#2b5fd9", "#d42215"] as const;
export const INK = { primary: "#0e1113", secondary: "#656e77", grid: "#edf0f2", axis: "#c9d0d6", surface: "#ffffff" };
export const BAND = "rgba(43, 95, 217, 0.11)";
export const STATUS = { good: "#0f6e45", warning: "#d39a05", serious: "#e2611b", critical: "#d42215" };
