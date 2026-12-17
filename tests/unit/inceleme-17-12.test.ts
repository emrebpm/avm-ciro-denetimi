/**
 * 17.12 inceleme raporlarından alınan düzeltmeler: dönüş adresi, CSV formül koruması, oran ve tutar okuma, valör kayması,
 * yıl içi kira koşulu değişimi, aynı belgenin ikinci yüklemesi, ÖKC dışı POS, kira etkisinin kaynağı ve örneklem.
 */
import { describe, expect, it } from "vitest";
import { safeReturnPath } from "@/lib/auth/return-path";
import { forwardedIp } from "@/lib/auth/client-ip";
import { csvCell } from "@/lib/csv";
import { asciiFilename, attachmentHeader } from "@/lib/content-disposition";
import { parseRate } from "@/domain/import/sheets";
import { entryDate, parseAmount, reconcilePos, type BankLine, type ZDay } from "@/domain/reconciliation/bank";
import { annualRent, calculateRent } from "@/domain/rent";
import { recalculate } from "@/domain/reconciliation/recalc";
import { pickRandomSample, scoreUnitMonth } from "@/domain/risk";
import { evaluateRules, type UnitMonthContext } from "@/domain/rules/engine";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import type { FindingOut, PosRow, RuleConfig, ZRow } from "@/domain/analytics/types";
import { eachDay } from "@/lib/dates";

describe("giriş sonrası dönüş adresi", () => {
  it("yalnız aynı sitedeki yolları kabul eder", () => {
    expect(safeReturnPath("/vakalar/3?sekme=karar#not")).toBe("/vakalar/3?sekme=karar#not");
    for (const bad of [null, "", "https://kotu.example", "//kotu.example", "/\\kotu.example", "/%5ckotu.example", "/%2F%2Fkotu", "/ a", "javascript:alert(1)"]) {
      expect(safeReturnPath(bad)).toBeNull();
    }
  });

  it("vekil başlığında sağdan güvenilir sayıda adres atlanır", () => {
    expect(forwardedIp("1.1.1.1, 10.0.0.2")).toBe("10.0.0.2");
    expect(forwardedIp(null)).toBeNull();
  });
});

describe("CSV ve indirme adı", () => {
  it("formül olarak çalışabilecek metnin önüne kesme işareti koyar, sayıya dokunmaz", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+90 532")).toBe("'+90 532");
    expect(csvCell("@SUM")).toBe("'@SUM");
    expect(csvCell("-1250,50")).toBe("-1250,50");
    expect(csvCell("satır\rsonu")).toBe("\"satır\rsonu\"");
    expect(csvCell("a;b")).toBe("\"a;b\"");
  });

  it("Türkçe karakterli dosya adı başlığı bozmaz", () => {
    expect(asciiFilename("ÇARŞI-İstanbul Şube Ğ ü.xlsx")).toBe("CARSI-Istanbul Sube G u.xlsx");
    const h = attachmentHeader("rapor-ÇRŞ.xlsx");
    expect(h).toMatch(/^attachment; filename="rapor-CRS\.xlsx"; filename\*=UTF-8''rapor-%C3%87R%C5%9E\.xlsx$/);
    expect(/^[\x20-\x7e]*$/.test(h)).toBe(true);
  });
});

describe("oran ve tutar okuma", () => {
  it("yüzde işareti ve ondalık ayırıcı oranı doğru okur", () => {
    expect(parseRate("0.045")).toBeCloseTo(0.045);
    expect(parseRate("%0,5")).toBeCloseTo(0.005);
    expect(parseRate("0.500")).toBeCloseTo(0.5);
    expect(parseRate("8")).toBeCloseTo(0.08);
    expect(parseRate(0.08)).toBeCloseTo(0.08);
    expect(parseRate("%12")).toBeCloseTo(0.12);
  });

  it("sonda eksi işaretli ekstre tutarı eksidir", () => {
    expect(parseAmount("5.000,00-")).toBe(-5000);
    expect(parseAmount("-5.000,00")).toBe(-5000);
    expect(parseAmount("(5.000,00)")).toBe(-5000);
    expect(parseAmount("5.000,00")).toBe(5000);
  });

  it("MT940 kayıt tarihi yıl dönümünde doğru yıla yazılır", () => {
    expect(entryDate("2026-01-02", "1231")).toBe("2025-12-31");
    expect(entryDate("2025-12-31", "0102")).toBe("2026-01-02");
    expect(entryDate("2026-06-15", "0614")).toBe("2026-06-14");
  });
});

