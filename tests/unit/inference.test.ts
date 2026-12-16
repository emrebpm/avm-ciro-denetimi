import { describe, expect, it } from "vitest";
import { chiSquareSf, correlationInterval, invert, normalCdf, normalQuantile, olsFit, pearson, spearman, tCdf, tQuantile } from "@/domain/inference";
import { fitPanel, predictPanel, rollingPanelForecasts, type PanelRow } from "@/domain/forecast/regression";
import { seededRandom } from "@/domain/risk";

describe("dağılımlar", () => {
  it("normal dağılım ve tersi", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalQuantile(0.975)).toBeCloseTo(1.96, 3);
    expect(normalQuantile(0.05)).toBeCloseTo(-1.645, 3);
  });

  it("t dağılımı tablo değerleri", () => {
    expect(tQuantile(0.975, 10)).toBeCloseTo(2.228, 3);
    expect(tQuantile(0.975, 30)).toBeCloseTo(2.042, 3);
    expect(tCdf(2.228, 10)).toBeCloseTo(0.975, 3);
  });

  it("ki-kare üst kuyruğu", () => {
    expect(chiSquareSf(15.507, 8)).toBeCloseTo(0.05, 3);
    expect(chiSquareSf(123.225, 99)).toBeCloseTo(0.05, 2);
  });

  it("matris tersi", () => {
    const inv = invert([
      [4, 7],
      [2, 6],
    ]);
    expect(inv[0][0]).toBeCloseTo(0.6, 10);
    expect(inv[0][1]).toBeCloseTo(-0.7, 10);
    expect(inv[1][1]).toBeCloseTo(0.4, 10);
  });
});

describe("en küçük kareler çıkarımı", () => {
  it("katsayıları, standart hataları ve R²'yi bulur", () => {
    const rnd = seededRandom(7);
    const X: number[][] = [];
    const y: number[] = [];
    for (let i = 0; i < 400; i++) {
      const a = rnd() * 10;
      const b = rnd() * 5;
      X.push([1, a, b]);
      y.push(2 + 0.5 * a - 1.2 * b + (rnd() - 0.5) * 0.2);
    }
    const fit = olsFit(X, y);
    expect(fit.beta[0]).toBeCloseTo(2, 1);
    expect(fit.beta[1]).toBeCloseTo(0.5, 2);
    expect(fit.beta[2]).toBeCloseTo(-1.2, 1);
    expect(fit.r2).toBeGreaterThan(0.99);
    expect(fit.p[1]).toBeLessThan(1e-6);
    expect(fit.se[1]).toBeGreaterThan(0);
  });
});

describe("korelasyon", () => {
  it("Pearson, Spearman ve Fisher aralığı", () => {
    const x = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(pearson(x, x.map((v) => 2 * v + 1))).toBeCloseTo(1, 10);
    expect(spearman(x, x.map((v) => v ** 3))).toBeCloseTo(1, 10);
    const ci = correlationInterval(0.5, 103);
    expect(ci.lower).toBeCloseTo(0.34, 2);
    expect(ci.upper).toBeCloseTo(0.63, 2);
  });
});

describe("sabit etkili panel regresyonu", () => {
  /** 12 mağaza, 30 ay; log ciro = mağaza düzeyi + 0,8·log ziyaretçi + 1·log TÜFE + gürültü. */
  function panel(seed = 3): PanelRow[] {
    const rnd = seededRandom(seed);
    const rows: PanelRow[] = [];
    for (let u = 1; u <= 12; u++) {
      const level = 10 + rnd() * 2;
      for (let t = 0; t < 30; t++) {
        const month = `${2024 + Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}-01`;
        const ff = Math.log(100000 * (1 + 0.2 * Math.sin(t / 2)) * (1 + rnd() * 0.1));
        const cpi = Math.log(100 * 1.02 ** t);
        const x = [ff, cpi + 0.01 * (rnd() - 0.5), cpi, 0.28 + rnd() * 0.05, rnd() * 0.1, rnd() * 0.2, rnd() * 0.3, rnd() * 0.3, 2 + rnd()];
        const y = Math.exp(level + 0.8 * ff + 1 * cpi + (rnd() - 0.5) * 0.06);
        rows.push({ unitId: u, month, group: u % 2 ? "giyim" : "market", y, x, train: true });
      }
    }
    return rows;
  }

  it("ziyaretçi esnekliğini mağaza içi değişimden bulur", () => {
    const rows = panel();
    const model = fitPanel(rows.map((r) => ({ ...r, y: r.y! })))!;
    expect(model.units).toBe(12);
    expect(model.beta[0]).toBeCloseTo(0.8, 1);
    expect(model.p[0]).toBeLessThan(1e-6);
    expect(model.r2Within).toBeGreaterThan(0.8);
  });

  it("tahmin aralığı beyanı kapsar, düşük beyan aralığın altında kalır", () => {
    const rows = panel();
    const train = rows.filter((r) => r.month < "2026-06-01").map((r) => ({ ...r, y: r.y! }));
    const model = fitPanel(train)!;
    const target = rows.find((r) => r.unitId === 3 && r.month === "2026-06-01")!;
    const f = predictPanel(model, target)!;
    expect(f.lower).toBeLessThan(target.y!);
    expect(f.upper).toBeGreaterThan(target.y!);
    expect(target.y! * 0.8).toBeLessThan(f.lower);
  });

  it("kayan başlangıçlı tahmin yalnız geçmiş veriyi kullanır ve kalibre edilir", () => {
    const rows = panel();
    const months = [...new Set(rows.map((r) => r.month))].sort();
    const res = rollingPanelForecasts(rows, months, { minMonths: 12, minObs: 60 });
    expect(res.forecasts.get(1)?.has(months[5])).toBe(false);
    expect(res.forecasts.get(1)?.has(months[20])).toBe(true);
    expect(res.validation.mape!).toBeLessThan(0.05);
    expect(res.validation.coverage95!).toBeGreaterThan(0.85);
  });
});
