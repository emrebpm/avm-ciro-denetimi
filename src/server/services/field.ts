/**
 * Saha testleri servisi: gizli müşteri ve görüşme değerlendirmesi için mağaza bağlamı ve
 * tam gün satış gözleminin geçmiş aylara taşınması. Hem ekranlar (kapsamlı işlem) hem demo verisi
 * kullanır; bu yüzden "server-only" içermez.
 */
import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import * as s from "@/db/schema";
import { addDays, addMonths, eachMonth, monthStart, todayIstanbul } from "@/lib/dates";
import { imputeFootfall } from "@/domain/forecast/models";
import { dailyCorrelation } from "@/domain/stat-tests/tests";
import { projectObservation, type ObservationResult } from "@/domain/field/observation";
import type { AnyDb } from "./analysis";

/** Mağazanın güncel sözleşmesi, kiracı unvanı ve kayıtlı cihaz sayıları. */
export async function loadFieldContext(db: AnyDb, unitId: number, scope: { from?: string; to?: string; leaseId?: number; overlaps?: boolean } = {}) {
  const from = scope.from ?? todayIstanbul();
  const to = scope.to ?? from;
  const candidates = await db
    .select({
      unitId: s.units.id,
      unitCode: s.units.code,
      mallId: s.units.mallId,
      leaseId: s.leases.id,
      tenantId: s.leases.tenantId,
      leaseStart: s.leases.startDate,
      leaseEnd: s.leases.endDate,
      definition: s.leases.turnoverDefinition,
      isFranchise: s.leases.isFranchise,
      brand: s.brands.name,
      categoryCode: s.categories.code,
      legalName: s.tenants.legalName,
      taxNo: s.tenants.taxNo,
    })
    .from(s.leases)
    .innerJoin(s.units, eq(s.units.id, s.leases.unitId))
    .innerJoin(s.brands, eq(s.brands.id, s.leases.brandId))
    .innerJoin(s.categories, eq(s.categories.id, s.brands.categoryId))
    .innerJoin(s.tenants, eq(s.tenants.id, s.leases.tenantId))
    .where(and(eq(s.leases.unitId, unitId),
      lte(s.leases.startDate, scope.overlaps ? to : from), gte(s.leases.endDate, scope.overlaps ? from : to),
      scope.leaseId != null ? eq(s.leases.id, scope.leaseId) : undefined))
    .orderBy(desc(s.leases.startDate))
    .limit(2);
  const row = candidates.length === 1 ? candidates[0] : null;
  if (!row) return null;
  const devices = await db
    .select({ kind: s.devices.kind, n: sql<number>`count(*)::int` })
    .from(s.devices)
    .where(and(eq(s.devices.unitId, unitId), eq(s.devices.tenantId, row.tenantId), eq(s.devices.active, true)))
    .groupBy(s.devices.kind);
  return {
    ...row,
    registeredRegisters: devices.find((d) => d.kind === "okc")?.n ?? 0,
    registeredPos: devices.find((d) => d.kind === "banka_pos")?.n ?? 0,
  };
}

export type ObservationParams = { unitId: number; date: string; observedNet: number; fullDay: boolean; coverage: number; lastDataDate: string; monthsBack?: number };

/**
 * Tam gün gözlemini son 12 ayın beyanlarına taşır. Esneklik ve günlük dalgalanma mağazanın günlük Z
 * verisinden ölçülür; Z verisi yoksa esneklik 1, günlük sapma 0,20 alınır (ihtiyatlı).
 */
