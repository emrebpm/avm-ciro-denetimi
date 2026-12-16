import { describe, expect, it } from "vitest";
import { seededRandom } from "@/domain/risk";
import {
  benfordFirstDigit,
  correlationResults,
  dailyCorrelation,
  historyResult,
  lastTwoDigits,
  operationalResults,
  refundMeasure,
  refundResults,
  regressionResult,
  roundAmounts,
  thresholdResult,
  trendMeasure,
  trendResults,
} from "@/domain/stat-tests/tests";
import { eachDay } from "@/lib/dates";

const base = { periodStart: "2026-01-01", periodEnd: "2026-11-30" };

describe("ziyaretçi–ciro korelasyonu", () => {
  const days = eachDay("2026-01-01", "2026-11-30");
  function measure(unitId: number, honest: boolean, seed: number) {
    const rnd = seededRandom(seed);
    const ff = new Map(days.map((d) => [d, 20000 * (1 + 0.6 * rnd())]));
    const z = new Map(days.map((d) => [d, honest ? 1000 * ff.get(d)! ** 0.85 * (1 + (rnd() - 0.5) * 0.1) : 1000 * 20000 ** 0.85 * (1 + (rnd() - 0.5) * 0.1)]));
    return dailyCorrelation({ unitId, categoryCode: "giyim", z, footfall: (d) => ff.get(d)!, closed: () => false, from: days[0], to: days[days.length - 1] })!;
  }

  it("dürüst mağazada esneklik ve korelasyon yüksek, sabit cirolu mağaza şüpheli", () => {
    const ms = [1, 2, 3, 4].map((i) => measure(i, true, i));
    ms.push(measure(5, false, 9));
    expect(ms[0].elasticity).toBeCloseTo(0.85, 1);
    expect(ms[0].r).toBeGreaterThan(0.8);
    const res = correlationResults(ms, base);
    expect(res[0].status).toBe("normal");
    expect(res[4].status).toBe("supheli");
  });
});

describe("sektör eğilimi", () => {
  it("AYD büyürken beyanı düşen mağaza işaretlenir", () => {
    const mk = (unitId: number, g: number) =>
      trendMeasure({
        unitId,
        categoryCode: "giyim",
        lastMonth: "2026-11-01",
        declared: (m) => (m >= "2026-06-01" ? 100 * (1 + g) : 100),
        ayd: (m) => (m >= "2026-06-01" ? 130 : 100),
        footfall: () => 1000,
        cpi: (m) => (m >= "2026-06-01" ? 130 : 100),
      })!;
    const res = trendResults([mk(1, 0.3), mk(2, 0.28), mk(3, 0.32), mk(4, 0.29), mk(5, -0.05)]);
    expect(res[0].status).toBe("normal");
    expect(res[4].status).toBe("supheli");
    expect(res[4].metric).toBeLessThan(-0.2);
  });
});

