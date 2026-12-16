import { describe, expect, it } from "vitest";
import { evaluateRules, type UnitMonthContext } from "@/domain/rules/engine";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import type { DeclRow, RuleConfig, ZRow } from "@/domain/analytics/types";
import { eachDay } from "@/lib/dates";

const rules: RuleConfig[] = RULE_CATALOG.filter((r) => r.phase === "MVP").map((r) => ({ code: r.code, certainty: r.certainty, weight: r.weight, enabled: true, params: { ...r.params } }));
const days = eachDay("2026-11-01", "2026-11-30");

/** Aylık beyan: 30 gün × 40.000 TL net, günde 100 fiş. */
function monthDecl(net = 1_200_000, o: Partial<DeclRow> = {}): DeclRow {
  const vat = net * 0.2;
  return { month: "2026-11-01", gross: net, refunds: 0, discounts: 0, net, vat, cash: (net + vat) * 0.2, card: (net + vat) * 0.8, other: 0, receipts: 3000, isLate: false, version: 1, ...o };
}

function ctx(o: Partial<UnitMonthContext> = {}): UnitMonthContext {
  return {
    unitId: 7,
    month: "2026-11-01",
    days,
    coldStart: false,
    decl: monthDecl(),
    dueDate: "2026-12-10",
    asOf: "2026-12-15",
    periods: [],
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
    ...o,
  };
}

/** Beyanla birebir uyumlu günlük Z raporları; `scale` ile Z neti beyandan büyütülür. */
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

