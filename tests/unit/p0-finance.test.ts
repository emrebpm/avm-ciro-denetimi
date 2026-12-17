import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import type { Tx } from "@/db/scoped";
import type { TurnoverDefinition } from "@/db/schema";
import { distinctStatementLines, parseBankCsv } from "@/domain/reconciliation/bank";
import { recalculate } from "@/domain/reconciliation/recalc";
import { leaseForMonth } from "@/domain/leases";
import { runAnalysis } from "@/domain/analytics/run";
import type { AnalysisInput, UnitInfo, DeclRow } from "@/domain/analytics/types";
import { auditDifferenceByMonth, syncYearEndAccrual } from "@/server/services/accruals";

const definition: TurnoverDefinition = { kdvHaric: true, iadeDusulur: true, indirimDusulur: true, hediyeKartiDahil: false, onlineSatisDahil: false, personelSatisiDahil: false };
const months = Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, "0")}-01`);
const annualLease = { id: 7, mall_id: 1, tenant_id: 12, unit_id: 9, reconciliation: "yillik", definition, start_date: "2025-01-01", end_date: "2025-12-31" };
const declaration = (m: string, net = 95_000) => ({ m, net, refunds: 0, discounts: 0 });
const terms = { valid_from: "2025-01-01", valid_to: null, min_rent: 10_000, tiers: [{ from: 0, rate: 0.10 }] };
const dialect = new PgDialect();

function annualTx(opts: { monthly?: ReturnType<typeof declaration>[]; annual?: number; start?: string; existing?: boolean; pending?: number } = {}) {
  const monthly = opts.monthly ?? months.map((m) => declaration(m));
  const writes: { sql: string; params: unknown[] }[] = [];
  const execute = vi.fn(async (query: SQL) => {
    const { sql, params } = dialect.sqlToQuery(query);
    if (sql.includes("pg_advisory")) return [];
    if (sql.includes("from leases")) return [{ ...annualLease, start_date: opts.start ?? annualLease.start_date }];
    if (sql.includes("from lease_terms")) return [terms];
    if (sql.includes("from declarations") && sql.includes("'aylik'")) {
      return monthly.filter((d) => d.m >= String(params[1]) && d.m <= String(params[2]));
    }
    if (sql.includes("from declarations") && sql.includes("'yillik'")) return opts.annual == null ? [] : [declaration("2025-01-01", opts.annual)];
    // Yıl içinde bu sistemden faturalanmış ek kira (asgari kira ERP'nin sözleşme faturasıdır, sözleşmeden düşülür; B12).
    if (sql.includes("sum(additional_rent) filter")) return [{ v: 0, pending: opts.pending ?? 0 }];
    // Aynı yılın önceki denetim farkları (birikimli matrah ve yıl sonu mahsubu): bu senaryolarda yok.
    if (sql.includes("from accruals a") && sql.includes("'denetim_farki'")) return [];
    if (sql.includes("from accruals") && sql.includes("'yil_sonu'")) return opts.existing ? [{ id: 42, status: "taslak" }] : [];
    if (sql.includes("insert into accruals") || sql.includes("update accruals")) {
      writes.push({ sql, params });
      return [{ id: 42 }];
    }
    throw new Error(sql);
  });
  return { tx: { execute } as unknown as Tx, writes };
}

describe("yıllık kira ve onay dayanağı", () => {
  it("tek aylık vaka için tüm yılın matrahını kullanır", async () => {
    const { tx } = annualTx();
    const result = await auditDifferenceByMonth(tx, 7, "2025-02-01", "2025-02-01", 100_000);
    expect(result).toEqual([{ month: "2025-02-01", turnoverGap: 100_000, declaredBase: 95_000, rent: 4_000 }]);
  });

  it("yıllık kira eşiğini parçalı vaka farklarına yalnız bir kez uygular", async () => {
    const { tx } = annualTx();
    const result = await auditDifferenceByMonth(tx, 7, "2025-02-01", "2025-03-01", 100_000);
    expect(result.map(({ turnoverGap, rent }) => [turnoverGap, rent])).toEqual([[50_000, 0], [50_000, 4_000]]);
  });

  it("kısmi sözleşme yılında yıllık beyanı ve yalnız etkin ayların asgari kirasını kullanır", async () => {
    const { tx } = annualTx({ start: "2025-07-15", annual: 550_000 });
    const result = await auditDifferenceByMonth(tx, 7, "2025-07-01", "2025-07-01", 100_000);
    expect(result[0].rent).toBe(5_000);
  });

  it("eksik ayı içeren yeni yıllık taslağı onaya kapatır", async () => {
    const { tx, writes } = annualTx({ monthly: months.slice(0, -1).map((m) => declaration(m)) });
    const result = await syncYearEndAccrual(tx, 7, 2025);
    expect(result).toMatchObject({ action: "olusturuldu", missingMonths: 1, approvalBlocked: true });
    expect(writes[0].sql).toContain("declaration_missing");
    expect(writes[0].params.at(-1)).toBe(true);
  });

  it("yıllık beyan mevcutsa eski taslağın eksik bayrağını temizler", async () => {
    const { tx, writes } = annualTx({ monthly: [], annual: 1_400_000, existing: true });
    const result = await syncYearEndAccrual(tx, 7, 2025);
    expect(result).toMatchObject({ action: "guncellendi", approvalBlocked: false });
    expect(writes[0].sql).toContain("declaration_missing");
    expect(writes[0].params.at(-2)).toBe(false);
    // Yıllık ciro kirası 140.000 TL − yılın asgari kirası 12 × 10.000 TL (aylık kayıt onayından bağımsız, B12) = 20.000 TL.
    expect(writes[0].params[4]).toBe(20_000);
  });

  it("onaysız aylık mahsup varken yıllık onayı engeller", async () => {
    const { tx } = annualTx({ pending: 1 });
    expect(await syncYearEndAccrual(tx, 7, 2025)).toMatchObject({ missingMonths: 0, approvalBlocked: true });
  });
});

describe("mükerrer satış ve banka hareketi", () => {
  it("aynı 5.000 TL paket servisi ve banka tahsilatını bir kez matraha ekler", () => {
    const month = "2025-11-01";
    const result = recalculate({
      months: [month], definition, vatRate: 0.1, receiptFlags: new Map(), structuring: new Map(),
      declared: new Map([[month, { net: 100_000, refunds: 0, discounts: 0, vat: 10_000, cash: 0, card: 110_000, other: 0 }]]),
      z: new Map([[month, { net: 100_000, card: 110_000, cash: 0, other: 0, days: 30, openDays: 30 }]]),
      docs: [{ id: 1, kind: "paket_servis", month, amount: 5_500, rate: null, vatIncluded: true, outsideOkc: true, counterparty: "Platform" }],
      bank: new Map([[month, { posOver: 5_500, cashExcess: 0, foreignPos: 0 }]]),
      termsFor: () => ({ minRent: 0, tiers: terms.tiers }),
    });
    expect(result.months[0]).toMatchObject({ recalculated: 105_000, gap: 5_000, additionalRent: 500 });
    expect(result.months[0].findings.some((f) => f.code === "M19")).toBe(true);
  });

  it("örtüşen ekstreleri işlem referansıyla tekilleştirir ve ayrı referanslı aynı tutarları korur", () => {
    const rows = parseBankCsv("Tarih;Açıklama;Tutar;Referans\n2025-11-01;POS;5000;A\n2025-11-01;POS;5000;B").lines;
    const originals = rows.map((r) => ({ ...r, bank: "Banka", documentId: 1 }));
    expect(distinctStatementLines([...originals, { ...originals[0], description: "POS üye işyeri", documentId: 2 }])).toEqual(originals);
    const noRef = originals.map((r) => ({ ...r, transactionRef: null }));
    expect(distinctStatementLines([...noRef, { ...noRef[0], documentId: 2 }])).toEqual(noRef);
  });
});

describe("sözleşme ve dönem eşleştirmesi", () => {
  const oldLease = { leaseId: 2, leaseStart: "2025-01-01", leaseEnd: "2025-06-15", tenantId: 3 };
  const newLease = { leaseId: 7, leaseStart: "2025-06-16", leaseEnd: "2025-12-31", tenantId: 12 };
  const futureLease = { leaseId: 8, leaseStart: "2026-01-01", leaseEnd: "2026-12-31", tenantId: 18 };

  it("eski ayı yeni veya ileri tarihli sözleşmeye bağlamaz, belirsiz devir ayını atamaz", () => {
    const leases = [futureLease, newLease, oldLease];
    expect(leaseForMonth(leases, "2025-05-01")).toBe(oldLease);
    expect(leaseForMonth(leases, "2025-06-01")).toBeUndefined();
    expect(leaseForMonth(leases, "2025-06-01", 2)).toBe(oldLease);
    expect(leaseForMonth(leases, "2025-06-01", 7)).toBe(newLease);
    expect(leaseForMonth(leases, "2025-05-01", 7)).toBeUndefined();
  });

  it("devir ayındaki bulguda beyanın sözleşmesini ve yalnız onun Z raporlarını kullanır", () => {
    const month = "2025-06-01";
    const unit = (lease: typeof oldLease, rate: number): UnitInfo => ({
      ...lease, unitId: 9, mallId: 1, categoryCode: "giyim", netM2: 100, unitCode: "A-09", brandName: "Mağaza",
      definition, dueDay: 10, termsFor: () => ({ minRent: 0, tiers: [{ from: 0, rate }] }),
    });
    const oldUnit = unit(oldLease, .1);
    const newUnit = unit(newLease, .2);
    const row: DeclRow = { month, leaseId: 2, gross: 100_000, net: 100_000, refunds: 0, discounts: 0, vat: 0, cash: 100_000, card: 0, other: 0, receipts: 100, isLate: false, version: 1 };
    const evidence = (date: string, tenantId: number, net: number) => ({ date, tenantId, net, deviceId: tenantId, zNo: 1, cumulative: net, vat: 0, card: 0, cash: net, receipts: 100 });
    const input: AnalysisInput = {
      months: [month], lastDataDate: "2025-06-30", units: [newUnit], leasesByUnit: new Map([[9, [oldUnit, newUnit]]]),
      sales: new Map([[9, new Map([[month, row]])]]), periods: new Map(), pos: new Map(),
      z: new Map([[9, [evidence("2025-06-10", 3, 120_000), evidence("2025-06-20", 12, 300_000)]]]),
      mallDays: new Map(), activity: new Map(), closures: new Map(), calendar: new Map(), rain: new Map(),
      cpi: new Map(), categoryCpiCode: new Map(), lateAndCorrections: new Map(),
      rules: [{ code: "R02", certainty: "kesin", weight: 1, enabled: true, params: { tolerans: 0 } }],
      auditCapacity: 0, randomShare: 0,
    };
    const result = runAnalysis(input);
    expect(result.findings.find((f) => f.ruleCode === "R02")?.gapAmount).toBe(20_000);
    expect(result.risks[0].estRentLoss).toBe(2_000);
  });
});
