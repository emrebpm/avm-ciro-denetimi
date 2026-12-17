"use server";

import { and, eq, sql } from "drizzle-orm";
import { isoDate } from "@/domain/ingest/schemas";
import { toId } from "@/lib/utils";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { accruals, caseEvents, cases, documentRequests, evidence, fieldEvidence } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { round2 } from "@/domain/rent";
import { todayIstanbul } from "@/lib/dates";
import { parseAmount } from "@/lib/number";
import { formatMonth, formatTL } from "@/lib/format";
import { documentedGap, openCaseTx, requestDocumentsTx } from "@/server/services/cases";
import { AccrualBasisError, auditDifferenceByMonth, reverseAccrual, writeAuditDifference } from "@/server/services/accruals";
import { rows } from "@/server/queries/common";

export type ActionState = { ok?: boolean; error?: string; message?: string };

/** Kullanıcıya gösterilecek iş kuralı hatası (beklenmeyen hatalar hata sınırına gider). */
class UserError extends Error {}

async function guard(fn: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError || e instanceof AccrualBasisError) return { error: e.message };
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

  const { id } = await withScope(user.scope, (tx) => openCaseTx(tx, user, unitId, month, origin));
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
    await requestDocumentsTx(tx, user, c, { items, message, dueDays });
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
 * Vakayı karara bağlar. Doğrulanan ek ciro sözleşme matrahı (iade/indirim tanımı) üzerinden aylara dağıtılır, her ayın
 * kira farkı kademeli orana göre hesaplanır ve "denetim farkı" tahakkuku ay başına tek kayıt olarak yazılır: aynı ay için
 * belge mutabakatından gelen taslak varsa vaka onu üstlenir, onaylı kayıt farkı karşılıyorsa yeni kayıt açılmaz.
 * Belgeli farkı aşan ya da beyanın yarısını geçen tutar ikinci bir teyit ister.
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
    const monthTo = c.monthTo ?? c.month;
    // Fark doğrulanacaksa kanıt aşaması gerekli: kiracı yanıtı, yerinde denetim kaydı ya da vakaya bağlı saha formu.
    if (decision !== "dogrulanmadi") {
      const [ev] = await tx.select({ id: caseEvents.id }).from(caseEvents).where(and(eq(caseEvents.caseId, caseId), sql`${caseEvents.kind} in ('kiraci_yaniti', 'yerinde_denetim')`)).limit(1);
      const [fe] = ev ? [ev] : await tx.select({ id: fieldEvidence.id }).from(fieldEvidence).where(eq(fieldEvidence.caseId, caseId)).limit(1);
      if (!ev && !fe) throw new UserError("Fark doğrulamak için önce kiracının belge yanıtı ya da yerinde denetim kaydı gerekli.");
    }
    let additionalRent = 0;
    let doc: Awaited<ReturnType<typeof documentedGap>> | null = null;
    const writes: Awaited<ReturnType<typeof writeAuditDifference>>[] = [];
    if (additionalTurnover > 0) {
      doc = await documentedGap(tx, { unitId: c.unitId, leaseId: c.leaseId, month: c.month, monthTo });
      const limit = doc.gap * 1.05 + 1000;
      const overDoc = additionalTurnover > limit;
      const overHalf = doc.declared > 0 && additionalTurnover > doc.declared * 0.5;
      if ((overDoc || overHalf) && formData.get("teyitAsim") !== "on") {
        throw new UserError(
          overDoc
            ? `Girilen ${formatTL(additionalTurnover)}, belgeli farkı (${formatTL(doc.gap)}${doc.basis ? `, ${doc.basis}` : ", belge yok"}) aşıyor. Tutarı kontrol edin; doğruysa "Belgeli farkı aşan tutarı onaylıyorum" kutusunu işaretleyip dayanağı yazın.`
            : `Girilen ${formatTL(additionalTurnover)}, dönemin beyanının (${formatTL(doc.declared)}) yarısını aşıyor. Tutarı kontrol edin; doğruysa teyit kutusunu işaretleyin.`,
        );
      }
      const lease = { leaseId: c.leaseId, mallId: c.mallId, tenantId: c.tenantId, unitId: c.unitId };
      for (const m of await auditDifferenceByMonth(tx, c.leaseId, c.month, monthTo, additionalTurnover)) {
        if (m.rent <= 0) continue;
        const w = await writeAuditDifference(tx, lease, m.month, m.rent, m.turnoverGap, { caseId, origin: "vaka", note: `Vaka #${caseId} kararı` });
        writes.push(w);
        additionalRent += m.rent;
      }
      additionalRent = round2(additionalRent);
    }
    // Vaka aylarındaki vakasız mutabakat taslakları karara uyar (F4): vaka üstlenmediyse iptal edilir, "doğrulanmadı"
    // kararından sonra mutabakat taslağı toplu onayla faturalanamaz. Mutabakat yeniden çalışsa da kapalı vakanın ayına yazmaz.
    const dropped = await rows<{ id: number }>(
      tx,
      sql`update accruals set status = 'iptal', cancelled_by = ${user.id}, cancelled_at = now(),
                 note = ${`Vaka #${caseId} kararı (${decision === "dogrulanmadi" ? "doğrulanmadı" : "vaka tutarı esas"}) mutabakat taslağının yerine geçti.`}
          where lease_id = ${c.leaseId} and kind = 'denetim_farki' and status = 'taslak' and case_id is null
            and period_start >= ${c.month} and period_start <= ${monthTo} returning id`,
    );
    const droppedCount = dropped.length;
    const sameHands = c.openedBy === user.id && additionalRent > 0;
    await tx.update(cases).set({ status: "kapandi", decision, decisionNote: note, additionalTurnover, additionalRent, closedAt: new Date() }).where(eq(cases.id, caseId));
    // Karar bekleyen belge taleplerini kapatır: kiracının talepler listesinde "Bekleniyor" olarak kalmaz.
    await tx.update(documentRequests).set({ status: "kapandi", closedAt: new Date() }).where(and(eq(documentRequests.caseId, caseId), sql`${documentRequests.status} in ('beklemede', 'kismen')`));
    const accrualNote = writes.length
      ? writes
          .map((w) => (w.action === "kapsandi" ? `${formatMonth(w.month)}: mevcut tahakkuk #${w.coveredBy.join(", #")} karşılıyor` : w.action === "ek_fark" ? `${formatMonth(w.month)}: #${w.coveredBy.join(", #")} üstüne ${formatTL(w.amount)} ek` : `${formatMonth(w.month)}: ${formatTL(w.amount)}${w.action === "guncellendi" ? " (mutabakat taslağı vakaya bağlandı)" : ""}`))
          .join("; ")
      : null;
    await tx.insert(caseEvents).values({
      caseId, mallId: c.mallId, tenantId: c.tenantId, kind: "karar", body: basis ? `${note}\nDayanak: ${basis}` : note,
      data: { decision, additionalTurnover, additionalRent, basis, belgeliFark: doc?.gap ?? null, belgeliDayanak: doc?.basis ?? null, tahakkuk: accrualNote, iptalEdilenMutabakatTaslagi: droppedCount, ayniKisi: sameHands, asimTeyidi: formData.get("teyitAsim") === "on" },
      createdBy: user.id,
    });
    await audit(tx, user, { action: "vaka.karar", entity: "cases", entityId: caseId, mallId: c.mallId, before: { status: c.status }, after: { decision, additionalTurnover, additionalRent, dayanak: basis, belgeliFark: doc?.gap ?? null, tahakkuk: accrualNote } });
    const covered = writes.filter((w) => w.action === "kapsandi").length;
    msg =
      additionalRent > 0
        ? `Vaka kapandı. ${formatTL(writes.reduce((s, w) => s + w.amount, 0))} ek ciro kirası taslak tahakkuk olarak finans onayına gönderildi${covered ? ` (${covered} ay mevcut tahakkukla karşılandı, ikinci kez yazılmadı)` : ""}.${sameHands ? " Vakayı açan ve karar veren aynı kişi: finans onayı ikinci kontroldür." : ""}`
        : `Vaka kapandı.${droppedCount ? ` Aynı aylardaki ${droppedCount} mutabakat taslağı iptal edildi.` : ""}`;
  });
  revalidatePath(`/vakalar/${caseId}`);
  revalidatePath("/ciro-kirasi");
  return { ok: true, message: msg };
}

