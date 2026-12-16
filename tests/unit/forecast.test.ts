import { describe, expect, it } from "vitest";
import { ensembleWeights, intervalFromResiduals, peerForecasts, trafficForecast } from "@/domain/forecast/models";

describe("tahmini ciro modelleri", () => {
  it("emsal modeli: aynı kategorideki m² verimliliğinden mağaza alanına ölçekler", () => {
    const obs = [1, 2, 3, 4].map((i) => ({ unitId: i, mallId: 1, categoryCode: "giyim", netM2: 100, sales: 1_000_000 }));
    obs.push({ unitId: 5, mallId: 1, categoryCode: "giyim", netM2: 200, sales: 1_200_000 });
    const f = peerForecasts(obs);
    // 5 numaralı mağaza 200 m²; emsallerin m² verimi 10.000 TL → beklenen 2 mn TL (beyan 1,2 mn)
    expect(f.get(5)).toBeCloseTo(2_000_000, -3);
  });

  it("emsal modeli: en az 3 emsal yoksa tahmin üretmez", () => {
    const obs = [1, 2, 3].map((i) => ({ unitId: i, mallId: 1, categoryCode: "elektronik", netM2: 80, sales: 900_000 }));
    expect(peerForecasts(obs).has(1)).toBe(false);
  });

  it("trafik zinciri: ziyaretçi × dönüşüm × sepet", () => {
    const history = ["2026-08-01", "2026-09-01", "2026-10-01"].map((month) => ({ month, footfall: 100_000, receipts: 2_000, net: 1_000_000 }));
    // dönüşüm %2, sepet 500 TL → 120.000 ziyaretçi için 1,2 mn TL
    expect(trafficForecast({ monthFootfall: 120_000, history })).toBeCloseTo(1_200_000, 0);
    expect(trafficForecast({ monthFootfall: 120_000, history: history.slice(0, 2) })).toBeNull();
  });

  it("topluluk ağırlıkları geçmiş hatayla ters orantılı ve toplamı 1", () => {
    const w = ensembleWeights({ peer: true, traffic: true, regression: true }, { peer: [0.02, 0.03], traffic: [0.1, 0.12], regression: [0.05, 0.05] });
    expect(w.peer + w.traffic + w.regression).toBeCloseTo(1, 10);
    expect(w.peer).toBeGreaterThan(w.regression);
    expect(w.regression).toBeGreaterThan(w.traffic);
    const only = ensembleWeights({ peer: true, traffic: false, regression: false }, { peer: [], traffic: [], regression: [] });
    expect(only).toEqual({ peer: 1, traffic: 0, regression: 0 });
  });

  it("tahmin aralığı artık yüzdeliklerinden gelir; az veride ±%20", () => {
    expect(intervalFromResiduals(100, [0.1])).toEqual({ lower: 80, upper: 120 });
    const res = Array.from({ length: 101 }, (_, i) => (i - 50) / 500); // −0,1 … +0,1
    const r = intervalFromResiduals(100, res);
    expect(r.lower).toBeLessThan(100);
    expect(r.upper).toBeGreaterThan(100);
    expect(r.lower).toBeCloseTo(100 * Math.exp(-0.09), 0);
  });
});
