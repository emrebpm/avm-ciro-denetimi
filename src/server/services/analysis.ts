/**
 * Analiz servisi: veriyi veritabanından okur, saf analiz fonksiyonunu çalıştırır ve sonuçları
 * sürümlü olarak geri yazar. Hem web uygulaması (kapsamlı işlem içinde) hem seed/gece işi
 * (tablo sahibi bağlantısı) tarafından kullanılır; bu yüzden "server-only" içermez.
 */
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as s from "@/db/schema";
import { addMonths, eachDay, monthEnd, monthStart } from "@/lib/dates";
import { periodDueDate } from "@/domain/periods";
import { runAnalysis } from "@/domain/analytics/run";
import { MODEL_VERSION } from "@/domain/forecast/models";
import { buildPanel, modelSummary, rollingPanelForecasts } from "@/domain/forecast/regression";
import { computeStatTests } from "./stat-tests";
import { reconciliationFindings } from "./reconciliation";
import { omnichannelFindings } from "./omnichannel";
import { toIstanbulDateString } from "@/lib/format";
import { leaseForMonth } from "@/domain/leases";
import { overlapDays } from "@/domain/declaration-split";
import type {
  ActivityRow,
  AnalysisInput,
  ExternalFinding,
  CalendarFlags,
  Closure,
  DeclRow,
  MallDayRow,
  PeriodDecl,
  PosRow,
  RuleConfig,
  UnitInfo,
  ZRow,
} from "@/domain/analytics/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyDb = PgDatabase<PgQueryResultHKT, typeof s, any>;

const CHUNK = 1000;

async function insertChunked<T extends Record<string, unknown>>(db: AnyDb, table: Parameters<AnyDb["insert"]>[0], rows: T[]) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await db.insert(table).values(rows.slice(i, i + CHUNK) as any);
  }
}