describe("kural motoru (aylık beyan)", () => {
  it("tutarlı bir ayda kesin bulgu üretmez", () => {
    const f = evaluateRules(ctx({ z: zReports() }), rules);
    expect(f.filter((x) => x.certainty === "kesin")).toHaveLength(0);
  });

  it("R02: ay içindeki Z raporu net toplamı aylık beyanı aşarsa fark tutarıyla kesin bulgu üretir", () => {
    const f = evaluateRules(ctx({ z: zReports(1.1) }), rules);
    const r02 = f.find((x) => x.ruleCode === "R02");
    expect(r02).toBeDefined();
    expect(r02!.certainty).toBe("kesin");
    expect(r02!.gapAmount).toBeCloseTo(30 * 4_000, 0);
  });

  it("R02: eksik Z günleri Z toplamını yalnız düşürür; beyan tam ise bulgu yok", () => {
    const f = evaluateRules(ctx({ z: zReports(1, [1010, 1011, 1012]) }), rules);
    expect(codes(f)).not.toContain("R02");
    expect(codes(f)).toContain("R04");
  });

  it("R04: Z numarası boşluğunu yakalar", () => {
    const z = zReports(1, [1010, 1011]);
    const f = evaluateRules(ctx({ z }), rules);
    const r04 = f.find((x) => x.ruleCode === "R04");
    expect(r04?.details).toMatchObject({ eksik: 2 });
  });

  it("R01: banka POS kart tahsilatı aylık beyanın üstündeyse kesin bulgu", () => {
    const pos = days.map((d) => ({ date: d, deviceId: 9, card: 70_000, txn: 120 }));
    const f = evaluateRules(ctx({ pos }), rules);
    expect(codes(f)).toContain("R01");
  });

  it("R06: beyandaki fiş adedi Z raporlarının toplamından azsa", () => {
    const f = evaluateRules(ctx({ z: zReports(), decl: monthDecl(1_200_000, { receipts: 2800 }) }), rules);
    const r06 = f.find((x) => x.ruleCode === "R06");
    expect(r06?.details).toMatchObject({ beyanFis: 2800, zFis: 3000 });
  });

  it("R07: süresi geçen aylık beyan yoksa ve mağaza faalse bulgu; kapanış varsa bastırılır", () => {
    const activity = new Map(days.map((d) => [d, { date: d, kwh: 300 }]));
    const open = evaluateRules(ctx({ decl: null, activity, activityMedianKwh: 300 }), rules).find((x) => x.ruleCode === "R07");
    expect(open?.suppressed).toBe(false);
    const notDue = evaluateRules(ctx({ decl: null, activity, activityMedianKwh: 300, asOf: "2026-12-05" }), rules).find((x) => x.ruleCode === "R07");
    expect(notDue).toBeUndefined();
    const closed = evaluateRules(
      ctx({ decl: null, activity, activityMedianKwh: 300, closures: [{ start: "2026-11-01", end: "2026-11-30", reason: "tadilat" }] }),
      rules,
    ).find((x) => x.ruleCode === "R07");
    expect(closed?.suppressed).toBe(true);
    expect(closed?.suppressionReason).toBe("tadilat");
  });

  it("R16: aylık beyanda brüt − iade − indirim net ciroya eşit değilse", () => {
    const f = evaluateRules(ctx({ decl: monthDecl(1_200_000, { gross: 1_250_000 }) }), rules);
    expect(f.find((x) => x.ruleCode === "R16")?.gapAmount).toBeCloseTo(50_000, 0);
  });

  it("R24: 3 aylık beyan aylıkların toplamından fazlaysa fark kesin bulgudur", () => {
    const periods = [{ type: "uc_aylik" as const, start: "2026-09-01", end: "2026-11-30", declared: 3_800_000, monthlySum: 3_600_000, monthsDeclared: 3, monthsTotal: 3 }];
    const r24 = evaluateRules(ctx({ periods }), rules).find((x) => x.ruleCode === "R24");
    expect(r24?.certainty).toBe("kesin");
    expect(r24?.gapAmount).toBeCloseTo(200_000, 0);
    const partial = evaluateRules(ctx({ periods: [{ ...periods[0], monthsDeclared: 2 }] }), rules);
    expect(codes(partial)).not.toContain("R24");
    const same = evaluateRules(ctx({ periods: [{ ...periods[0], declared: 3_601_000 }] }), rules);
    expect(codes(same)).not.toContain("R24");
  });

  it("R08 yalnız düşük nakit payında, R25 karttan ima edilen açıkta tetiklenir (ayrı kurallar)", () => {
    const peers = { cashShare: [0.18, 0.2, 0.22, 0.19, 0.21, 0.2, 0.2, 0.23, 0.17], refundRate: [], logProductivity: [] };
    // Nakit payı %20, emsal medyanı %20: R08 yok. Banka POS kartı beyandaki kartın çok üstünde: R25 var.
    const pos = days.map((d) => ({ date: d, deviceId: 9, card: 60_000, txn: 120 }));
    const f = evaluateRules(ctx({ peers, pos }), rules);
    expect(codes(f)).not.toContain("R08");
    expect(codes(f)).toContain("R25");
    // Nakit payı %2 (emsalin çok altında), kart POS ile uyumlu: R08 var.
    const low = monthDecl(1_200_000, { cash: 1_440_000 * 0.02, card: 1_440_000 * 0.98 });
    const f2 = evaluateRules(ctx({ peers, decl: low }), rules);
    expect(codes(f2)).toContain("R08");
  });

  it("R24: kira etkisi dönemin aylarına dağıtılan farkın kademeli kira karşılığıdır", () => {
    const tiers = [{ from: 0, rate: 0.1 }];
    const months = ["2026-09-01", "2026-10-01", "2026-11-01"].map((month) => ({ month, declared: 1_200_000, minRent: 50_000, tiers }));
    const periods = [{ type: "uc_aylik" as const, start: "2026-09-01", end: "2026-11-30", declared: 3_900_000, monthlySum: 3_600_000, monthsDeclared: 3, monthsTotal: 3, months }];
    const r24 = evaluateRules(ctx({ periods }), rules).find((x) => x.ruleCode === "R24");
    expect(r24?.gapAmount).toBeCloseTo(300_000, 0);
    // Her ayın cirosu asgari kiranın üstünde: kira etkisi = 300.000 × %10
    expect(r24?.rentImpact).toBeCloseTo(30_000, 0);
  });

  it("R23: son 6 aydaki geç beyan ve düzeltme sayısı eşiği aşarsa", () => {
    const f = evaluateRules(ctx({ lateCount: 2, correctionCount: 1 }), rules);
    expect(codes(f)).toContain("R23");
  });

  it("devre dışı kural ve soğuk başlangıç kuralı susturur", () => {
    const off = rules.map((r) => (r.code === "R02" ? { ...r, enabled: false } : r));
    expect(codes(evaluateRules(ctx({ z: zReports(1.1) }), off))).not.toContain("R02");
    const cold = evaluateRules(ctx({ coldStart: true, z: zReports(1.1) }), rules);
    expect(cold.every((x) => x.certainty === "kesin")).toBe(true);
  });
});