describe("iade, iptal ve indirim", () => {
  it("kategori emsallerinin çok üstündeki iade oranı şüpheli", () => {
    const months = (refund: number) => Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}-01`, gross: 100, refunds: refund, discounts: 5 }));
    const ms = [2, 2.2, 1.8, 2.1].map((r, i) => refundMeasure({ unitId: i + 1, categoryCode: "giyim", months: months(r), zCancels: 10, zReceipts: 1000 }));
    ms.push(refundMeasure({ unitId: 9, categoryCode: "giyim", months: months(9), zCancels: 10, zReceipts: 1000 }));
    const res = refundResults(ms, base);
    expect(res[0].status).toBe("normal");
    expect(res[4].status).toBe("supheli");
  });
});

describe("Benford ve tutar örüntüsü", () => {
  it("geniş aralıklı log-tekdüze tutarlar Benford'a uyar", () => {
    const rnd = seededRandom(11);
    const vals = Array.from({ length: 3000 }, () => 10 ** (2 + rnd() * 4));
    const b = benfordFirstDigit(vals);
    expect(b.applicable).toBe(true);
    expect(b.mad).toBeLessThan(0.012);
  });

  it("dar aralıktaki tutarlarda ilk basamak testi uygulanamaz", () => {
    expect(benfordFirstDigit(Array.from({ length: 200 }, (_, i) => 50000 + i)).applicable).toBe(false);
  });

  it("uydurulmuş yuvarlak tutarlar son iki basamak ve yuvarlaklık testine takılır", () => {
    const rnd = seededRandom(5);
    const fake = Array.from({ length: 300 }, () => Math.round(20 + rnd() * 80) * 1000);
    expect(lastTwoDigits(fake).p).toBeLessThan(0.0001);
    expect(roundAmounts(fake).share).toBe(1);
    const real = Array.from({ length: 300 }, () => 20000 + rnd() * 80000);
    expect(lastTwoDigits(real).p).toBeGreaterThan(0.001);
  });
});

describe("operasyonel göstergeler", () => {
  it("elektrik tüketimine göre cirosu emsallerden çok düşük mağaza şüpheli", () => {
    const ms = [1, 2, 3, 4].map((i) => ({ unitId: i, categoryCode: "giyim", turnover: 12_000_000 * (1 + i * 0.02), months: 12, kwh: 60_000, registers: 2, employees: 8 }));
    ms.push({ unitId: 5, categoryCode: "giyim", turnover: 3_000_000, months: 12, kwh: 60_000, registers: 2, employees: 8 });
    const res = operationalResults(ms, base);
    expect(res[0].status).toBe("normal");
    expect(res[4].status).toBe("supheli");
  });
});

describe("kira eşiği altında yığılma", () => {
  const tiers = [{ from: 0, rate: 0.1 }];
  it("eşiğin hemen altında toplanan beyanlar şüpheli", () => {
    // asgari kira 100.000 → eşik 1.000.000
    const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}-01`, turnover: i < 6 ? 980_000 - i * 1000 : 700_000, minRent: 100_000, tiers }));
    const r = thresholdResult(1, months);
    expect(r.status).toBe("supheli");
    expect(r.metrics.esikAlti).toBe(6);
  });

  it("eşiğin iki yanına dağılan beyanlar normal", () => {
    const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}-01`, turnover: i % 2 ? 980_000 : 1_020_000, minRent: 100_000, tiers }));
    expect(thresholdResult(1, months).status).toBe("normal");
  });
});

describe("kiracı risk geçmişi ve regresyon özeti", () => {
  it("doğrulanmış vakası olan kiracı izlenir, temiz kiracı normal", () => {
    const clean = { unitId: 1, certainMonths: 0, strongMonths: 0, verifiedCases: 0, rejectedCases: 0, additionalRent: 0, lateDeclarations: 0, otherMalls: 0, groupName: null, groupTenants: 0, groupVerifiedCases: 0, groupCertainMonths: 0 };
    expect(historyResult(clean, base).status).toBe("normal");
    expect(historyResult({ ...clean, verifiedCases: 2, certainMonths: 3 }, base).status).toBe("supheli");
  });

  it("üst üste üç ay güven aralığı altında kalan beyan şüpheli", () => {
    const m = (month: string, declared: number) => ({ month, declared, expected: 100, lower: 90, upper: 110 });
    expect(regressionResult(1, [m("2026-01-01", 100), m("2026-02-01", 101)]).status).toBe("yetersiz_veri");
    const year = (below: number[]) => Array.from({ length: 11 }, (_, i) => m(`2026-${String(i + 1).padStart(2, "0")}-01`, below.includes(i) ? 85 : 100));
    expect(regressionResult(1, year([3])).status).toBe("normal"); // tek ay rastlantı olabilir
    expect(regressionResult(1, year([2, 6])).status).toBe("izle");
    const r = regressionResult(1, [m("2026-01-01", 100), m("2026-02-01", 80), m("2026-03-01", 82), m("2026-04-01", 84)]);
    expect(r.status).toBe("supheli");
    expect(r.metrics.farkAltSinir).toBe(10 + 8 + 6);
  });
});