export async function loadAnalysisInput(
  db: AnyDb,
  orgId: number,
  opts: { fromMonth: string; toMonth: string; lastDataDate: string },
): Promise<AnalysisInput> {
  const malls = await db.select({ id: s.malls.id }).from(s.malls).where(eq(s.malls.orgId, orgId));
  const mallIds = malls.map((m) => m.id);
  if (!mallIds.length) throw new Error("Organizasyonda AVM yok");

  const unitRows = await db
    .select({
      unitId: s.units.id,
      unitCode: s.units.code,
      mallId: s.units.mallId,
      netM2: s.units.netM2,
      leaseId: s.leases.id,
      tenantId: s.leases.tenantId,
      leaseStart: s.leases.startDate,
      leaseEnd: s.leases.endDate,
      definition: s.leases.turnoverDefinition,
      dueDay: s.leases.declarationDueDay,
      brandName: s.brands.name,
      categoryCode: s.categories.code,
      cpiCode: s.categories.cpiCode,
    })
    .from(s.leases)
    .innerJoin(s.units, eq(s.units.id, s.leases.unitId))
    .innerJoin(s.brands, eq(s.brands.id, s.leases.brandId))
    .innerJoin(s.categories, eq(s.categories.id, s.brands.categoryId))
    .where(inArray(s.leases.mallId, mallIds))
    .orderBy(s.leases.startDate);

  const terms = await db.select().from(s.leaseTerms).where(inArray(s.leaseTerms.mallId, mallIds));
  const termsByLease = new Map<number, (typeof terms)[number][]>();
  for (const t of terms) termsByLease.set(t.leaseId, [...(termsByLease.get(t.leaseId) ?? []), t]);

  const unitMap = new Map<number, UnitInfo>();
  const leasesByUnit = new Map<number, UnitInfo[]>();
  const categoryCpiCode = new Map<string, string>();
  for (const r of unitRows) {
    const leaseTerms = (termsByLease.get(r.leaseId) ?? []).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    if (r.cpiCode) categoryCpiCode.set(r.categoryCode, r.cpiCode);
    const u: UnitInfo = {
      unitId: r.unitId,
      leaseId: r.leaseId,
      mallId: r.mallId,
      tenantId: r.tenantId,
      unitCode: r.unitCode,
      brandName: r.brandName,
      categoryCode: r.categoryCode,
      netM2: r.netM2,
      leaseStart: r.leaseStart,
      leaseEnd: r.leaseEnd,
      definition: r.definition,
      dueDay: r.dueDay,
      termsFor: (month: string) => {
        const t = [...leaseTerms].reverse().find((x) => x.validFrom <= monthEnd(month) && (!x.validTo || x.validTo >= month));
        return t ? { minRent: t.minRentMonthly, tiers: t.tiers } : { minRent: 0, tiers: [{ from: 0, rate: 0 }] };
      },
    };
    leasesByUnit.set(r.unitId, [...(leasesByUnit.get(r.unitId) ?? []), u]);
    if (u.leaseStart <= opts.lastDataDate || !unitMap.has(r.unitId)) unitMap.set(r.unitId, u);
  }

  const d = s.declarations;
  const declRows = await db
    .select({
      unitId: d.unitId,
      leaseId: d.leaseId,
      tenantId: d.tenantId,
      type: d.periodType,
      start: d.periodStart,
      end: d.periodEnd,
      gross: d.gross,
      refunds: d.refunds,
      discounts: d.discounts,
      net: d.net,
      vat: d.vat,
      cash: d.cash,
      card: d.card,
      other: d.other,
      receipts: d.receiptCount,
      isLate: d.isLate,
      version: d.version,
    })
    .from(d)
    .where(and(inArray(d.mallId, mallIds), eq(d.isCurrent, true)));
  const sales = new Map<number, Map<string, DeclRow>>();
  const periods = new Map<number, PeriodDecl[]>();
  const lateAndCorrections = new Map<number, Map<string, { late: number; corrections: number }>>();
  const bump = (unitId: number, month: string, key: "late" | "corrections") => {
    const m = lateAndCorrections.get(unitId) ?? new Map();
    const v = m.get(month) ?? { late: 0, corrections: 0 };
    v[key]++;
    m.set(month, v);
    lateAndCorrections.set(unitId, m);
  };
  // Ay ortası devirde birim-ayın birden çok beyanı olabilir (B10): analiz ayın sözleşmesini ve o sözleşmenin günlerini
  // kullandığından birim-ay için en çok günü kapsayan sözleşmenin beyanı alınır (eşitse sonra başlayan).
  const leaseSpan = new Map(unitRows.map((r) => [r.leaseId, { start: r.leaseStart, end: r.leaseEnd }]));
  const daysIn = (leaseId: number | undefined, month: string) => {
    const l = leaseId == null ? undefined : leaseSpan.get(leaseId);
    return l ? overlapDays(l.start, l.end, month, monthEnd(month)) : 0;
  };
  const lateSeen = new Set<string>();
  for (const { type, start, end, ...r } of declRows) {
    if (type === "aylik") {
      const m = sales.get(r.unitId) ?? new Map<string, DeclRow>();
      const prev = m.get(start);
      const better = !prev || daysIn(r.leaseId, start) > daysIn(prev.leaseId, start)
        || (daysIn(r.leaseId, start) === daysIn(prev.leaseId, start) && (leaseSpan.get(r.leaseId)?.start ?? "") > (prev.leaseId == null ? "" : (leaseSpan.get(prev.leaseId)?.start ?? "")));
      if (better) m.set(start, { month: start, ...r });
      sales.set(r.unitId, m);
    } else {
      periods.set(r.unitId, [...(periods.get(r.unitId) ?? []), { type, start, end, leaseId: r.leaseId, net: r.net, gross: r.gross, refunds: r.refunds, discounts: r.discounts, isLate: r.isLate }]);
    }
    // Geç beyan, beyanın son gününün düştüğü aya sayılır.
    // Sözleşmelere bölünmüş tek beyan bir kez sayılır.
    const lateKey = `${r.unitId}|${type}|${start}|${r.tenantId}`;
    if (r.isLate && !lateSeen.has(lateKey)) {
      lateSeen.add(lateKey);
      bump(r.unitId, monthStart(periodDueDate(type, start)), "late");
    }
  }
  const corrections = await db
    .select({ unitId: s.correctionRequests.unitId, date: s.correctionRequests.requestedAt })
    .from(s.correctionRequests)
    .where(inArray(s.correctionRequests.mallId, mallIds));
  for (const c of corrections) bump(c.unitId, monthStart(toIstanbulDateString(c.date)), "corrections");

  const evRows = await db
    .select({
      unitId: s.evidence.unitId,
      tenantId: s.evidence.tenantId,
      kind: s.evidence.kind,
      date: s.evidence.businessDate,
      deviceId: s.evidence.deviceId,
      zNo: s.evidence.zNo,
      cumulative: s.evidence.cumulativeTotal,
      net: s.evidence.netTotal,
      vat: s.evidence.vatTotal,
      card: s.evidence.cardTotal,
      cash: s.evidence.cashTotal,
      receipts: s.evidence.receiptCount,
      txn: s.evidence.txnCount,
    })
    .from(s.evidence)
    .where(and(inArray(s.evidence.mallId, mallIds), inArray(s.evidence.kind, ["z_raporu", "pos_gun_sonu"])))
    .orderBy(s.evidence.businessDate, s.evidence.zNo);
  const z = new Map<number, ZRow[]>();
  const pos = new Map<number, PosRow[]>();
  for (const e of evRows) {
    if (!e.date) continue;
    if (e.kind === "z_raporu") {
      const list = z.get(e.unitId) ?? [];
      list.push({
        tenantId: e.tenantId,
        date: e.date,
        deviceId: e.deviceId ?? 0,
        zNo: e.zNo ?? 0,
        cumulative: e.cumulative ?? 0,
        net: e.net ?? 0,
        vat: e.vat ?? 0,
        card: e.card ?? 0,
        cash: e.cash ?? 0,
        receipts: e.receipts ?? 0,
      });
      z.set(e.unitId, list);
    } else {
      const list = pos.get(e.unitId) ?? [];
      list.push({ date: e.date, tenantId: e.tenantId, deviceId: e.deviceId ?? 0, card: e.card ?? 0, txn: e.txn ?? 0 });
      pos.set(e.unitId, list);
    }
  }

  const mdRows = await db.select().from(s.mallDaily).where(inArray(s.mallDaily.mallId, mallIds));
  const mallDays = new Map<number, Map<string, MallDayRow>>();
  for (const r of mdRows) {
    const m = mallDays.get(r.mallId) ?? new Map();
    m.set(r.date, { date: r.date, footfall: r.footfall, isOpen: r.isOpen, counterStatus: r.counterStatus });
    mallDays.set(r.mallId, m);
  }

  const actRows = await db
    .select({ unitId: s.unitActivityDaily.unitId, date: s.unitActivityDaily.date, kwh: s.unitActivityDaily.electricityKwh })
    .from(s.unitActivityDaily)
    .where(inArray(s.unitActivityDaily.mallId, mallIds));
  const activity = new Map<number, Map<string, ActivityRow>>();
  for (const r of actRows) {
    const m = activity.get(r.unitId) ?? new Map();
    m.set(r.date, { date: r.date, kwh: r.kwh });
    activity.set(r.unitId, m);
  }

  const closureRows = await db.select().from(s.unitClosures).where(inArray(s.unitClosures.mallId, mallIds));
  const closures = new Map<number, Closure[]>();
  for (const c of closureRows) closures.set(c.unitId, [...(closures.get(c.unitId) ?? []), { start: c.startDate, end: c.endDate, reason: c.reason }]);

  const events = await db
    .select()
    .from(s.calendarEvents)
    .where(or(isNull(s.calendarEvents.mallId), inArray(s.calendarEvents.mallId, mallIds)));
  const calendar = new Map<number, Map<string, CalendarFlags>>();
  for (const mallId of mallIds) {
    const m = new Map<string, CalendarFlags>();
    for (const e of events) {
      if (e.mallId && e.mallId !== mallId) continue;
      for (const d of eachDay(e.startDate, e.endDate)) {
        const f = m.get(d) ?? { holiday: false, arefe: false, school: false, campaign: false, payday: false };
        if (e.kind === "resmi_tatil" || e.kind === "bayram") f.holiday = true;
        if (e.kind === "arefe") f.arefe = true;
        if (e.kind === "okul_tatili") f.school = true;
        if (e.kind === "kampanya" || e.kind === "avm_etkinligi") f.campaign = true;
        if (e.kind === "maas_gunu") f.payday = true;
        m.set(d, f);
      }
    }
    calendar.set(mallId, m);
  }

  const weather = await db
    .select({ mallId: s.weatherDaily.mallId, date: s.weatherDaily.date, p: s.weatherDaily.precipitationMm })
    .from(s.weatherDaily)
    .where(inArray(s.weatherDaily.mallId, mallIds));
  const rain = new Map<number, Map<string, number>>();
  for (const w of weather) {
    const m = rain.get(w.mallId) ?? new Map();
    m.set(w.date, w.p);
    rain.set(w.mallId, m);
  }

  const series = await db.select().from(s.externalSeries).where(sql`${s.externalSeries.code} like 'tufe_%'`);
  const cpi = new Map<string, Map<string, number>>();
  for (const r of series) {
    const m = cpi.get(r.code) ?? new Map();
    m.set(r.period, r.value);
    cpi.set(r.code, m);
  }

  const ruleRows = await db.select().from(s.rules);
  const rules: RuleConfig[] = ruleRows
    .filter((r) => r.phase === "MVP")
    .map((r) => ({ code: r.code, certainty: r.certainty, weight: r.weight, enabled: r.enabled, params: r.params }));

  const months: string[] = [];
  for (let m = opts.fromMonth; m <= opts.toMonth; m = addMonths(m, 1)) months.push(m);

  return {
    months,
    lastDataDate: opts.lastDataDate,
    units: [...unitMap.values()],
    leasesByUnit,
    sales,
    periods,
    z,
    pos,
    mallDays,
    activity,
    closures,
    calendar,
    rain,
    cpi,
    categoryCpiCode,
    lateAndCorrections,
    rules,
    auditCapacity: 10,
    randomShare: 0.2,
  };
}

