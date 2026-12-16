"use server";

import { and, desc, eq, sql } from "drizzle-orm";
import { isoDate } from "@/domain/ingest/schemas";
import { toId } from "@/lib/utils";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { accruals, caseEvents, cases, documentRequests, evidence, leaseTerms, leases, riskScores, units, brands } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { latestRun } from "@/server/queries/common";
import { calculateRent, round2 } from "@/domain/rent";
import { addDays, addMonths, monthEnd, todayIstanbul } from "@/lib/dates";
import { parseAmount } from "@/lib/number";
import { formatMonth, formatTL } from "@/lib/format";

export type ActionState = { ok?: boolean; error?: string; message?: string };

/** Kullanıcıya gösterilecek iş kuralı hatası (beklenmeyen hatalar hata sınırına gider). */
class UserError extends Error {}

async function guard(fn: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

/** Risk satırından vaka açar (aynı mağaza-ay için açık vaka varsa ona yönlendirir). */
export async function openCase(formData: FormData) {
  const user = await requirePermission("vaka.yonet");
  const unitId = toId(formData.get("unitId")) ?? 0;
  const month = String(formData.get("month") ?? "");
  const origin = formData.get("origin") === "rastgele_orneklem" ? "rastgele_orneklem" : formData.get("origin") === "manuel" ? "manuel" : "risk_skoru";
  if (!unitId || !/^\d{4}-\d{2}-01$/.test(month)) throw new Error("Geçersiz istek");

  const id = await withScope(user.scope, async (tx) => {
    const [existing] = await tx
      .select({ id: cases.id })
      .from(cases)
      .where(and(eq(cases.unitId, unitId), sql`${month} between ${cases.month} and coalesce(${cases.monthTo}, ${cases.month})`))
      .orderBy(desc(cases.id))
      .limit(1);
    if (existing) return existing.id;
    const run = await latestRun(tx, user.orgId);
    const [risk] = run
      ? await tx.select().from(riskScores).where(and(eq(riskScores.runId, run.id), eq(riskScores.unitId, unitId), eq(riskScores.month, month))).limit(1)
      : [];
    const [info] = await tx
      .select({ leaseId: leases.id, mallId: leases.mallId, tenantId: leases.tenantId, brand: brands.name, code: units.code })
      .from(leases)
      .innerJoin(brands, eq(brands.id, leases.brandId))
      .innerJoin(units, eq(units.id, leases.unitId))
      .where(and(eq(leases.unitId, unitId), sql`${leases.startDate} <= ${monthEnd(month)} and ${leases.endDate} >= ${month}`))
      .limit(1);
    if (!info) throw new Error("Bu ay için sözleşme bulunamadı");
    const rules = risk?.explanation.map((e) => e.ruleCode).join(", ");
    const [c] = await tx
      .insert(cases)
      .values({
        mallId: info.mallId,
        tenantId: info.tenantId,
        unitId,
        leaseId: info.leaseId,
        month,
        title: `${info.brand} ${info.code} · ${formatMonth(month)}${rules ? ` · ${rules}` : ""}`,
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
      body: origin === "rastgele_orneklem" ? "Vaka rastgele örneklemden açıldı." : origin === "manuel" ? "Vaka elle açıldı." : `Vaka risk puanından açıldı (risk puanı ${Math.round(risk?.probability ?? 0)}).`,
      data: { explanation: risk?.explanation ?? [] },
      createdBy: user.id,
    });
    await audit(tx, user, { action: "vaka.ac", entity: "cases", entityId: c.id, mallId: info.mallId, after: { unitId, month, origin } });
    return c.id;
  });
  revalidatePath("/denetim");
  redirect(`/vakalar/${id}`);
}

const noteSchema = z.object({ caseId: z.coerce.number().int().positive(), body: z.string().trim().min(3, "Not en az 3 karakter olmalı").max(2000) });

export async function addCaseNote(_p: ActionState, formData: FormData): Promise<ActionState> {
  return guard(() => addCaseNoteImpl(formData));
}

async function addCaseNoteImpl(formData: FormData): Promise<ActionState> {
  const user = await requirePermission("vaka.yonet");
  const parsed = noteSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { caseId, body } = parsed.data;
  await withScope(user.scope, async (tx) => {
    const [c] = await tx.select().from(cases).where(eq(cases.id, caseId)).limit(1);
    if (!c) throw new UserError("Vaka bulunamadı");
    await tx.insert(caseEvents).values({ caseId, mallId: c.mallId, tenantId: c.tenantId, kind: "not", body, createdBy: user.id });
  });
  revalidatePath(`/vakalar/${caseId}`);
  return { ok: true, message: "Not eklendi." };
}

const docSchema = z.object({
  caseId: z.coerce.number().int().positive(),
  message: z.string().trim().min(10, "Kiracıya gidecek mesaj en az 10 karakter olmalı").max(2000),
  dueDays: z.coerce.number().int().min(3).max(30),
  items: z.array(z.string()).min(1, "En az bir belge türü seçin"),
});

/** Kiracıdan belge ister: vaka durumu "belge istendi" olur, kiracı portalında talep görünür. */
export async function requestDocuments(_p: ActionState, formData: FormData): Promise<ActionState> {
  return guard(() => requestDocumentsImpl(formData));
}

async function requestDocumentsImpl(formData: FormData): Promise<ActionState> {
  const user = await requirePermission("vaka.yonet");
  const parsed = docSchema.safeParse({ ...Object.fromEntries(formData), items: formData.getAll("items") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { caseId, message, dueDays, items } = parsed.data;
  await withScope(user.scope, async (tx) => {
    const [c] = await tx.select().from(cases).where(eq(cases.id, caseId)).limit(1);
    if (!c) throw new UserError("Vaka bulunamadı");
    if (c.status === "kapandi") throw new UserError("Kapalı vakada işlem yapılamaz");
    const dueDate = addDays(todayIstanbul(), dueDays);
    const [dr] = await tx.insert(documentRequests).values({ caseId, mallId: c.mallId, tenantId: c.tenantId, unitId: c.unitId, items, message, dueDate }).returning({ id: documentRequests.id });
    await tx.update(cases).set({ status: "belge_istendi" }).where(eq(cases.id, caseId));
    await tx.insert(caseEvents).values({ caseId, mallId: c.mallId, tenantId: c.tenantId, kind: "belge_talebi", body: message, data: { items, dueDate, requestId: dr.id }, createdBy: user.id });
    await audit(tx, user, { action: "vaka.belge_iste", entity: "cases", entityId: caseId, mallId: c.mallId, after: { items, dueDate } });
  });
  revalidatePath(`/vakalar/${caseId}`);
  return { ok: true, message: "Belge talebi kiracıya iletildi." };
}

const fieldSchema = z.object({
  caseId: z.coerce.number().int().positive(),
  visitDate: isoDate,
  method: z.enum(["test_alisveris", "yazarkasa_kontrolu", "mali_hafiza", "gozlem"]),
  observed: z.string().trim().min(10, "Gözlemleri yazın").max(3000),
  zMatches: z.enum(["evet", "hayir", "bilinmiyor"]),
});

const METHOD_LABELS = { test_alisveris: "Test alışverişi", yazarkasa_kontrolu: "Yazarkasa kontrolü", mali_hafiza: "Mali hafıza raporu alındı", gozlem: "Gözlem / sayım" } as const;

export async function recordFieldAudit(_p: ActionState, formData: FormData): Promise<ActionState> {
  return guard(() => recordFieldAuditImpl(formData));
}

async function recordFieldAuditImpl(formData: FormData): Promise<ActionState> {
  const user = await requirePermission("vaka.yonet");
  const parsed = fieldSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { caseId, visitDate, method, observed, zMatches } = parsed.data;
  if (visitDate > todayIstanbul()) return { error: "Ziyaret tarihi bugünden sonra olamaz" };
  await withScope(user.scope, async (tx) => {
    const [c] = await tx.select().from(cases).where(eq(cases.id, caseId)).limit(1);
    if (!c) throw new UserError("Vaka bulunamadı");
    if (c.status === "kapandi") throw new UserError("Kapalı vakada işlem yapılamaz");
    await tx.update(cases).set({ status: "yerinde_denetim" }).where(eq(cases.id, caseId));
    await tx.insert(caseEvents).values({
      caseId, mallId: c.mallId, tenantId: c.tenantId, kind: "yerinde_denetim",
      body: `${METHOD_LABELS[method]} (${visitDate.split("-").reverse().join(".")}): ${observed}`,
      data: { visitDate, method, zMatches }, createdBy: user.id,
    });
    await tx.insert(evidence).values({ mallId: c.mallId, tenantId: c.tenantId, unitId: c.unitId, kind: "yerinde_denetim", businessDate: visitDate, source: "denetci", createdBy: user.id });
    await audit(tx, user, { action: "vaka.yerinde_denetim", entity: "cases", entityId: caseId, mallId: c.mallId, after: { visitDate, method, zMatches } });
  });
  revalidatePath(`/vakalar/${caseId}`);
  return { ok: true, message: "Yerinde denetim sonucu kaydedildi." };
}

const decisionSchema = z.object({
  caseId: z.coerce.number().int().positive(),
  decision: z.enum(["dogrulandi", "kismen_dogrulandi", "dogrulanmadi"], { error: "Karar seçin" }),
  additionalTurnover: z.preprocess((v) => (typeof v === "string" ? (v.trim() ? (parseAmount(v) ?? Number.NaN) : 0) : (v ?? 0)), z.number({ error: "Doğrulanan ek ciro sayı olmalı. Örnek: 1.250.000,50" }).min(0, "Tutar negatif olamaz").max(1e10)),
  basis: z.string().trim().max(300).optional(),
  note: z.string().trim().min(10, "Karar gerekçesi en az 10 karakter olmalı").max(3000),
});

/**
 * Vakayı karara bağlar. Doğrulanan ek ciro için sözleşmedeki kademeli orana göre
 * ek ciro kirası hesaplanır ve "denetim farkı" tahakkuku taslak olarak oluşturulur.
 */
export async function decideCase(_p: ActionState, formData: FormData): Promise<ActionState> {
  return guard(() => decideCaseImpl(formData));
}

async function decideCaseImpl(formData: FormData): Promise<ActionState> {
  const user = await requirePermission("vaka.yonet");
  const parsed = decisionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { caseId, decision, note } = parsed.data;
  const basis = parsed.data.basis?.trim() || null;
  const additionalTurnover = decision === "dogrulanmadi" ? 0 : round2(parsed.data.additionalTurnover);
  if (decision !== "dogrulanmadi" && additionalTurnover <= 0) return { error: "Doğrulanan ek ciro tutarını girin." };
  if (decision !== "dogrulanmadi" && (!basis || basis.length < 3)) return { error: "Doğrulanan tutarın dayanak belgesini yazın." };

  let msg = "";
  await withScope(user.scope, async (tx) => {
    const [c] = await tx.select().from(cases).where(eq(cases.id, caseId)).limit(1);
    if (!c) throw new UserError("Vaka bulunamadı");
    if (c.status === "kapandi") throw new UserError("Vaka zaten kapalı");
    // Fark doğrulanacaksa kanıt aşaması gerekli: kiracı yanıtı ya da yerinde denetim kaydı.
    if (decision !== "dogrulanmadi") {
      const [ev] = await tx.select({ id: caseEvents.id }).from(caseEvents).where(and(eq(caseEvents.caseId, caseId), sql`${caseEvents.kind} in ('kiraci_yaniti', 'yerinde_denetim')`)).limit(1);
      if (!ev) throw new UserError("Fark doğrulamak için önce kiracının belge yanıtı ya da yerinde denetim kaydı gerekli.");
    }
    let additionalRent = 0;
    const monthTo = c.monthTo ?? c.month;
    if (additionalTurnover > 0) {
      // Çok aylı vakada doğrulanan ek ciro aylara beyan edilen ciro oranında dağıtılır; kira farkı ay ay hesaplanır.
      const months: string[] = [];
      for (let m = c.month; m <= monthTo; m = addMonths(m, 1)) months.push(m);
      const declaredRows = await tx.execute(
        sql`select period_start::text as m, net::float8 as v from declarations where is_current and period_type = 'aylik' and unit_id = ${c.unitId} and period_start between ${c.month} and ${monthTo}`,
      );
      const declared = new Map((declaredRows as unknown as { m: string; v: number }[]).map((r) => [r.m, Number(r.v)]));
      const totalDeclared = months.reduce((a, m) => a + (declared.get(m) ?? 0), 0);
      for (const m of months) {
        const mEnd = monthEnd(m);
        const [term] = await tx
          .select()
          .from(leaseTerms)
          .where(and(eq(leaseTerms.leaseId, c.leaseId), sql`${leaseTerms.validFrom} <= ${mEnd}`, sql`(${leaseTerms.validTo} is null or ${leaseTerms.validTo} >= ${m})`))
          .orderBy(desc(leaseTerms.validFrom))
          .limit(1);
        if (!term) continue;
        const d = declared.get(m) ?? 0;
        const share = totalDeclared > 0 ? d / totalDeclared : 1 / months.length;
        const before = calculateRent(d, term.minRentMonthly, term.tiers);
        const after = calculateRent(d + additionalTurnover * share, term.minRentMonthly, term.tiers);
        additionalRent += after.payableRent - before.payableRent;
      }
      additionalRent = round2(additionalRent);
      if (additionalRent > 0)
        await tx.insert(accruals).values({
          mallId: c.mallId, tenantId: c.tenantId, leaseId: c.leaseId, unitId: c.unitId, kind: "denetim_farki",
          periodStart: c.month, periodEnd: monthEnd(monthTo), turnover: additionalTurnover, minRent: 0,
          turnoverRent: additionalRent, payableRent: additionalRent, additionalRent, status: "taslak", caseId,
        });
    }
    await tx.update(cases).set({ status: "kapandi", decision, decisionNote: note, additionalTurnover, additionalRent, closedAt: new Date() }).where(eq(cases.id, caseId));
    await tx.insert(caseEvents).values({
      caseId, mallId: c.mallId, tenantId: c.tenantId, kind: "karar", body: basis ? `${note}\nDayanak: ${basis}` : note,
      data: { decision, additionalTurnover, additionalRent, basis }, createdBy: user.id,
    });
    await audit(tx, user, { action: "vaka.karar", entity: "cases", entityId: caseId, mallId: c.mallId, before: { status: c.status }, after: { decision, additionalTurnover, additionalRent, dayanak: basis } });
    msg = additionalRent > 0 ? `Vaka kapandı. ${formatTL(additionalRent)} ek ciro kirası taslak tahakkuk olarak finans onayına gönderildi.` : "Vaka kapandı.";
  });
  revalidatePath(`/vakalar/${caseId}`);
  revalidatePath("/ciro-kirasi");
  return { ok: true, message: msg };
}