describe("POS–Z valör kayması (F1)", () => {
  const z = (date: string, card: number): ZDay => ({ date, card, cash: 0, other: 0 });
  const pos = (txnDate: string, amount: number): BankLine => ({ kind: "pos", txnDate, amount, commission: 0, merchantTaxNo: null, terminalId: null } as unknown as BankLine);

  it("iki günün kartı tek valörle gelirse fazla sayılmaz", () => {
    const r = reconcilePos([pos("2026-11-02", 200_000)], [z("2026-11-01", 100_000), z("2026-11-02", 100_000)], { onlyZDays: true });
    expect(r.overAmount).toBe(0);
    expect(r.months[0].over).toBe(0);
  });

  it("ay sonu valörü sonraki aya fazla yazmaz, gerçek fazla yine bulunur", () => {
    const shifted = reconcilePos([pos("2026-11-02", 100_000)], [z("2026-10-31", 100_000), z("2026-11-02", 0)], { onlyZDays: true });
    expect(shifted.overAmount).toBe(0);
    const extra = reconcilePos([pos("2026-11-02", 300_000)], [z("2026-11-01", 100_000), z("2026-11-02", 100_000)], { onlyZDays: true });
    expect(extra.overAmount).toBe(100_000);
  });
});

describe("yıl içinde kira koşulu değişimi (F5)", () => {
  it("eşikler ay ay toplanır: 6 × 1 mn + 6 × 1,3 mn = 13,8 mn", () => {
    const first = [{ from: 0, rate: 0.05 }, { from: 1_000_000, rate: 0.08 }];
    const second = [{ from: 0, rate: 0.05 }, { from: 1_300_000, rate: 0.08 }];
    const r = annualRent(18_000_000, 0, [{ months: 6, tiers: first, weight: 0 }, { months: 6, tiers: second, weight: 0 }]);
    expect(r.turnoverRent).toBe(1_026_000);
    // Tek koşulda eski davranışla aynı.
    expect(annualRent(18_000_000, 0, [{ months: 12, tiers: first, weight: 0 }]).turnoverRent).toBe(calculateRent(18_000_000, 0, first, 12).turnoverRent);
  });

  it("oran da değiştiyse yıl dönemlere bölünür", () => {
    const r = annualRent(12_000_000, 0, [
      { months: 6, tiers: [{ from: 0, rate: 0.05 }], weight: 6_000_000 },
      { months: 6, tiers: [{ from: 0, rate: 0.1 }], weight: 6_000_000 },
    ]);
    expect(r.turnoverRent).toBe(900_000);
  });
});

describe("aynı belgenin ikinci yüklemesi (K3)", () => {
  const def = { kdvHaric: true, iadeDusulur: true, indirimDusulur: true, hediyeKartiDahil: false, onlineSatisDahil: false, personelSatisiDahil: false };
  const month = "2026-10-01";
  const run = (docs: Parameters<typeof recalculate>[0]["docs"]) =>
    recalculate({
      months: [month],
      declared: new Map([[month, { net: 100_000, refunds: 0, discounts: 0, vat: 0, cash: 0, card: 0, other: 0 }]]),
      z: new Map(),
      docs,
      bank: new Map(),
      receiptFlags: new Map(),
      structuring: new Map(),
      vatRate: 0.2,
      definition: def,
      termsFor: () => ({ minRent: 0, tiers: [{ from: 0, rate: 0.1 }] }),
    }).months[0];

  it("aynı mizan iki kez yüklense de kaynak tutarı katlanmaz; yeni sürüm eskisinin yerine geçer", () => {
    const mizan = { kind: "muhasebe_600" as const, month, rate: null, vatIncluded: false, outsideOkc: false, counterparty: null };
    const once = run([{ id: 1, amount: 110_000, ...mizan }]);
    const twice = run([{ id: 1, amount: 110_000, ...mizan }, { id: 2, amount: 110_000, ...mizan }]);
    expect(twice.sources.find((s) => s.kind === "muhasebe_600")?.net).toBe(110_000);
    expect(twice.gap).toBe(once.gap);
    const revised = run([{ id: 1, amount: 110_000, ...mizan }, { id: 2, amount: 105_000, ...mizan }]);
    expect(revised.sources.find((s) => s.kind === "muhasebe_600")?.net).toBe(105_000);
  });
});