/** Analizi çalıştırır ve sonuçları yeni bir sürüm (analysis_runs) olarak yazar. */
export async function runAndStoreAnalysis(
  db: AnyDb,
  orgId: number,
  opts: { fromMonth: string; toMonth: string; lastDataDate: string; triggeredBy?: number | null },
) {
  const input = await loadAnalysisInput(db, orgId, opts);
  const [run] = await db
    .insert(s.analysisRuns)
    .values({ orgId, modelVersion: MODEL_VERSION, status: "calisiyor", fromMonth: opts.fromMonth, toMonth: opts.toMonth, triggeredBy: opts.triggeredBy ?? null })
    .returning({ id: s.analysisRuns.id });

  // Çok değişkenli regresyon: ziyaretçi, AYD, TÜFE, takvim ve hava ile kayan başlangıçlı tahmin
  const extras = await loadRegressionExtras(db, orgId);
  const reg = rollingPanelForecasts(buildPanel(input, extras), input.months);
  input.regression = reg.forecasts;
  input.external = await loadExternalFindings(db, extras.mallIds, opts, input);

  const out = runAnalysis(input);
  out.stats.regresyon = modelSummary(reg);
  const unit = new Map(input.units.flatMap((u) => {
    const lease = leaseForMonth(input.leasesByUnit?.get(u.unitId) ?? [u], opts.toMonth, input.sales.get(u.unitId)?.get(opts.toMonth)?.leaseId, opts.lastDataDate);
    return lease ? [[u.unitId, lease] as const] : [];
  }));
  const ref = (unitId: number, month?: string) => {
    const u = month ? leaseForMonth(input.leasesByUnit?.get(unitId) ?? [], month, input.sales.get(unitId)?.get(month)?.leaseId, input.lastDataDate) : unit.get(unitId);
    if (!u) throw new Error(`Analiz için sözleşme belirlenemedi: ${unitId} / ${month ?? "—"}`);
    return { mallId: u.mallId, tenantId: u.tenantId, unitId, leaseId: u.leaseId };
  };
  const tests = await computeStatTests(db, { ...input, units: [...unit.values()] }, out, extras.ayd);
  const testSummary: Record<string, Record<string, number>> = {};
  for (const t of tests) {
    testSummary[t.code] ??= {};
    testSummary[t.code][t.status] = (testSummary[t.code][t.status] ?? 0) + 1;
  }
  out.stats.testler = testSummary;

  await insertChunked(db, s.forecastsMonthly, out.monthly.map((m) => ({ runId: run.id, ...ref(m.unitId, m.month), ...m })));
  await insertChunked(db, s.findings, out.findings.map((f) => ({ runId: run.id, ...ref(f.unitId, f.month), ...f })));
  await insertChunked(db, s.riskScores, out.risks.map((r) => ({ runId: run.id, ...ref(r.unitId, r.month), ...r })));
  await insertChunked(
    db,
    s.testResults,
    tests.map(({ code, ...t }) => ({ runId: run.id, ...ref(t.unitId), testCode: code, ...t })),
  );
  await db
    .update(s.analysisRuns)
    .set({ status: "tamamlandi", finishedAt: new Date(), stats: out.stats })
    .where(eq(s.analysisRuns.id, run.id));
  return { runId: run.id, stats: out.stats, findings: out.findings.length, risks: out.risks.length };
}

