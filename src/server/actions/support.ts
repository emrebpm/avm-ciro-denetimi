"use server";

import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { supportAttachments, supportMessages, supportTickets } from "@/db/schema";
import { withScope, type Tx } from "@/db/scoped";
import { assertPermission, AuthorizationError, clientInfo, type AuthUser } from "@/lib/auth/session";
import { isTenantRole } from "@/lib/auth/rbac";
import { audit } from "@/server/audit";
import { checkUpload, filesOf, MAX_FILE_BYTES } from "@/server/services/files";
import { notifySupport, type SupportNotice } from "@/server/services/support-notify";
import { getNewTicketContext, isParty, supportAccess } from "@/server/queries/support";
import { getSelectedMallIds } from "@/server/context";
import { one } from "@/server/queries/common";
import {
  BODY_MAX,
  BODY_MIN,
  CATEGORIES,
  CATEGORY_INFO,
  dueAt,
  MAX_ATTACHMENTS,
  OUTCOME_INFO,
  outcomesFor,
  PRIORITIES,
  PRIORITY_INFO,
  RATING_LABELS,
  STATUS_INFO,
  statusAfterMessage,
  SUBJECT_MAX,
  type SupportCategory,
  type SupportOutcome,
  type SupportPriority,
  type SupportStatus,
} from "@/domain/support";
import type { SupportMailKind } from "@/domain/support-mail";

export type ActionState = { ok?: boolean; error?: string; message?: string; vars?: Record<string, string | number> };

const ALLOWED_MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  xml: "application/xml",
  zip: "application/zip",
};

const fail = (e: unknown): ActionState => ({ error: e instanceof AuthorizationError ? e.message : e instanceof Error && e.message.startsWith("!") ? e.message.slice(1) : "İşlem tamamlanamadı, lütfen yeniden deneyin" });

/** Ekleri denetler: en çok 5 dosya, dosya başına 5 MB; tür listesi belge yüklemesiyle aynı. */
function checkFiles(files: File[]): string | null {
  if (files.length > MAX_ATTACHMENTS) return `En çok ${MAX_ATTACHMENTS} dosya eklenebilir`;
  for (const f of files) {
    const c = checkUpload(f);
    if (!c.ok) return c.error;
  }
  if (files.reduce((a, f) => a + f.size, 0) > MAX_ATTACHMENTS * MAX_FILE_BYTES) return "Ekler toplamı çok büyük";
  return null;
}

type Scope = { orgId: number; mallId: number | null; tenantId: number | null; unitId: number | null };

async function storeAttachments(tx: Tx, user: AuthUser, ticketId: number, messageId: number, scope: Scope, internal: boolean, files: File[]) {
  for (const file of files) {
    const buf = Buffer.from(await file.arrayBuffer());
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    await tx.insert(supportAttachments).values({
      ticketId,
      messageId,
      ...scope,
      internal,
      sha256: createHash("sha256").update(buf).digest("hex"),
      fileName: file.name.slice(0, 200),
      mime: ALLOWED_MIME[ext] ?? "application/octet-stream",
      sizeBytes: buf.length,
      content: buf,
      uploadedBy: user.id,
    });
  }
}

/** Mesaj ve olay satırları talebin görünürlük kapsamını taşır (RLS). */
async function addMessage(tx: Tx, scope: Scope, m: { ticketId: number; authorId: number | null; side: "taraf" | "destek" | "sistem"; kind: "mesaj" | "ic_not" | "olay"; body: string }) {
  const [row] = await tx
    .insert(supportMessages)
    .values({ ...scope, ...m })
    .returning({ id: supportMessages.id, createdAt: supportMessages.createdAt });
  return row;
}

async function markRead(tx: Tx, ticketId: number, userId: number) {
  await tx.execute(sql`insert into support_reads (ticket_id, user_id, read_at) values (${ticketId}, ${userId}, now()) on conflict (ticket_id, user_id) do update set read_at = excluded.read_at`);
}