export async function buildObservationResult(db: AnyDb, p: ObservationParams): Promise<ObservationResult | null> {
  const ctx = await loadFieldContext(db, p.unitId, { from: p.date });
  if (!ctx) return null;
  const lastMonth = monthStart(addMonths(p.lastDataDate.slice(0, 7) + "-01", p.lastDataDate.slice(8, 10) === "01" ? -1 : 0));
  const firstMonth = addMonths(lastMonth, -((p.monthsBack ?? 12) - 1));
  const from = addMonths(firstMonth, -12);

  const md = await db
    .select({ date: s.mallDaily.date, footfall: s.mallDaily.footfall, counterStatus: s.mallDaily.counterStatus, isOpen: s.mallDaily.isOpen })
    .from(s.mallDaily)
    .where(and(eq(s.mallDaily.mallId, ctx.mallId), gte(s.mallDaily.date, from)));
  const mdMap = new Map(md.map((r) => [r.date, r]));
  const ffCache = new Map<string, number>();
  const footfall = (d: string) => {
    let v = ffCache.get(d);
    if (v == null) ffCache.set(d, (v = imputeFootfall(d, (x) => mdMap.get(x))));
    return v;
  };
  const closures = await db.select().from(s.unitClosures).where(eq(s.unitClosures.unitId, p.unitId));
  const closed = (d: string) => closures.some((c) => c.startDate <= d && d <= c.endDate);
  const open = (d: string) => d >= ctx.leaseStart && d <= ctx.leaseEnd && !closed(d) && mdMap.get(d)?.isOpen !== false;

  const zRows = await db
    .select({ date: s.evidence.businessDate, net: sql<number>`sum(${s.evidence.netTotal})::float8` })
    .from(s.evidence)
    .where(and(eq(s.evidence.unitId, p.unitId), eq(s.evidence.tenantId, ctx.tenantId), eq(s.evidence.kind, "z_raporu"),
      gte(s.evidence.businessDate, addDays(p.lastDataDate, -365)), gte(s.evidence.businessDate, ctx.leaseStart),
      lte(s.evidence.businessDate, ctx.leaseEnd), lte(s.evidence.businessDate, p.lastDataDate)))
    .groupBy(s.evidence.businessDate);
  const z = new Map(zRows.filter((r) => r.date).map((r) => [r.date!, r.net ?? 0]));
  const corr = z.size >= 60 ? dailyCorrelation({ unitId: p.unitId, categoryCode: ctx.categoryCode, z, footfall, closed, from: addDays(p.lastDataDate, -365), to: p.lastDataDate }) : null;
  const elasticity = corr ? Math.min(1.5, Math.max(0.3, corr.elasticity)) : 1;
  const dailySigma = corr?.residualSd ?? 0.2;

  const [cat] = await db.select({ cpiCode: s.categories.cpiCode }).from(s.categories).where(eq(s.categories.code, ctx.categoryCode));
  const cpiRows = await db.select().from(s.externalSeries).where(eq(s.externalSeries.code, cat?.cpiCode ?? "tufe_genel"));
  const cpiMap = new Map(cpiRows.map((r) => [r.period, r.value]));
  // Henüz yayımlanmamış aylar son aylık artışla uzatılır (gözlem ayının TÜFE'si çoğu zaman yoktur).
  const periods = [...cpiMap.keys()].sort();
  const last = periods[periods.length - 1];
  const growth = periods.length >= 2 ? cpiMap.get(last)! / cpiMap.get(periods[periods.length - 2])! : 1;
  const cpi = (m: string) => cpiMap.get(m) ?? (last && m > last ? cpiMap.get(last)! * growth ** eachMonth(last, m).slice(1).length : undefined);

  const decl = await db
    .select()
    .from(s.declarations)
    .where(and(eq(s.declarations.leaseId, ctx.leaseId), eq(s.declarations.isCurrent, true), eq(s.declarations.periodType, "aylik"), gte(s.declarations.periodStart, firstMonth), lte(s.declarations.periodStart, lastMonth)))
    .orderBy(asc(s.declarations.periodStart));
  const terms = await db.select().from(s.leaseTerms).where(eq(s.leaseTerms.leaseId, ctx.leaseId)).orderBy(asc(s.leaseTerms.validFrom));
  const termFor = (m: string) => [...terms].reverse().find((t) => t.validFrom <= m && (!t.validTo || t.validTo >= m)) ?? terms[0];
  const months = eachMonth(firstMonth, lastMonth)
    .map((m) => ({ m, d: decl.find((x) => x.periodStart === m) }))
    .filter((x) => x.d && x.d.net > 0)
    .map(({ m, d }) => ({ month: m, declaredNet: d!.net, refunds: d!.refunds, discounts: d!.discounts, minRent: termFor(m)?.minRentMonthly ?? 0, tiers: termFor(m)?.tiers ?? [{ from: 0, rate: 0 }] }));

  const season = await loadSeason(db, ctx.mallId, ctx.categoryCode);
  return projectObservation({
    season: season ? (m) => season.get(Number(m.slice(5, 7))) : undefined,
    observation: { date: p.date, observedNet: p.observedNet, fullDay: p.fullDay, coverage: p.coverage },
    months,
    footfall,
    open,
    cpi,
    elasticity,
    dailySigma,
    definition: ctx.definition,
    zOfDay: z.get(p.date) ?? null,
    lastDataDate: p.lastDataDate,
  });
}

/** Son analizdeki regresyon modelinin kategori ay etkileri (ay → log etki). Analiz yoksa null. */
export async function loadSeason(db: AnyDb, mallId: number, categoryCode: string) {
  const [run] = await db
    .select({ stats: s.analysisRuns.stats })
    .from(s.analysisRuns)
    .innerJoin(s.malls, eq(s.malls.orgId, s.analysisRuns.orgId))
    .where(and(eq(s.malls.id, mallId), eq(s.analysisRuns.status, "tamamlandi")))
    .orderBy(desc(s.analysisRuns.id))
    .limit(1);
  const list = (run?.stats as { regresyon?: { mevsimEtkileri?: { kategori: string; ay: number; etki: number }[] } } | undefined)?.regresyon?.mevsimEtkileri;
  const mine = list?.filter((x) => x.kategori === categoryCode) ?? [];
  return mine.length >= 6 ? new Map(mine.map((x) => [x.ay, x.etki])) : null;
}

/** Gözlemi kaydeder (sonuç gözlem anındaki veriyle saklanır; ekran yeniden hesaplamaz). */
export async function saveObservation(
  db: AnyDb,
  p: ObservationParams & { startTime: string; endTime: string; observedGross: number; vatRate: number; receiptCount: number | null; customerCount: number | null; note: string | null; caseId?: number | null; createdBy: number | null },
) {
  const ctx = await loadFieldContext(db, p.unitId, { from: p.date });
  if (!ctx) throw new Error("Mağazanın sözleşmesi bulunamadı");
  const result = await buildObservationResult(db, p);
  const [row] = await db
    .insert(s.salesObservations)
    .values({
      mallId: ctx.mallId,
      tenantId: ctx.tenantId,
      unitId: p.unitId,
      leaseId: ctx.leaseId,
      caseId: p.caseId ?? null,
      observationDate: p.date,
      startTime: p.startTime,
      endTime: p.endTime,
      fullDay: p.fullDay,
      coverage: p.coverage,
      observedGross: p.observedGross,
      vatRate: p.vatRate,
      observedNet: p.observedNet,
      receiptCount: p.receiptCount,
      customerCount: p.customerCount,
      note: p.note,
      result: (result ?? {}) as Record<string, unknown>,
      createdBy: p.createdBy,
    })
    .returning({ id: s.salesObservations.id });
  return { id: row.id, result, ctx };
}