/** Regresyon için ek seriler: AVM'nin bölgesine göre AYD m² ciro endeksi ve günlük en yüksek sıcaklık. */
async function loadRegressionExtras(db: AnyDb, orgId: number) {
  const malls = await db.select({ id: s.malls.id, region: s.malls.region }).from(s.malls).where(eq(s.malls.orgId, orgId));
  const series = await db.select().from(s.externalSeries).where(sql`${s.externalSeries.code} like 'ayd_m2_ciro_%'`);
  const ayd = new Map<number, Map<string, number>>();
  for (const m of malls) {
    const code = series.some((x) => x.code === `ayd_m2_ciro_${m.region}`) ? `ayd_m2_ciro_${m.region}` : "ayd_m2_ciro_genel";
    ayd.set(m.id, new Map(series.filter((x) => x.code === code).map((x) => [x.period, x.value])));
  }
  const mallIds = malls.map((m) => m.id);
  const temp = new Map<number, Map<string, number>>();
  if (mallIds.length) {
    const rows = await db
      .select({ mallId: s.weatherDaily.mallId, date: s.weatherDaily.date, t: s.weatherDaily.tempMax })
      .from(s.weatherDaily)
      .where(inArray(s.weatherDaily.mallId, mallIds));
    for (const r of rows) {
      const m = temp.get(r.mallId) ?? new Map<string, number>();
      m.set(r.date, r.t);
      temp.set(r.mallId, m);
    }
  }
  return { ayd, temp, mallIds };
}

