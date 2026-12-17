/**
 * İstatistik testlerini analiz çalıştırmasının girdisi ve çıktısıyla hesaplar (test_results tablosu).
 * Seed ve web uygulaması ortak kullanır; "server-only" içermez.
 */
import { and, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import * as s from "@/db/schema";
import { addMonths, eachDay, eachMonth, monthEnd } from "@/lib/dates";
import { imputeFootfall } from "@/domain/forecast/models";
import { fillSeries } from "@/domain/forecast/regression";
import { contractTurnover } from "@/domain/rent";
import { leaseForMonth } from "@/domain/leases";
import {
  correlationResults,
  dailyCorrelation,
  historyResult,
  monthlyCorrelation,
  operationalResults,
  patternResults,
  refundMeasure,
  refundResults,
  regressionResult,
  thresholdResult,
  trendMeasure,
  trendResults,
  type CorrelationMeasure,
  type HistoryFacts,
  type OperationalMeasure,
  type PatternMeasure,
  type RefundMeasure,
  type TrendMeasure,
} from "@/domain/stat-tests/tests";
import type { TestResult } from "@/domain/stat-tests/types";
import type { AnalysisInput, AnalysisOutput, UnitInfo } from "@/domain/analytics/types";
import type { AnyDb } from "./analysis";

export async function computeStatTests(db: AnyDb, input: AnalysisInput, out: AnalysisOutput, ayd: Map<number, Map<string, number>>): Promise<TestResult[]> {
  const lastMonth = input.months[input.months.length - 1];
  const from12 = addMonths(lastMonth, -11);
  const to = monthEnd(lastMonth) < input.lastDataDate ? monthEnd(lastMonth) : input.lastDataDate;
  const base = { periodStart: from12, periodEnd: to };
  const unitIds = input.units.map((u) => u.unitId);
  if (!unitIds.length) return [];
  const unitMap = new Map(input.units.map((u) => [u.unitId, u]));
  const mallIds = [...new Set(input.units.map((u) => u.mallId))];
  const allMonths = eachMonth(addMonths(lastMonth, -35), lastMonth);
  const salesFor = (u: UnitInfo) => new Map([...(input.sales.get(u.unitId) ?? [])]
    .filter(([, d]) => (d.leaseId == null || d.leaseId === u.leaseId) && d.month <= lastMonth));
  const zFor = (u: UnitInfo) => (input.z.get(u.unitId) ?? [])
    .filter((z) => (z.tenantId == null || z.tenantId === u.tenantId) && z.date >= u.leaseStart && z.date <= u.leaseEnd && z.date <= to);
  const activeLeases = input.units.map((u) => u.leaseId);

  // Ziyaretçi (sayaç arızası düzeltilmiş)
  const ff = new Map<number, Map<string, number>>();
  const footfall = (mallId: number, d: string) => {
    let m = ff.get(mallId);
    if (!m) ff.set(mallId, (m = new Map()));
    let v = m.get(d);
    if (v == null) {
      const days = input.mallDays.get(mallId);
      v = days ? imputeFootfall(d, (x) => days.get(x)) : 0;
      m.set(d, v);
    }
    return v;
  };
  const monthFootfall = (mallId: number, m: string) => {
    const e = monthEnd(m) < input.lastDataDate ? monthEnd(m) : input.lastDataDate;
    return m > input.lastDataDate ? undefined : eachDay(m, e).reduce((a, d) => a + footfall(mallId, d), 0);
  };
  const cpiFilled = new Map<string, Map<string, number>>();
  for (const [code, series] of input.cpi) cpiFilled.set(code, fillSeries(series, allMonths));
  const aydFilled = new Map<number, Map<string, number>>();
  for (const [mallId, series] of ayd) aydFilled.set(mallId, fillSeries(series, allMonths));

  /* Veritabanından ek veriler */
  const cancels = await db
    .select({ unitId: s.evidence.unitId, cancels: sql<number>`coalesce(sum(${s.evidence.cancelCount}),0)::int`, receipts: sql<number>`coalesce(sum(${s.evidence.receiptCount}),0)::int` })
    .from(s.evidence)
    .innerJoin(s.leases, and(inArray(s.leases.id, activeLeases), eq(s.evidence.unitId, s.leases.unitId), eq(s.evidence.tenantId, s.leases.tenantId),
      gte(s.evidence.businessDate, s.leases.startDate), lte(s.evidence.businessDate, s.leases.endDate)))
    .where(and(eq(s.evidence.kind, "z_raporu"), gte(s.evidence.businessDate, from12), lte(s.evidence.businessDate, to)))
    .groupBy(s.evidence.unitId);
  const cancelMap = new Map(cancels.map((c) => [c.unitId, c]));
  const registers = await db
    .select({ unitId: s.devices.unitId, n: sql<number>`count(*)::int` })
    .from(s.devices)
    .innerJoin(s.leases, and(inArray(s.leases.id, activeLeases), eq(s.devices.unitId, s.leases.unitId), eq(s.devices.tenantId, s.leases.tenantId)))
    .where(and(eq(s.devices.kind, "okc"), eq(s.devices.active, true)))
    .groupBy(s.devices.unitId);
  const registerMap = new Map(registers.map((r) => [r.unitId, r.n]));
  const sgk = await db
    .select({ unitId: s.auditDocuments.unitId, amount: s.auditDocuments.amount, period: s.auditDocuments.periodStart })
    .from(s.auditDocuments)
    .where(and(inArray(s.auditDocuments.leaseId, activeLeases), eq(s.auditDocuments.kind, "sgk_personel"), lte(s.auditDocuments.periodStart, to)))
    .orderBy(s.auditDocuments.periodStart);
  const sgkMap = new Map<number, number>();
  for (const r of sgk) sgkMap.set(r.unitId, r.amount);

  /* 1. Korelasyon */
  const corr: CorrelationMeasure[] = [];
  for (const u of input.units) {
    const closures = input.closures.get(u.unitId) ?? [];
    const closed = (d: string) => closures.some((c) => c.start <= d && d <= c.end);
    const zDaily = new Map<string, number>();
    for (const z of zFor(u)) if (z.date >= from12) zDaily.set(z.date, (zDaily.get(z.date) ?? 0) + z.net);
    let m: CorrelationMeasure | null = null;
    if (zDaily.size >= 60) m = dailyCorrelation({ unitId: u.unitId, categoryCode: u.categoryCode, z: zDaily, footfall: (d) => footfall(u.mallId, d), closed, from: from12, to });
    if (!m) {
      const cpi = cpiFilled.get(input.categoryCpiCode.get(u.categoryCode) ?? "tufe_genel");
      const sales = salesFor(u);
      m = monthlyCorrelation({
        unitId: u.unitId,
        categoryCode: u.categoryCode,
        months: eachMonth(addMonths(lastMonth, -23), lastMonth).map((mo) => ({ month: mo, declared: sales?.get(mo)?.net ?? 0, footfall: monthFootfall(u.mallId, mo) ?? 0, cpi: cpi?.get(mo) ?? 0 })),
      });
    }
    if (m) corr.push(m);
  }
  const results: TestResult[] = correlationResults(corr, base);
  const smoothness = new Map(corr.filter((c) => c.source === "z_gunluk").map((c) => [c.unitId, c.residualSd]));

  /* 2. Sektör eğilimi */
  const trends: TrendMeasure[] = [];
  for (const u of input.units) {
    const sales = salesFor(u);
    const cpi = cpiFilled.get(input.categoryCpiCode.get(u.categoryCode) ?? "tufe_genel");
    const t = trendMeasure({
      unitId: u.unitId,
      categoryCode: u.categoryCode,
      lastMonth,
      declared: (m) => sales?.get(m)?.net,
      ayd: (m) => aydFilled.get(u.mallId)?.get(m),
      footfall: (m) => monthFootfall(u.mallId, m),
      cpi: (m) => cpi?.get(m),
    });
    if (t) trends.push(t);
  }
  results.push(...trendResults(trends));

  /* 3. İade, iptal, indirim */
  const refunds: RefundMeasure[] = input.units.map((u) => {
    const sales = salesFor(u);
    const months = eachMonth(from12, lastMonth)
      .map((m) => sales?.get(m))
      .filter((x): x is NonNullable<typeof x> => !!x)
      .map((x) => ({ month: x.month, gross: x.gross, refunds: x.refunds, discounts: x.discounts }));
    const c = cancelMap.get(u.unitId);
    return refundMeasure({ unitId: u.unitId, categoryCode: u.categoryCode, months, zCancels: c?.cancels ?? 0, zReceipts: c?.receipts ?? 0 });
  });
  results.push(...refundResults(refunds.filter((r) => r.refundRate != null || r.cancelRate != null), base));

  /* 4. Benford ve tutar örüntüsü */
  const patterns: PatternMeasure[] = input.units.map((u) => {
    const zAmounts = zFor(u).filter((z) => z.date >= from12 && z.net > 0).map((z) => z.net);
    const sales = salesFor(u);
    const declAmounts = [...(sales?.values() ?? [])].flatMap((d) => [d.net, d.gross, d.cash, d.card, d.refunds, d.discounts]).filter((v) => v > 0);
    return { unitId: u.unitId, categoryCode: u.categoryCode, amounts: [...zAmounts, ...declAmounts], smoothness: smoothness.get(u.unitId) ?? null };
  });
  results.push(...patternResults(patterns, base));

  /* 5. Operasyonel göstergeler */
  const ops: OperationalMeasure[] = input.units.map((u) => {
    const sales = salesFor(u);
    const ms = eachMonth(from12, lastMonth).filter((m) => (sales?.get(m)?.net ?? 0) > 0);
    const act = input.activity.get(u.unitId);
    let kwh = 0;
    for (const m of ms) for (const d of eachDay(m, monthEnd(m) < to ? monthEnd(m) : to)) kwh += act?.get(d)?.kwh ?? 0;
    return {
      unitId: u.unitId,
      categoryCode: u.categoryCode,
      turnover: ms.reduce((a, m) => a + (sales?.get(m)?.net ?? 0), 0),
      months: ms.length,
      kwh: kwh > 0 ? kwh : null,
      registers: registerMap.get(u.unitId) ?? null,
      employees: sgkMap.get(u.unitId) ?? null,
    };
  });
  results.push(...operationalResults(ops.filter((o) => o.months >= 3), base));

  /* 6. Kira eşiği altında yığılma (son 24 ay) */
  for (const u of input.units) {
    const sales = salesFor(u);
    const months = eachMonth(addMonths(lastMonth, -23), lastMonth)
      .filter((m) => sales?.has(m))
      .map((m) => {
        const d = sales!.get(m)!;
        const t = u.termsFor(m);
        return { month: m, turnover: contractTurnover({ net: d.net, refunds: d.refunds, discounts: d.discounts }, u.definition), minRent: t.minRent, tiers: t.tiers };
      });
    if (months.length) results.push(thresholdResult(u.unitId, months));
  }

  /* 7. Kiracı risk geçmişi (kiracının tüm mağazaları ve ortaklık grubu) */
  const tenants = await db.select({ id: s.tenants.id, group: s.tenants.ownerGroup }).from(s.tenants).where(isNotNull(s.tenants.id));
  const groupOf = new Map(tenants.map((t) => [t.id, t.group]));
  const caseRows = await db
    .select({ tenantId: s.cases.tenantId, decision: s.cases.decision, rent: s.cases.additionalRent, openedAt: s.cases.openedAt })
    .from(s.cases)
    .where(inArray(s.cases.mallId, mallIds));
  const since = addMonths(lastMonth, -23);
  const byTenant = new Map<number, { certain: Set<string>; strong: Set<string>; verified: number; rejected: number; rent: number; late: number; units: Set<number>; malls: Set<number> }>();
  const t0 = (id: number) => {
    let v = byTenant.get(id);
    if (!v) byTenant.set(id, (v = { certain: new Set(), strong: new Set(), verified: 0, rejected: 0, rent: 0, late: 0, units: new Set(), malls: new Set() }));
    return v;
  };
  for (const u of input.units) {
    const t = t0(u.tenantId);
    t.units.add(u.unitId);
    t.malls.add(u.mallId);
    for (const [m, v] of salesFor(u)) if (m >= since && v.isLate) t.late++;
  }
  for (const f of out.findings) {
    if (f.suppressed || f.month < since) continue;
    const leases = input.leasesByUnit?.get(f.unitId) ?? (unitMap.has(f.unitId) ? [unitMap.get(f.unitId)!] : []);
    const lease = leaseForMonth(leases, f.month, input.sales.get(f.unitId)?.get(f.month)?.leaseId, to);
    if (!lease) continue;
    const t = t0(lease.tenantId);
    if (f.certainty === "kesin") t.certain.add(`${f.unitId}|${f.month}`);
    else if (f.certainty === "guclu") t.strong.add(`${f.unitId}|${f.month}`);
  }
  for (const c of caseRows) {
    const t = t0(c.tenantId);
    if (c.decision === "dogrulandi" || c.decision === "kismen_dogrulandi") {
      t.verified++;
      t.rent += c.rent ?? 0;
    } else if (c.decision === "dogrulanmadi") t.rejected++;
  }
  for (const u of input.units) {
    const t = byTenant.get(u.tenantId)!;
    const group = groupOf.get(u.tenantId) ?? null;
    const peers = group ? tenants.filter((x) => x.group === group && x.id !== u.tenantId).map((x) => x.id) : [];
    const facts: HistoryFacts = {
      unitId: u.unitId,
      certainMonths: t.certain.size,
      strongMonths: t.strong.size,
      verifiedCases: t.verified,
      rejectedCases: t.rejected,
      additionalRent: t.rent,
      lateDeclarations: t.late,
      otherMalls: [...t.units].filter((x) => x !== u.unitId && input.units.find((y) => y.unitId === x)?.mallId !== u.mallId).length,
      groupName: group,
      groupTenants: peers.length,
      groupVerifiedCases: peers.reduce((a, id) => a + (byTenant.get(id)?.verified ?? 0), 0),
      groupCertainMonths: peers.reduce((a, id) => a + (byTenant.get(id)?.certain.size ?? 0), 0),
    };
    results.push(historyResult(facts, { periodStart: since, periodEnd: to }));
  }

  /* 8. Regresyon güven aralığı (son 12 ay) */
  const byUnit = new Map<number, { month: string; declared: number; expected: number; lower: number; upper: number }[]>();
  for (const m of out.monthly) {
    if (m.month < from12 || m.regressionLower == null || m.regressionUpper == null || m.regression == null) continue;
    const selected = unitMap.get(m.unitId);
    if (!selected || m.month < selected.leaseStart.slice(0, 8) + "01" ||
        (input.sales.get(m.unitId)?.get(m.month)?.leaseId ?? selected.leaseId) !== selected.leaseId) continue;
    byUnit.set(m.unitId, [...(byUnit.get(m.unitId) ?? []), { month: m.month, declared: m.declared, expected: m.regression, lower: m.regressionLower, upper: m.regressionUpper }]);
  }
  for (const u of input.units) {
    const rows = (byUnit.get(u.unitId) ?? []).sort((a, b) => a.month.localeCompare(b.month));
    if (rows.length) results.push(regressionResult(u.unitId, rows));
  }

  return results.filter((r) => unitIds.includes(r.unitId)).map((r) => ({ ...r, periodStart: r.periodStart || base.periodStart, periodEnd: r.periodEnd || base.periodEnd }));
}