const reopenSchema = z.object({ caseId: z.coerce.number().int().positive(), reason: z.string().trim().min(10, "Yeniden açma gerekçesi en az 10 karakter olmalı").max(1000) });

/**
 * Kapalı vakayı yeniden açar (hatalı karar). Vakanın taslak tahakkukları iptal edilir; onaylı ya da ERP'ye aktarılmış
 * olanlar için ters kayıt taslağı açılır. Karar alanları temizlenir, eski karar zaman çizelgesinde kalır.
 */
export async function reopenCase(_p: ActionState, formData: FormData): Promise<ActionState> {
  return guard(async () => {
    const user = await requirePermission("vaka.yonet");
    const parsed = reopenSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message };
    const { caseId, reason } = parsed.data;
    let msg = "";
    await withScope(user.scope, async (tx) => {
      const [c] = await tx.select().from(cases).where(eq(cases.id, caseId)).limit(1);
      if (!c) throw new UserError("Vaka bulunamadı");
      if (c.status !== "kapandi") throw new UserError("Vaka zaten açık");
      const linked = await tx.select({ id: accruals.id, status: accruals.status, kind: accruals.kind }).from(accruals).where(and(eq(accruals.caseId, caseId), sql`${accruals.status} <> 'iptal'`, sql`coalesce(${accruals.origin}, '') <> 'ters_kayit'`));
      let cancelled = 0;
      let reversed = 0;
      for (const a of linked) {
        if (a.status === "taslak") {
          await tx.update(accruals).set({ status: "iptal", cancelledBy: user.id, cancelledAt: new Date(), note: `Vaka #${caseId} yeniden açıldı: ${reason}` }).where(eq(accruals.id, a.id));
          cancelled++;
        } else {
          const r = await reverseAccrual(tx, a.id, `Vaka #${caseId} yeniden açıldı: ${reason}`);
          if ("id" in r) reversed++;
        }
      }
      await tx.update(cases).set({ status: "karar", decision: null, decisionNote: null, additionalTurnover: null, additionalRent: null, closedAt: null }).where(eq(cases.id, caseId));
      await tx.insert(caseEvents).values({ caseId, mallId: c.mallId, tenantId: c.tenantId, kind: "durum", body: `Vaka yeniden açıldı: ${reason}`, data: { iptal: cancelled, tersKayit: reversed, oncekiKarar: c.decision, oncekiEkKira: c.additionalRent }, createdBy: user.id });
      await audit(tx, user, { action: "vaka.yeniden_ac", entity: "cases", entityId: caseId, mallId: c.mallId, before: { decision: c.decision, additionalRent: c.additionalRent }, after: { iptal: cancelled, tersKayit: reversed }, reason });
      msg = `Vaka yeniden açıldı.${cancelled ? ` ${cancelled} taslak tahakkuk iptal edildi.` : ""}${reversed ? ` ${reversed} onaylı tahakkuk için ters kayıt finans onayına gönderildi.` : ""}`;
    });
    revalidatePath(`/vakalar/${caseId}`);
    revalidatePath("/ciro-kirasi");
    return { ok: true, message: msg };
  });
}