describe("analiz düzeltmeleri", () => {
  const rules: RuleConfig[] = RULE_CATALOG.filter((r) => r.phase === "MVP").map((r) => ({ code: r.code, certainty: r.certainty, weight: r.weight, enabled: true, params: { ...r.params } }));
  const days = eachDay("2026-11-01", "2026-11-30");
  const ctx = (o: Partial<UnitMonthContext>): UnitMonthContext => ({
    unitId: 7,
    month: "2026-11-01",
    days,
    coldStart: false,
    decl: { month: "2026-11-01", gross: 1_200_000, refunds: 0, discounts: 0, net: 1_200_000, vat: 240_000, cash: 1_440_000, card: 0, other: 0, receipts: 3000, isLate: false, version: 1 },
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
  });

  it("Z'de kart satışı hiç yokken bankada POS tahsilatı R03'ü en yüksek şiddetle tetikler (A4)", () => {
    let cum = 1_000_000;
    const z: ZRow[] = days.map((d, i) => {
      cum += 48_000;
      return { date: d, deviceId: 1, zNo: 100 + i, cumulative: cum, net: 40_000, vat: 8_000, card: 0, cash: 48_000, receipts: 100 };
    });
    const pos: PosRow[] = days.map((d) => ({ date: d, deviceId: 1, card: 35_000, txn: 40 }));
    const r03 = evaluateRules(ctx({ z, pos }), rules).find((f) => f.ruleCode === "R03");
    expect(r03?.severity).toBe(1);
    expect(r03?.gapAmount).toBeGreaterThan(0);
  });

  const finding = (o: Partial<FindingOut>): FindingOut => ({
    unitId: 1, month: "2026-11-01", ruleCode: "R09", certainty: "zayif", severity: 0.5, metric: null, threshold: null, gapAmount: null, message: "", details: {}, suppressed: false, suppressionReason: null, ...o,
  } as FindingOut);

  it("kesin bulgu varsa kira etkisi model farkından değil belgeli farktan hesaplanır (A1)", () => {
    const r = scoreUnitMonth({
      unitId: 1,
      month: "2026-11-01",
      declaredTurnover: 8_298_887,
      minRent: 0,
      tiers: [{ from: 0, rate: 0.09 }],
      findings: [
        finding({ ruleCode: "R02", certainty: "kesin", severity: 0.8, gapAmount: 2_074_722 }),
        finding({ ruleCode: "R30", certainty: "zayif", severity: 0.6, gapAmount: 2_306_154 }),
      ],
      weights: new Map([["R02", 1], ["R30", 0.5]]),
      weakRepeated: () => true,
    });
    expect(r.estTurnoverGap).toBe(2_074_722);
    expect(r.estRentLoss).toBeCloseTo(186_725, 0);
  });

  it("sıfır kapasite ya da sıfır payda örneklem boştur; kota kategori sayısından bağımsız dolar (K12)", () => {
    const c = Array.from({ length: 40 }, (_, i) => ({ unitId: i + 1, categoryCode: i < 30 ? "A" : "B", priority: i }));
    expect(pickRandomSample("2026-11-01", c, 0, 0.2).size).toBe(0);
    expect(pickRandomSample("2026-11-01", c, 10, 0).size).toBe(0);
    expect(pickRandomSample("2026-11-01", c, 20, 0.5).size).toBe(10);
  });
});
