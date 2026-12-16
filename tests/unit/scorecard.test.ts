import { describe, expect, it } from "vitest";
import { buildScorecard, gradeOf, median, scoreCompliance, type Benchmarks, type ScorecardInput } from "@/domain/scorecard";
import type { ControlSignal } from "@/domain/signals/types";

const healthy: ScorecardInput = {
  category: "giyim",
  netM2: 400,
  turnover12: 48_000_000,
  turnoverPrev12: 40_000_000,
  turnover3: 13_000_000,
  turnoverPrev3: 11_000_000,
  rent12: 4_300_000,
  monthsAboveBreakpoint: 10,
  monthsDeclared: 12,
  cashShare: 0.14,
  refundRate: 0.04,
  basket: 1500,
  lateDeclarations: 0,
  missingDeclarations: 0,
  avgDaysLate: 0,
  maxDaysLate: 0,
  overdueAmount: 0,
  oldestOverdueDays: 0,
  invoices12: 12,
  monthsToExpiry: 30,
};
const bench: Benchmarks = { m2Sales: 10_000, ocr: 0.09, yoy: 0.2, cashShare: 0.14, refundRate: 0.04, basket: 1500 };

const signal = (over: Partial<ControlSignal>): ControlSignal => ({
  source: "kural",
  code: "R01",
  title: "Beyan, banka POS kart tutarının altında",
  mallId: 1,
  tenantId: 1,
  unitId: 1,
  leaseId: 1,
  periodStart: "2026-10-01",
  periodEnd: "2026-10-31",
  certainty: "kesin",
  severity: 0.8,
  turnoverEffect: 250_000,
  rentEffect: null,
  message: "POS kart tutarı beyanı aşıyor",
  ...over,
});

describe("kiracı karnesi", () => {
  it("sağlıklı ve temiz kiracı A alır, öneri izlemedir", () => {
    const c = buildScorecard(healthy, bench, []);
    expect(c.grade).toBe("A");
    expect(c.score).toBeGreaterThan(95);
    expect(c.recommendations[0].action).toBe("izle");
    expect(c.warnings).toHaveLength(0);
  });

  it("kesin bulgu notu en fazla D yapar ve tam denetim önerir", () => {
    const c = buildScorecard(healthy, bench, [signal({})]);
    expect(["D", "E"]).toContain(c.grade);
    expect(c.compliance.risk).toBeGreaterThanOrEqual(72);
    expect(c.recommendations[0].action).toBe("tam_denetim");
    expect(c.warnings.some((w) => w.tone === "critical")).toBe(true);
  });

  it("aynı kontrolün aylık tekrarlarını tek grupta toplar, farkları toplamaz", () => {
    const r = scoreCompliance([
      signal({ certainty: "guclu", code: "R08", severity: 0.5, turnoverEffect: 100_000, periodStart: "2026-08-01" }),
      signal({ certainty: "guclu", code: "R08", severity: 0.7, turnoverEffect: 150_000, periodStart: "2026-09-01" }),
      signal({ certainty: "guclu", code: "R08", severity: 0.6, turnoverEffect: 120_000, periodStart: "2026-10-01" }),
    ]);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0].months).toBe(3);
    expect(r.groups[0].severity).toBe(0.7);
    expect(r.turnoverEffect).toBe(150_000);
    // 3 ay tekrar eden güçlü işaret: 0,6 × 1,15 × 0,7
    expect(r.risk).toBeCloseTo(48.3, 1);
  });

  it("tek ayda kalan zayıf işaret yarı ağırlıkla sayılır", () => {
    const once = scoreCompliance([signal({ certainty: "zayif", code: "R17", severity: 0.5 })]);
    expect(once.risk).toBeCloseTo(8.8, 1);
    expect(once.groups[0].action).toBe("izle");
  });

  it("30 günü aşan kira borcu ihtar önerir ve ayrılma olasılığını artırır", () => {
    const late = { ...healthy, avgDaysLate: 25, maxDaysLate: 62, overdueAmount: 320_000, oldestOverdueDays: 62 };
    const c = buildScorecard(late, bench, []);
    expect(c.recommendations[0].action).toBe("ihtar");
    expect(c.churn.probability).toBeGreaterThan(buildScorecard(healthy, bench, []).churn.probability);
    expect(c.grade).not.toBe("A");
    expect(c.deviations.find((d) => d.key === "odeme")!.tone).toBe("critical");
  });

  it("kira/ciro oranı kritik eşiği aşınca finansal sağlık ve sapma işareti düşer", () => {
    const stressed = { ...healthy, rent12: 8_500_000, turnoverPrev12: 60_000_000, turnoverPrev3: 17_000_000 };
    const c = buildScorecard(stressed, bench, []);
    const ocr = c.deviations.find((d) => d.key === "ocr")!;
    expect(ocr.tone).toBe("critical");
    expect(c.pillars.find((p) => p.key === "finansal")!.score).toBeLessThan(40);
    expect(c.recommendations.some((r) => r.action === "kiralama")).toBe(true);
  });

  it("verilmeyen beyan cezai şart önerir", () => {
    const c = buildScorecard({ ...healthy, missingDeclarations: 1 }, bench, []);
    expect(c.recommendations.some((r) => r.action === "ceza")).toBe(true);
    expect(c.deviations.find((d) => d.key === "beyan")!.tone).toBe("critical");
  });

  it("not eşikleri ve medyan", () => {
    expect([90, 75, 60, 45, 10].map(gradeOf)).toEqual(["A", "B", "C", "D", "E"]);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([null, undefined])).toBeNull();
  });
});