/**
 * Saha testleri ve belge mutabakatından risk skoruna giren bulgular:
 * R31 gizli müşteride kesin bulgu, R32 tam gün gözlemine göre düşük beyan, R33/R34 belge mutabakatı, R50 omnikanal.
 */
async function loadExternalFindings(db: AnyDb, mallIds: number[], opts: { fromMonth: string; toMonth: string; lastDataDate: string }, input: AnalysisInput) {
  const out = new Map<number, Map<string, ExternalFinding[]>>();
  if (!mallIds.length) return out;
  const add = (unitId: number, leaseId: number, month: string, f: ExternalFinding) => {
    const u = leaseForMonth(input.leasesByUnit?.get(unitId) ?? [], month, input.sales.get(unitId)?.get(month)?.leaseId, input.lastDataDate);
    if (u?.leaseId !== leaseId) return;
    const byMonth = out.get(unitId) ?? new Map<string, ExternalFinding[]>();
    byMonth.set(month, [...(byMonth.get(month) ?? []), f]);
    out.set(unitId, byMonth);
  };
  const visits = await db.select().from(s.fieldVisits).where(inArray(s.fieldVisits.mallId, mallIds));
  for (const v of visits) {
    const month = monthStart(v.visitDate);
    for (const f of v.findings.filter((x) => x.certainty === "kesin"))
      add(v.unitId, v.leaseId, month, { ruleCode: "R31", severity: f.severity, gapAmount: f.gap ?? null, message: `Gizli müşteri (${v.visitDate.split("-").reverse().join(".")}): ${f.title}. ${f.message}`, details: { kaynak: "gizli_musteri", ziyaret: v.id, kod: f.code } });
  }
  const obs = await db.select().from(s.salesObservations).where(inArray(s.salesObservations.mallId, mallIds));
  for (const o of obs) {
    const months = (o.result?.months ?? []) as { month: string; declared: number; lower: number; gap: number }[];
    for (const m of months.filter((x) => x.gap > 0))
      add(o.unitId, o.leaseId, m.month, {
        ruleCode: "R32",
        severity: Math.min(1, 0.5 + (m.gap / Math.max(1, m.declared)) * 2),
        gapAmount: m.gap,
        message: `Tam gün satış gözlemi (${o.observationDate.split("-").reverse().join(".")}): ihtiyatlı yeniden tahmin ${Math.round(m.lower).toLocaleString("tr-TR")}\u00a0₺, beyan ${Math.round(m.declared).toLocaleString("tr-TR")}\u00a0₺.`,
        details: { kaynak: "tam_gun_gozlem", gozlem: o.id },
      });
  }
  const rec = await reconciliationFindings(db, mallIds, { from: opts.fromMonth, to: opts.toMonth, lastDataDate: opts.lastDataDate });
  for (const [unitId, leases] of input.leasesByUnit ?? []) for (const lease of leases) {
    for (const [month, list] of rec.get(lease.leaseId) ?? []) for (const f of list) add(unitId, lease.leaseId, month, f);
  }
  // R50: omnikanal mutabakatında beyan dışında kalan, sözleşmeye göre ciroya dahil kanal satışı.
  for (const o of await omnichannelFindings(db, mallIds, opts.fromMonth, opts.toMonth)) add(o.unitId, Number(o.finding.details.sozlesme), o.month, o.finding);
  return out;
}
