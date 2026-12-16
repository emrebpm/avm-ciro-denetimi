import { describe, expect, it } from "vitest";
import { evaluateRules, type UnitMonthContext } from "@/domain/rules/engine";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import type { DayRow, RuleConfig, ZRow } from "@/domain/analytics/types";
import { eachDay } from "@/lib/dates";

const rules: RuleConfig[] = RULE_CATALOG.map((r) => ({ code: r.code, certainty: r.certainty, weight: r.weight, enabled: true, params: { ...r.params } }));
const days = eachDay("2026-11-01", "2026-11-30");

function day(date: string, net: number): DayRow {
  const vat = net * 0.2;
  return { date, gross: net, refunds: 0, discounts: 0, net, vat, cash: (net + vat) * 0.2, card: (net + vat) * 0.8, other: 0, receipts: Math.round(net / 400), isLate: false, version: 1 };
}

function ctx(o: Partial<UnitMonthContext> = {}): UnitMonthContext {
  return {
    unitId: 7,
    month: "2026-11-01",
    days,
    coldStart: false,
    sales: new Map(days.map((d) => [d, day(d, 40_000)])),
    z: [],
    zPrevByDevice: new Map(),
    pos: [],
    mallDays: new Map(days.map((d) => [d, { date: d, footfall: 30_000, isOpen: true, counterStatus: "normal" }])),
    activity: new Map(),
    activityMedianKwh: 0,
    closures: [],
    peers: { cashShare: [], refundRate: [], logProductivity: [] },
    netM2: 120,
    lateCount: 0,
    correctionCount: 0,
    digitWindow: [],
    ...o,
  };
}

/** Beyanla birebir uyumlu Z raporları; `scale` ile Z neti beyandan büyütülür. */
function zReports(scale = 1, skip: number[] = []): ZRow[] {
  let cum = 5_000_000;
  const out: ZRow[] = [];
  days.forEach((d, i) => {
    const net = 40_000 * scale;
    cum += net * 1.2;
    out.push({ date: d, deviceId: 1, zNo: 1000 + i + 1, cumulative: cum, net, vat: net * 0.2, card: net * 1.2 * 0.8, cash: net * 1.2 * 0.2, receipts: 100 });
  });
  return out.filter((z) => !skip.includes(z.zNo));
}

const codes = (f: { ruleCode: string }[]) => f.map((x) => x.ruleCode).sort();

describe("kural motoru", () => {
  it("tutarlı bir ayda kesin bulgu üretmez", () => {
    const f = evaluateRules(ctx({ z: zReports() }), rules);
    expect(f.filter((x) => x.certainty === "kesin")).toHaveLength(0);
  });

  it("R02: Z raporu net toplamı beyanı aşarsa fark tutarıyla kesin bulgu üretir", () => {
    const f = evaluateRules(ctx({ z: zReports(1.1) }), rules);
    const r02 = f.find((x) => x.ruleCode === "R02");
    expect(r02).toBeDefined();
    expect(r02!.certainty).toBe("kesin");
    expect(r02!.gapAmount).toBeCloseTo(30 * 4_000, 0);
  });

  it("R04: Z numarası boşluğunu yakalar", () => {
    const z = zReports(1, [1010, 1011]);
    const f = evaluateRules(ctx({ z }), rules);
    const r04 = f.find((x) => x.ruleCode === "R04");
    expect(r04?.details).toMatchObject({ eksik: 2 });
  });

  it("R01: banka POS kart tahsilatı beyanın üstündeyse kesin bulgu", () => {
    const pos = days.map((d) => ({ date: d, deviceId: 9, card: 70_000, txn: 120 }));
    const f = evaluateRules(ctx({ pos }), rules);
    expect(codes(f)).toContain("R01");
  });

  it("R07: kayıtlı kapanış varsa beyansız günler bastırılır", () => {
    const sales = new Map([...ctx().sales].filter(([d]) => d < "2026-11-20"));
    const activity = new Map(days.map((d) => [d, { date: d, kwh: 300 }]));
    const open = evaluateRules(ctx({ sales, activity, activityMedianKwh: 300 }), rules).find((x) => x.ruleCode === "R07");
    expect(open?.suppressed).toBe(false);
    const closed = evaluateRules(
      ctx({ sales, activity, activityMedianKwh: 300, closures: [{ start: "2026-11-20", end: "2026-11-30", reason: "tadilat" }] }),
      rules,
    ).find((x) => x.ruleCode === "R07");
    expect(closed?.suppressed).toBe(true);
    expect(closed?.suppressionReason).toBe("tadilat");
  });

  it("devre dışı kural ve soğuk başlangıç kuralı susturur", () => {
    const off = rules.map((r) => (r.code === "R02" ? { ...r, enabled: false } : r));
    expect(codes(evaluateRules(ctx({ z: zReports(1.1) }), off))).not.toContain("R02");
    const cold = evaluateRules(ctx({ coldStart: true, z: zReports(1.1) }), rules);
    expect(cold.every((x) => x.certainty === "kesin")).toBe(true);
  });
});
