/**
 * Analiz servisi: veriyi veritabanından okur, saf analiz fonksiyonunu çalıştırır ve sonuçları
 * sürümlü olarak geri yazar. Hem web uygulaması (kapsamlı işlem içinde) hem seed/gece işi
 * (tablo sahibi bağlantısı) tarafından kullanılır; bu yüzden "server-only" içermez.
 */
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as s from "@/db/schema";
import { addMonths, eachDay, monthStart } from "@/lib/dates";
import { runAnalysis } from "@/domain/analytics/run";
import { MODEL_VERSION } from "@/domain/forecast/models";
import type {
  ActivityRow,
  AnalysisInput,
  CalendarFlags,
  Closure,
  DayRow,
  MallDayRow,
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
  opts: { fromMonth: string; toMonth: string; lastDataDate: string; dailyForecastFrom: string },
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
  const categoryCpiCode = new Map<string, string>();
  for (const r of unitRows) {
    const leaseTerms = (termsByLease.get(r.leaseId) ?? []).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    if (r.cpiCode) categoryCpiCode.set(r.categoryCode, r.cpiCode);
    unitMap.set(r.unitId, {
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
      termsFor: (month: string) => {
        const t = [...leaseTerms].reverse().find((x) => x.validFrom <= month && (!x.validTo || x.validTo >= month)) ?? leaseTerms[0];
        return t ? { minRent: t.minRentMonthly, tiers: t.tiers } : { minRent: 0, tiers: [{ from: 0, rate: 0 }] };
      },
    });
  }

  const salesRows = await db
    .select({
      unitId: s.dailySales.unitId,
      date: s.dailySales.businessDate,
      gross: s.dailySales.gross,
      refunds: s.dailySales.refunds,
      discounts: s.dailySales.discounts,
      net: s.dailySales.net,
      vat: s.dailySales.vat,
      cash: s.dailySales.cash,
      card: s.dailySales.card,
      other: s.dailySales.other,
      receipts: s.dailySales.receiptCount,
      isLate: s.dailySales.isLate,
      version: s.dailySales.version,
    })
    .from(s.dailySales)
    .where(and(inArray(s.dailySales.mallId, mallIds), eq(s.dailySales.isCurrent, true)));
  const sales = new Map<number, Map<string, DayRow>>();
  const lateAndCorrections = new Map<number, Map<string, { late: number; corrections: number }>>();
  const bump = (unitId: number, month: string, key: "late" | "corrections") => {
    const m = lateAndCorrections.get(unitId) ?? new Map();
    const v = m.get(month) ?? { late: 0, corrections: 0 };
    v[key]++;
    m.set(month, v);
    lateAndCorrections.set(unitId, m);
  };
  for (const r of salesRows) {
    const m = sales.get(r.unitId) ?? new Map<string, DayRow>();
    m.set(r.date, { ...r });
    sales.set(r.unitId, m);
    if (r.isLate) bump(r.unitId, monthStart(r.date), "late");
  }
  const corrections = await db
    .select({ unitId: s.correctionRequests.unitId, date: s.correctionRequests.businessDate })
    .from(s.correctionRequests)
    .where(inArray(s.correctionRequests.mallId, mallIds));
  for (const c of corrections) bump(c.unitId, monthStart(c.date), "corrections");

  const evRows = await db
    .select({
      unitId: s.evidence.unitId,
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
      list.push({ date: e.date, deviceId: e.deviceId ?? 0, card: e.card ?? 0, txn: e.txn ?? 0 });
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
    dailyForecastFrom: opts.dailyForecastFrom,
    units: [...unitMap.values()],
    sales,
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
  opts: { fromMonth: string; toMonth: string; lastDataDate: string; dailyForecastFrom: string; triggeredBy?: number | null },
) {
  const input = await loadAnalysisInput(db, orgId, opts);
  const [run] = await db
    .insert(s.analysisRuns)
    .values({ orgId, modelVersion: MODEL_VERSION, status: "calisiyor", fromMonth: opts.fromMonth, toMonth: opts.toMonth, triggeredBy: opts.triggeredBy ?? null })
    .returning({ id: s.analysisRuns.id });

  const out = runAnalysis(input);
  const unit = new Map(input.units.map((u) => [u.unitId, u]));
  const ref = (unitId: number) => {
    const u = unit.get(unitId)!;
    return { mallId: u.mallId, tenantId: u.tenantId, unitId, leaseId: u.leaseId };
  };

  await insertChunked(db, s.forecastsMonthly, out.monthly.map((m) => ({ runId: run.id, ...ref(m.unitId), ...m })));
  await insertChunked(db, s.findings, out.findings.map((f) => ({ runId: run.id, ...ref(f.unitId), ...f })));
  await insertChunked(db, s.riskScores, out.risks.map((r) => ({ runId: run.id, ...ref(r.unitId), ...r })));
  const mallIds = [...new Set(input.units.map((u) => u.mallId))];
  await db.delete(s.forecastsDaily).where(inArray(s.forecastsDaily.mallId, mallIds));
  await insertChunked(
    db,
    s.forecastsDaily,
    out.daily.map((d) => {
      const r = ref(d.unitId);
      return { runId: run.id, mallId: r.mallId, tenantId: r.tenantId, unitId: d.unitId, date: d.date, expected: d.expected, lower: d.lower, upper: d.upper };
    }),
  );
  await db
    .update(s.analysisRuns)
    .set({ status: "tamamlandi", finishedAt: new Date(), stats: out.stats })
    .where(eq(s.analysisRuns.id, run.id));
  return { runId: run.id, stats: out.stats, findings: out.findings.length, risks: out.risks.length };
}
