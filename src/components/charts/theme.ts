/**
 * Grafik belirteçleri. Ana seri BPM laciverti ailesinden (açık temada #3b3bb3), kıyas serisi gri (bağlam rengi), beklenen değer koyu kesikli.
 * Renkli seriler (mavi, yeşil-mavi, pas) renk körlüğü doğrulamasından birlikte geçer
 * (dataviz validate_palette, tüm çiftler, açık zemin).
 * Değerler CSS değişkenidir (globals.css): açık ve koyu temada ayrı tanımlanır, SVG öznitelikleri doğrudan kullanır.
 */
export const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-3)", "var(--chart-1)", "var(--chart-6)"] as const;
export const INK = { primary: "var(--chart-3)", secondary: "var(--chart-text)", grid: "var(--chart-grid)", axis: "var(--chart-axis)", surface: "var(--chart-surface)" };
export const BAND = "var(--chart-band)";
export const STATUS = { good: "#1a7f37", warning: "#bf8700", serious: "#bc4c00", critical: "#cf222e" };
