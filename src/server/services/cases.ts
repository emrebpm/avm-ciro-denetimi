import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { caseEvents, cases, declarations, documentRequests, leases, riskScores, units, brands } from "@/db/schema";
import type { Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { latestRun } from "@/server/queries/common";
import { addDays, eachMonth, monthEnd, todayIstanbul } from "@/lib/dates";
import { leaseForMonth } from "@/domain/leases";
import { leaseDays } from "@/domain/declaration-split";
import { formatMonth } from "@/lib/format";
import { loadReconciliation } from "./reconciliation";
import type { AnyDb } from "./analysis";

/** Vaka dönemi sözleşme devrine denk geliyor ya da ayın sözleşmesi belirlenemiyor: toplu işlemler bu mağazayı atlar. */
export class CaseScopeError extends Error {}

/*
 * Vaka işlemlerinin işlem (transaction) içindeki ortak adımları. Tekil ekran işlemleri ve toplu
 * işlemler aynı adımı kullanır. Bu dosya "use server" değildir: buradaki işlevler istemciden çağrılamaz,
 * yetki kontrolü çağıran Server Action'dadır.
 */

type CaseOrigin = "risk_skoru" | "rastgele_orneklem" | "manuel";

/**
 * Mağaza-ay için vaka açar; o ayı kapsayan vaka varsa onu döndürür (created: false). Toplu işlemde de kullanılır.
 * opts.monthTo verilirse vaka ay aralığını kapsar (çok aylı vaka); aralıkla kesişen vaka varsa o döner.
 */
export async function openCaseTx(
  tx: Tx,
  user: AuthUser,
  unitId: number,
  month: string,
  origin: CaseOrigin,
  opts: { monthTo?: string | null; note?: string } = {},
): Promise<{ id: number; created: boolean }> {
  const monthTo = opts.monthTo && opts.monthTo > month ? opts.monthTo : null;
  const contracts = await tx
    .select({ leaseId: leases.id, leaseStart: leases.startDate, leaseEnd: leases.endDate, mallId: leases.mallId, tenantId: leases.tenantId, brand: brands.name, code: units.code })
    .from(leases)
    .innerJoin(brands, eq(brands.id, leases.brandId))
    .innerJoin(units, eq(units.id, leases.unitId))
    .where(and(eq(leases.unitId, unitId), sql`${leases.startDate} <= ${monthEnd(monthTo ?? month)} and ${leases.endDate} >= ${month}`));
  const submitted = await tx.select({ month: declarations.periodStart, leaseId: declarations.leaseId }).from(declarations)
    .where(and(eq(declarations.unitId, unitId), eq(declarations.isCurrent, true), eq(declarations.periodType, "aylik"),
      sql`${declarations.periodStart} between ${month} and ${monthTo ?? month}`));
  // Devir ayında iki beyan varsa (B10) analizle aynı sözleşme seçilir: ayın en çok gününü kapsayan (eşitse sonra başlayan).
  const span = new Map(contracts.map((c) => [c.leaseId, c]));
  const declaredLease = new Map<string, number>();
  for (const m of eachMonth(month, monthTo ?? month)) {
    const ranked = leaseDays(submitted.filter((d) => d.month === m).flatMap((d) => {
      const c = span.get(d.leaseId);
      return c ? [{ leaseId: c.leaseId, start: c.leaseStart, end: c.leaseEnd }] : [];
    }), m, monthEnd(m));
    if (ranked.length) declaredLease.set(m, ranked[0].leaseId);
  }
  const matches = eachMonth(month, monthTo ?? month).map((m) => leaseForMonth(contracts, m, declaredLease.get(m)));
  const info = matches[0];
  if (!info || matches.some((m) => m?.leaseId !== info.leaseId)) throw new CaseScopeError("Vaka dönemi için tek bir sözleşme belirlenemedi. Dönemi sözleşme bazında ayırın.");
  const [existing] = await tx.select({ id: cases.id }).from(cases)
    .where(and(eq(cases.leaseId, info.leaseId), sql`${cases.month} <= ${monthTo ?? month} and coalesce(${cases.monthTo}, ${cases.month}) >= ${month}`))
    .orderBy(desc(cases.id)).limit(1);
  if (existing) return { id: existing.id, created: false };
  const run = await latestRun(tx, user.orgId);
  const [risk] = run
    ? await tx.select().from(riskScores).where(and(eq(riskScores.runId, run.id), eq(riskScores.leaseId, info.leaseId), eq(riskScores.month, monthTo ?? month))).limit(1)
    : [];
  const rules = [...new Set(risk?.explanation.map((e) => e.ruleCode))].join(", ");
  const [c] = await tx
    .insert(cases)
    .values({
      mallId: info.mallId,
      tenantId: info.tenantId,
      unitId,
      leaseId: info.leaseId,
      month,
      monthTo,
      title: `${info.brand} ${info.code} · ${monthTo ? `${formatMonth(month)} – ${formatMonth(monthTo)}` : formatMonth(month)}${rules ? ` · ${rules}` : ""}`,
      origin,
      riskProbability: risk?.probability ?? null,
      estRentLoss: risk?.estRentLoss ?? null,
      assignedTo: user.id,
      openedBy: user.id,
    })
    .returning({ id: cases.id });
  await tx.insert(caseEvents).values({
    caseId: c.id,
    mallId: info.mallId,
    tenantId: info.tenantId,
    kind: "olusturuldu",
    body:
      opts.note ??
      (origin === "rastgele_orneklem" ? "Vaka rastgele örneklemden açıldı." : origin === "manuel" ? "Vaka elle açıldı." : `Vaka risk puanından açıldı (risk puanı ${Math.round(risk?.probability ?? 0)}).`),
    data: { explanation: risk?.explanation ?? [] },
    createdBy: user.id,
  });
  await audit(tx, user, { action: "vaka.ac", entity: "cases", entityId: c.id, mallId: info.mallId, after: { unitId, month, monthTo, origin } });
  return { id: c.id, created: true };
}


type CaseRow = typeof cases.$inferSelect;

/** Kiracıdan belge ister: talep kaydı, vaka durumu "belge istendi", zaman çizelgesi ve denetim izi. */
export async function requestDocumentsTx(tx: Tx, user: AuthUser, c: Pick<CaseRow, "id" | "mallId" | "tenantId" | "unitId">, req: { items: string[]; message: string; dueDays: number }) {
  const dueDate = addDays(todayIstanbul(), req.dueDays);
  const [dr] = await tx.insert(documentRequests).values({ caseId: c.id, mallId: c.mallId, tenantId: c.tenantId, unitId: c.unitId, items: req.items, message: req.message, dueDate }).returning({ id: documentRequests.id });
  await tx.update(cases).set({ status: "belge_istendi" }).where(eq(cases.id, c.id));
  await tx.insert(caseEvents).values({ caseId: c.id, mallId: c.mallId, tenantId: c.tenantId, kind: "belge_talebi", body: req.message, data: { items: req.items, dueDate, requestId: dr.id }, createdBy: user.id });
  await audit(tx, user, { action: "vaka.belge_iste", entity: "cases", entityId: c.id, mallId: c.mallId, after: { items: req.items, dueDate } });
  return dr.id;
}

/**
 * Vakanın belgeli farkı: belge mutabakatının ay ay yeniden hesapladığı fark (Z + ÖKC dışı + banka ya da bağımsız kaynak)
 * ile Z raporu toplamının beyanı aştığı tutarın büyüğü. Model tahmini (risk skoru) belgeli fark değildir ve buraya girmez.
 */
export async function documentedGap(tx: Tx, c: { unitId: number; leaseId: number; month: string; monthTo: string | null }) {
  const to = c.monthTo ?? c.month;
  const rec = await loadReconciliation(tx as unknown as AnyDb, c.unitId, { from: c.month, to, leaseId: c.leaseId, lastDataDate: addDays(todayIstanbul(), -1) });
  const months = rec?.result.months ?? [];
  const reconGap = Math.round(months.reduce((s, m) => s + m.gap, 0) * 100) / 100;
  const zDeclared = months.filter((m) => m.zNet != null && m.declared != null);
  const zGap = Math.round(zDeclared.reduce((s, m) => s + Math.max(0, (m.zNet ?? 0) - (m.declared ?? 0)), 0) * 100) / 100;
  const sources = [...new Set(months.filter((m) => m.gap > 0).map((m) => m.auditedSource).filter(Boolean))] as string[];
  const gap = Math.max(reconGap, zGap);
  return {
    gap,
    reconGap,
    zGap,
    basis: gap === 0 ? null : reconGap >= zGap ? `Ciro yeniden hesaplama: ${sources.join(", ") || "belgeler"}` : "Z raporu toplamı − beyan",
    declared: Math.round(months.reduce((s, m) => s + (m.declared ?? 0), 0) * 100) / 100,
    byMonth: months.map((m) => ({ month: m.month, gap: m.gap, zNet: m.zNet, declared: m.declared, source: m.auditedSource })),
  };
}