const cleanText = (s: string) => s.replace(/\r\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();

/* ------------------------------------------------------------------ */
/* Yeni talep                                                           */
/* ------------------------------------------------------------------ */

const createSchema = z.object({
  category: z.enum(CATEGORIES as [SupportCategory, ...SupportCategory[]], { error: "Konu türünü seçin" }),
  priority: z.enum(PRIORITIES as [SupportPriority, ...SupportPriority[]]).default("normal"),
  subject: z.string().trim().min(5, "Konu en az 5 karakter olmalı").max(SUBJECT_MAX, `Konu en çok ${SUBJECT_MAX} karakter olabilir`),
  body: z.string().trim().min(BODY_MIN, "Mesajınızı yazın").max(BODY_MAX, `Mesaj en çok ${BODY_MAX} karakter olabilir`),
  unitId: z.coerce.number().int().positive().optional().or(z.literal("")),
  caseId: z.coerce.number().int().positive().optional().or(z.literal("")),
  requestId: z.coerce.number().int().positive().optional().or(z.literal("")),
  period: z
    .string()
    .regex(/^\d{4}-\d{2}-01$/)
    .optional()
    .or(z.literal("")),
  page: z.string().max(300).optional(),
  errorRef: z.string().max(120).optional(),
});

/**
 * Talep açar. Kiracı kullanıcısının talebi kiracısına bağlanır (kiracının diğer kullanıcıları da görür);
 * AVM kullanıcısının talebi yalnız AVM tarafında görünür; denetim ekibi bir mağaza seçerek kiracıyla yazışma başlatır.
 */
export async function createTicket(_p: ActionState, formData: FormData): Promise<ActionState> {
  let user: AuthUser;
  try {
    user = await assertPermission("destek.kullan");
  } catch (e) {
    return fail(e);
  }
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Form eksik" };
  const d = parsed.data;
  const files = filesOf(formData, "files");
  const fileErr = checkFiles(files);
  if (fileErr) return { error: fileErr };
  const access = supportAccess(user);
  const tenant = isTenantRole(user.role);
  const { ids: selected } = await getSelectedMallIds(user);
  const ctx = await getNewTicketContext(user, selected, { caseId: d.caseId ? Number(d.caseId) : null, requestId: d.requestId ? Number(d.requestId) : null });

  // Bağlam: belge talebi > vaka > seçilen mağaza.
  let unitId: number | null = d.unitId ? Number(d.unitId) : null;
  let caseId: number | null = null;
  let requestId: number | null = null;
  let mallId: number | null = null;
  let tenantId: number | null = tenant ? user.tenantId : null;
  let period: string | null = d.period || null;
  if (d.requestId) {
    if (!ctx.requestRef) return { error: "Belge talebi bulunamadı" };
    requestId = ctx.requestRef.id;
    caseId = ctx.requestRef.case_id;
    unitId = ctx.requestRef.unit_id;
    mallId = ctx.requestRef.mall_id;
    period ??= ctx.requestRef.month;
    if (tenant && ctx.requestRef.tenant_id !== user.tenantId) return { error: "Belge talebi bulunamadı" };
  } else if (d.caseId) {
    if (!ctx.caseRef) return { error: "Vaka bulunamadı" };
    caseId = ctx.caseRef.id;
    unitId = ctx.caseRef.unit_id;
    mallId = ctx.caseRef.mall_id;
    period ??= ctx.caseRef.month;
  }
  const unit = unitId ? ctx.units.find((u) => u.unit_id === unitId) : null;
  if (unitId && !unit && !caseId) return { error: "Mağaza bulunamadı" };
  if (unit) mallId ??= unit.mall_id;
  if (!unitId && tenant && user.role === "kiraci_magaza" && ctx.units.length === 1) {
    unitId = ctx.units[0].unit_id;
    mallId = ctx.units[0].mall_id;
  }
  if (!mallId && user.mallIds.length === 1) mallId = user.mallIds[0];
  // Denetim ekibi kendi ekibine talep açmaz: mağaza seçip kiracıyla yazışma başlatır.
  const origin: "kullanici" | "denetci" = access.manage ? "denetci" : "kullanici";
  if (origin === "denetci") {
    if (!unitId) return { error: "Yazışma başlatmak için kiracının mağazasını seçin" };
    const t = ctx.caseRef?.tenant_id ?? ctx.requestRef?.tenant_id ?? unit?.tenant_id ?? null;
    if (!t) return { error: "Mağazanın kiracısı bulunamadı" };
    tenantId = t;
  }

  const { userAgent } = await clientInfo().catch(() => ({ userAgent: null }));
  const now = new Date();
  const scope: Scope = { orgId: user.orgId, mallId, tenantId, unitId };
  const status: SupportStatus = origin === "denetci" ? "bilgi_bekleniyor" : "yeni";
  const subject = d.subject.replace(/\s+/g, " ");
  let created: { id: number; notice: SupportNotice };
  try {
    created = await withScope(user.scope, async (tx) => {
      const [t] = await tx
        .insert(supportTickets)
        .values({
          ...scope,
          caseId,
          requestId,
          periodMonth: period,
          category: d.category,
          priority: d.priority,
          status,
          subject,
          requesterId: user.id,
          origin,
          assignedTo: origin === "denetci" ? user.id : null,
          context: d.category === "sistem" || d.errorRef ? { page: d.page || null, version: process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? null, userAgent, error: d.errorRef || null } : null,
          createdAt: now,
          updatedAt: now,
          dueAt: origin === "kullanici" ? dueAt(now, d.priority) : null,
          lastPartyAt: origin === "kullanici" ? now : null,
          lastSupportAt: origin === "denetci" ? now : null,
        })
        .returning({ id: supportTickets.id });
      const msg = await addMessage(tx, scope, { ticketId: t.id, authorId: user.id, side: origin === "denetci" ? "destek" : "taraf", kind: "mesaj", body: cleanText(d.body) });
      await storeAttachments(tx, user, t.id, msg.id, scope, false, files);
      await markRead(tx, t.id, user.id);
      await audit(tx, user, {
        action: "destek.ac",
        entity: "support_tickets",
        entityId: t.id,
        mallId,
        after: { kategori: CATEGORY_INFO[d.category].label, oncelik: PRIORITY_INFO[d.priority].label, konu: subject, ek: files.length },
      });
      const notice: SupportNotice = {
        kind: origin === "denetci" ? "kiraci_yazisma" : "yeni",
        ticketId: t.id,
        messageId: msg.id,
        subject,
        ...scope,
        actorId: user.id,
        actorName: user.name,
        to: origin === "denetci" ? "taraf" : "destek",
        requesterId: user.id,
        assignedTo: origin === "denetci" ? user.id : null,
      };
      return { id: t.id, notice };
    });
  } catch (e) {
    console.error(e);
    return fail(e);
  }
  // E-posta yanıtı bekletmez: yanıt gönderildikten sonra çalışır.
  after(() => notifySupport(created.notice));
  revalidatePath("/destek");
  redirect(`/destek/${created.id}?yeni=1`);
}

/* ------------------------------------------------------------------ */
/* Yazışma                                                              */
/* ------------------------------------------------------------------ */

type TicketLite = {
  id: number;
  org_id: number;
  mall_id: number | null;
  tenant_id: number | null;
  unit_id: number | null;
  status: SupportStatus;
  category: SupportCategory;
  priority: SupportPriority;
  subject: string;
  requester_id: number;
  assigned_to: number | null;
  origin: "kullanici" | "denetci";
  first_response_at: string | null;
  created_at: string;
  rating: number | null;
};

async function loadTicket(tx: Tx, id: number) {
  return one<TicketLite>(
    tx,
    sql`select id, org_id, mall_id, tenant_id, unit_id, status, category, priority, subject, requester_id, assigned_to, origin, first_response_at, created_at, rating
        from support_tickets where id = ${id} for update`,
  );
}

const scopeOf = (t: TicketLite): Scope => ({ orgId: t.org_id, mallId: t.mall_id, tenantId: t.tenant_id, unitId: t.unit_id });

const replySchema = z.object({
  ticketId: z.coerce.number().int().positive(),
  body: z.string().trim().max(BODY_MAX, `Mesaj en çok ${BODY_MAX} karakter olabilir`).default(""),
  internal: z.literal("on").optional(),
  next: z.enum(["", "inceleniyor", "bilgi_bekleniyor", "cozuldu"]).optional(),
  outcome: z.string().optional(),
});

/** Yanıt yazar. Denetim ekibi yanıtla birlikte durumu (bilgi bekleniyor / çözüldü) seçer ve iç not ekleyebilir. */
export async function replyTicket(_p: ActionState, formData: FormData): Promise<ActionState> {
  let user: AuthUser;
  try {
    user = await assertPermission("destek.kullan");
  } catch (e) {
    return fail(e);
  }
  const parsed = replySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Form eksik" };
  const d = parsed.data;
  const files = filesOf(formData, "files");
  const fileErr = checkFiles(files);
  if (fileErr) return { error: fileErr };
  if (d.body.length < BODY_MIN && !files.length) return { error: "Mesajınızı yazın ya da dosya ekleyin" };
  const access = supportAccess(user);
  const internal = access.manage && d.internal === "on";
  const requested = access.manage && !internal && d.next ? (d.next as SupportStatus) : null;
  const outcome = requested === "cozuldu" ? (d.outcome as SupportOutcome | undefined) : undefined;
  try {
    const { state: result, notice } = await withScope(user.scope, async (tx): Promise<{ state: ActionState; notice?: SupportNotice }> => {
      const err = (error: string) => ({ state: { error } });
      const t = await loadTicket(tx, d.ticketId);
      if (!t) return err("Talep bulunamadı");
      const party = isParty(user, t);
      if (!access.manage && !party) return err("Bu talebe yazma yetkiniz yok");
      if (t.status === "kapandi") return err("Kapanmış talebe yazılamaz; gerekirse yeni talep açın");
      if (requested === "cozuldu" && (!outcome || !outcomesFor(t.category).includes(outcome))) return err("Sonuçlandırmak için sonucu seçin");
      // Denetçi aynı zamanda talebin tarafıysa (kendi başlattığı yazışma) denetim ekibi adına yazar.
      const side: "taraf" | "destek" = access.manage ? "destek" : "taraf";
      const kind = internal ? "ic_not" : "mesaj";
      const body = cleanText(d.body) || (files.length ? "Ek dosya gönderildi." : "");
      const msg = await addMessage(tx, scopeOf(t), { ticketId: t.id, authorId: user.id, side, kind, body });
      await storeAttachments(tx, user, t.id, msg.id, scopeOf(t), internal, files);
      const next = statusAfterMessage(t.status, side, kind, requested);
      const now = msg.createdAt;
      const firstResponse = side === "destek" && !internal && !t.first_response_at && t.origin === "kullanici";
      await tx
        .update(supportTickets)
        .set({
          status: next,
          updatedAt: now,
          ...(internal ? {} : side === "destek" ? { lastSupportAt: now } : { lastPartyAt: now }),
          ...(firstResponse ? { firstResponseAt: now } : {}),
          // İlk alan denetçi talebi üstlenir (atama yoksa).
          ...(side === "destek" && !t.assigned_to ? { assignedTo: user.id } : {}),
          ...(next === "cozuldu" ? { resolvedAt: now, outcome: outcome ?? null, resolutionNote: body } : {}),
          ...(next === "inceleniyor" && t.status === "cozuldu" ? { resolvedAt: null, outcome: null } : {}),
        })
        .where(eq(supportTickets.id, t.id));
      if (next !== t.status) {
        const label = next === "cozuldu" && outcome ? `${STATUS_INFO[next].label} · ${OUTCOME_INFO[outcome].label}` : STATUS_INFO[next].label;
        await addMessage(tx, scopeOf(t), { ticketId: t.id, authorId: user.id, side: "sistem", kind: "olay", body: `Durum: ${label}` });
      }
      await markRead(tx, t.id, user.id);
      await audit(tx, user, {
        action: internal ? "destek.ic_not" : "destek.yanit",
        entity: "support_tickets",
        entityId: t.id,
        mallId: t.mall_id,
        before: next !== t.status ? { durum: STATUS_INFO[t.status].label } : undefined,
        after: { ...(next !== t.status ? { durum: STATUS_INFO[next].label } : {}), ...(outcome ? { sonuc: OUTCOME_INFO[outcome].label } : {}), ek: files.length },
      });
      const mail: SupportMailKind = side === "taraf" ? "taraf_yaniti" : next === "cozuldu" ? "cozuldu" : next === "bilgi_bekleniyor" ? "bilgi" : "yanit";
      const notice: SupportNotice | undefined = internal
        ? undefined
        : { kind: mail, ticketId: t.id, messageId: msg.id, subject: t.subject, ...scopeOf(t), actorId: user.id, actorName: user.name, to: side === "taraf" ? "destek" : "taraf", requesterId: t.requester_id, assignedTo: t.assigned_to ?? (side === "destek" ? user.id : null) };
      return { state: { ok: true, message: internal ? "İç not kaydedildi" : next === "cozuldu" ? "Yanıt gönderildi, talep sonuçlandı" : "Mesaj gönderildi" }, notice };
    });
    if (notice) after(() => notifySupport(notice));
    revalidatePath(`/destek/${d.ticketId}`);
    return result;
  } catch (e) {
    console.error(e);
    return fail(e);
  }
}

/* ------------------------------------------------------------------ */
/* Denetim ekibi: atama, öncelik, tür                                   */
/* ------------------------------------------------------------------ */

const manageSchema = z.object({
  ticketId: z.coerce.number().int().positive(),
  assignedTo: z.string().optional(),
  priority: z.enum(PRIORITIES as [SupportPriority, ...SupportPriority[]]).optional(),
  category: z.enum(CATEGORIES as [SupportCategory, ...SupportCategory[]]).optional(),
});

export async function updateTicket(_p: ActionState, formData: FormData): Promise<ActionState> {
  let user: AuthUser;
  try {
    user = await assertPermission("destek.yonet");
  } catch (e) {
    return fail(e);
  }
  const parsed = manageSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Form eksik" };
  const d = parsed.data;
  try {
    const result = await withScope(user.scope, async (tx): Promise<ActionState> => {
      const t = await loadTicket(tx, d.ticketId);
      if (!t) return { error: "Talep bulunamadı" };
      const assignee = d.assignedTo === "" || d.assignedTo === "yok" ? null : d.assignedTo ? Number(d.assignedTo) : t.assigned_to;
      if (assignee != null) {
        const ok = await one<{ name: string }>(tx, sql`select name from users where id = ${assignee} and org_id = ${user.orgId} and is_active and role in ('denetci', 'sistem_yoneticisi')`);
        if (!ok) return { error: "Sorumlu denetim ekibinden olmalı" };
      }
      const priority = d.priority ?? t.priority;
      const category = d.category ?? t.category;
      const changes: string[] = [];
      const before: Record<string, string> = {};
      const after: Record<string, string> = {};
      if (assignee !== t.assigned_to) {
        const name = assignee ? (await one<{ name: string }>(tx, sql`select name from users where id = ${assignee}`))?.name ?? "" : "";
        const prev = t.assigned_to ? (await one<{ name: string }>(tx, sql`select name from users where id = ${t.assigned_to}`))?.name : null;
        changes.push(assignee === user.id ? "Talebi üstlendi" : assignee ? `Sorumlu atandı: ${name}` : "Sorumlu kaldırıldı");
        before.sorumlu = prev ?? "—";
        after.sorumlu = name || "—";
      }
      if (priority !== t.priority) {
        changes.push(`Öncelik: ${PRIORITY_INFO[priority].label}`);
        before.oncelik = PRIORITY_INFO[t.priority].label;
        after.oncelik = PRIORITY_INFO[priority].label;
      }
      if (category !== t.category) {
        changes.push(`Konu türü: ${CATEGORY_INFO[category].short}`);
        before.tur = CATEGORY_INFO[t.category].short;
        after.tur = CATEGORY_INFO[category].short;
      }
      if (!changes.length) return { ok: true, message: "Değişiklik yok" };
      await tx
        .update(supportTickets)
        .set({
          assignedTo: assignee,
          priority,
          category,
          updatedAt: new Date(),
          // Yanıt hedefi henüz yanıt verilmemiş talepte yeni önceliğe göre açılış anından yeniden hesaplanır.
          ...(priority !== t.priority && !t.first_response_at && t.origin === "kullanici" ? { dueAt: dueAt(new Date(t.created_at), priority) } : {}),
        })
        .where(eq(supportTickets.id, t.id));
      await addMessage(tx, scopeOf(t), { ticketId: t.id, authorId: user.id, side: "sistem", kind: "olay", body: changes.join(" · ") });
      await audit(tx, user, { action: "destek.guncelle", entity: "support_tickets", entityId: t.id, mallId: t.mall_id, before, after });
      return { ok: true, message: "Kaydedildi" };
    });
    revalidatePath(`/destek/${d.ticketId}`);
    return result;
  } catch (e) {
    console.error(e);
    return fail(e);
  }
}

/** Denetim ekibi talebi kendine alır (tek tık). */
export async function takeTicket(_p: ActionState, formData: FormData): Promise<ActionState> {
  const fd = new FormData();
  fd.set("ticketId", String(formData.get("ticketId") ?? ""));
  const user = await assertPermission("destek.yonet").catch(() => null);
  if (!user) return { error: "Bu işlem için yetkiniz yok" };
  fd.set("assignedTo", String(user.id));
  return updateTicket(_p, fd);
}

/* ------------------------------------------------------------------ */
/* Kapatma, yeniden açma, değerlendirme                                  */
/* ------------------------------------------------------------------ */

const closeSchema = z.object({
  ticketId: z.coerce.number().int().positive(),
  rating: z.coerce.number().int().min(1).max(5).optional().or(z.literal("")),
  ratingNote: z.string().trim().max(1000).optional(),
});

/** Talep eden taraf sonucu onaylayıp kapatır (isteğe bağlı değerlendirmeyle); denetim ekibi de kapatabilir. Kapanmış talebe sonradan değerlendirme eklenebilir. */
export async function closeTicket(_p: ActionState, formData: FormData): Promise<ActionState> {
  let user: AuthUser;
  try {
    user = await assertPermission("destek.kullan");
  } catch (e) {
    return fail(e);
  }
  const parsed = closeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Değerlendirme 1 ile 5 arasında olmalı" };
  const d = parsed.data;
  const access = supportAccess(user);
  try {
    const result = await withScope(user.scope, async (tx): Promise<ActionState> => {
      const t = await loadTicket(tx, d.ticketId);
      if (!t) return { error: "Talep bulunamadı" };
      const party = isParty(user, t);
      if (!party && !access.manage) return { error: "Bu talebi kapatma yetkiniz yok" };
      const rating = party && d.rating ? Number(d.rating) : null;
      if (t.status === "kapandi") {
        if (!rating || !party) return { error: "Talep zaten kapalı" };
        if (t.rating) return { error: "Bu talep zaten değerlendirildi" };
      }
      const now = new Date();
      await tx
        .update(supportTickets)
        .set({ status: "kapandi", closedAt: t.status === "kapandi" ? undefined : now, updatedAt: now, ...(rating ? { rating, ratingNote: d.ratingNote || null } : {}) })
        .where(eq(supportTickets.id, t.id));
      const parts = [t.status !== "kapandi" ? `Durum: ${STATUS_INFO.kapandi.label}` : null, rating ? `Değerlendirme: ${rating}/5 (${RATING_LABELS[rating]})` : null].filter(Boolean);
      await addMessage(tx, scopeOf(t), { ticketId: t.id, authorId: user.id, side: "sistem", kind: "olay", body: parts.join(" · ") + (rating && d.ratingNote ? `\n${d.ratingNote}` : "") });
      await audit(tx, user, { action: "destek.kapat", entity: "support_tickets", entityId: t.id, mallId: t.mall_id, before: { durum: STATUS_INFO[t.status].label }, after: { durum: STATUS_INFO.kapandi.label, ...(rating ? { degerlendirme: rating } : {}) } });
      return { ok: true, message: rating ? "Teşekkürler, değerlendirmeniz kaydedildi" : "Talep kapatıldı" };
    });
    revalidatePath(`/destek/${d.ticketId}`);
    return result;
  } catch (e) {
    console.error(e);
    return fail(e);
  }
}

const reopenSchema = z.object({
  ticketId: z.coerce.number().int().positive(),
  reason: z.string().trim().min(10, "Yeniden açma gerekçesini yazın (en az 10 karakter)").max(BODY_MAX),
});

/** Çözülmüş talebi talep eden taraf gerekçesiyle yeniden açar; gerekçe mesaj olarak eklenir. */
export async function reopenTicket(_p: ActionState, formData: FormData): Promise<ActionState> {
  let user: AuthUser;
  try {
    user = await assertPermission("destek.kullan");
  } catch (e) {
    return fail(e);
  }
  const parsed = reopenSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Form eksik" };
  const d = parsed.data;
  try {
    const { state: result, notice } = await withScope(user.scope, async (tx): Promise<{ state: ActionState; notice?: SupportNotice }> => {
      const err = (error: string) => ({ state: { error } });
      const t = await loadTicket(tx, d.ticketId);
      if (!t) return err("Talep bulunamadı");
      if (!isParty(user, t)) return err("Yalnız talep eden taraf yeniden açabilir");
      if (t.status !== "cozuldu") return err("Yalnız çözülmüş talep yeniden açılabilir");
      const msg = await addMessage(tx, scopeOf(t), { ticketId: t.id, authorId: user.id, side: "taraf", kind: "mesaj", body: cleanText(d.reason) });
      await addMessage(tx, scopeOf(t), { ticketId: t.id, authorId: user.id, side: "sistem", kind: "olay", body: `Yeniden açıldı · Durum: ${STATUS_INFO.inceleniyor.label}` });
      await tx.update(supportTickets).set({ status: "inceleniyor", resolvedAt: null, outcome: null, updatedAt: msg.createdAt, lastPartyAt: msg.createdAt }).where(eq(supportTickets.id, t.id));
      await audit(tx, user, { action: "destek.yeniden_ac", entity: "support_tickets", entityId: t.id, mallId: t.mall_id, before: { durum: STATUS_INFO.cozuldu.label }, after: { durum: STATUS_INFO.inceleniyor.label }, reason: d.reason.slice(0, 500) });
      const notice: SupportNotice = { kind: "taraf_yaniti", ticketId: t.id, messageId: msg.id, subject: t.subject, ...scopeOf(t), actorId: user.id, actorName: user.name, to: "destek", requesterId: t.requester_id, assignedTo: t.assigned_to };
      return { state: { ok: true, message: "Talep yeniden açıldı" }, notice };
    });
    if (notice) after(() => notifySupport(notice));
    revalidatePath(`/destek/${d.ticketId}`);
    return result;
  } catch (e) {
    console.error(e);
    return fail(e);
  }
}
