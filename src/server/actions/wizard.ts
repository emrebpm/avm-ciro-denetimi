"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { aiDrafts, notifications } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { can } from "@/lib/auth/rbac";
import { requirePermission, type AuthUser } from "@/lib/auth/session";
import { toId } from "@/lib/utils";
import { audit } from "@/server/audit";
import { getSelectedMallIds } from "@/server/context";
import { isReservedEmail, sendEmail, type MailAttachment } from "@/server/notify/channels";
import { ATTACHMENTS, AUDIENCES, DRAFT_KINDS, isEditable, type AttachmentKind, type Audience, type DraftKind } from "@/domain/wizard/personas";
import { documentRequestLetter, findingNoticeLetter, lawyerCoverLetter, managementLetter, meetingLetter, requestMonths, type Letter } from "@/domain/wizard/narrative";
import { answerQuestion, type WizardAnswer } from "@/server/wizard/answer";
import { generatorLabel, narrate } from "@/server/wizard/ai";
import { getPortfolioFacts, getStoreDossier, recipientSuggestions } from "@/server/wizard/facts";
import { buildFile, getOrgName } from "@/server/wizard/package";
import { draftSha, getDraft } from "@/server/wizard/drafts";

/*
 * AI sihirbazı işlemleri. E-posta hiçbir zaman kendiliğinden gitmez: sihirbaz taslak hazırlar, kullanıcı metni,
 * alıcıları ve ekleri gözden geçirip "Onayla ve gönder" der. Analist taslağı onaya sunar; onay yetkisi
 * (sihirbaz.onayla) olan kullanıcı gönderir. SIHIRBAZ_DORT_GOZ=true ise taslağı hazırlayan onaylayamaz.
 * Her adım denetim izine yazılır; onaylanan içeriğin SHA-256 özeti saklanır.
 */

export type WizardState = { ok?: boolean; error?: string; message?: string; vars?: Record<string, string | number> };
export type ChatState = { items: WizardAnswer[]; error?: string };

class UserError extends Error {}

async function guard(fn: () => Promise<WizardState>): Promise<WizardState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError) return { error: e.message };
    throw e;
  }
}

/* ------------------------------------------------------------------ */
/* Soru-cevap                                                          */
/* ------------------------------------------------------------------ */

export async function askWizard(prev: ChatState, formData: FormData): Promise<ChatState> {
  const user = await requirePermission("sihirbaz.kullan");
  const q = String(formData.get("q") ?? "").trim().slice(0, 500);
  if (formData.get("temizle") === "1") return { items: [] };
  if (q.length < 3) return { ...prev, error: "Sorunuzu yazın" };
  const { ids } = await getSelectedMallIds(user);
  const answer = await answerQuestion(user, ids, q);
  return { items: [...prev.items, answer].slice(-8) };
}

/* ------------------------------------------------------------------ */
/* Taslak oluşturma                                                     */
/* ------------------------------------------------------------------ */

const DEFAULT_ATTACHMENTS: Record<DraftKind, AttachmentKind[]> = {
  yonetim_ozeti: ["rapor_docx", "sunum_pptx"],
  bulgu_bildirimi: [],
  belge_talebi: [],
  ihtar_on_yazisi: ["magaza_docx"],
  toplanti: ["sunum_pptx"],
  serbest: [],
};
const AUDIENCE_OF: Record<DraftKind, Audience> = {
  yonetim_ozeti: "yonetim",
  bulgu_bildirimi: "kiraci",
  belge_talebi: "kiraci",
  ihtar_on_yazisi: "hukuk",
  toplanti: "yonetim",
  serbest: "ic",
};
const NEEDS_STORE: DraftKind[] = ["bulgu_bildirimi", "belge_talebi", "ihtar_on_yazisi"];

const sender = (u: AuthUser) => ({ name: u.name, title: u.title });

/** Sihirbaz şablonundan e-posta taslağı oluşturur ve onay adımına geçer. */
export async function createDraft(formData: FormData) {
  const user = await requirePermission("sihirbaz.kullan");
  const kind = String(formData.get("kind") ?? "") as DraftKind;
  if (!(kind in DRAFT_KINDS)) throw new Error("Geçersiz taslak türü");
  const leaseId = toId(formData.get("leaseId"));
  if (NEEDS_STORE.includes(kind) && !leaseId) throw new Error("Mağaza seçilmedi");
  const { ids } = await getSelectedMallIds(user);
  const org = await getOrgName(user);
  const attachments = DEFAULT_ATTACHMENTS[kind];
  let letter: Letter = { subject: "", body: "" };
  let mallIds = ids;
  let recipients: string[] = [];
  let names: string[] = [];
  let generator = "demo";
  let facts: unknown = null;

  if (NEEDS_STORE.includes(kind)) {
    const d = await getStoreDossier(user, leaseId!);
    if (!d) throw new Error("Mağaza bulunamadı");
    const f = await getPortfolioFacts(user, [d.line.mallId]);
    mallIds = [d.line.mallId];
    names = [d.line.brand, d.line.tenant];
    facts = { magaza: d.line, kopru: d.bridge };
    if (kind === "belge_talebi") {
      letter = documentRequestLetter(d.line, { months: requestMonths(d.line, f.month), today: f.today, sender: sender(user), org });
    } else if (kind === "bulgu_bildirimi") letter = findingNoticeLetter(d.line, { dossier: d, today: f.today, sender: sender(user), org });
    else letter = lawyerCoverLetter(d.line, { dossier: d, sender: sender(user), org });
    if (kind !== "ihtar_on_yazisi") {
      const r = await recipientSuggestions(user, mallIds, d.line.tenantId);
      recipients = r.tenant.filter((x) => x.role === "kiraci_merkez").map((x) => x.email);
      if (!recipients.length) recipients = r.tenant.slice(0, 1).map((x) => x.email);
    }
  } else if (kind === "yonetim_ozeti" || kind === "toplanti") {
    const f = await getPortfolioFacts(user, ids);
    if (!f.hasData) throw new Error("Henüz veri yok");
    names = f.stores.flatMap((s) => [s.brand, s.tenant]);
    facts = { kpi: f.kpi, toplamlar: f.totals };
    letter = kind === "yonetim_ozeti" ? managementLetter(f, { sender: sender(user), org, attachments: attachments.map((a) => ATTACHMENTS[a]) }) : meetingLetter(f, { sender: sender(user), org });
    const r = await recipientSuggestions(user, ids);
    recipients = r.mgmt.filter((x) => x.role === "avm_yonetimi" && x.email !== user.email).map((x) => x.email).slice(0, 3);
  } else {
    letter = { subject: "", body: `Sayın Yetkili,\n\n\n\nSaygılarımızla,\n\n${user.name}${user.title ? `\n${user.title}` : ""}\n${org}` };
  }

  // Claude modu açıksa metin kurumsal dille yeniden yazılır (kiracı adları takma adla gider, rakamlar aynen kalır).
  if (kind !== "serbest" && facts) {
    const n = await narrate({
      userId: user.id,
      task: "Aşağıdaki e-posta taslağını kurumsal, kısa ve kibar Türkçeyle yeniden yaz. Başlık satırı, imza ve tüm rakamlar aynen kalsın; yeni bilgi ekleme. Yalnız e-posta metnini döndür.",
      facts: { taslak: letter.body, ...((facts as object) ?? {}) },
      fallback: letter.body,
      names,
      maxTokens: 1500,
    });
    letter = { ...letter, body: n.text };
    generator = n.by === "claude" ? generatorLabel() : "demo";
  }

  const [row] = await withScope(user.scope, async (tx) => {
    const r = await tx
      .insert(aiDrafts)
      .values({
        orgId: user.orgId,
        mallIds,
        leaseId: leaseId ?? null,
        kind,
        audience: AUDIENCE_OF[kind],
        subject: letter.subject,
        body: letter.body,
        recipients,
        cc: [],
        attachments,
        scope: { mallIds, leaseId: leaseId ?? null },
        status: "taslak",
        generator,
        createdBy: user.id,
      })
      .returning({ id: aiDrafts.id });
    await audit(tx, user, { action: "sihirbaz.taslak_olustur", entity: "ai_drafts", entityId: r[0].id, mallId: mallIds.length === 1 ? mallIds[0] : null, after: { tur: kind, konu: letter.subject, alicilar: recipients, ekler: attachments, uretici: generator } });
    return r;
  });
  revalidatePath("/sihirbaz");
  redirect(`/sihirbaz?adim=onay&taslak=${row.id}`);
}

/* ------------------------------------------------------------------ */
/* Taslak düzenleme ve onay akışı                                       */
/* ------------------------------------------------------------------ */

const emails = (raw: FormDataEntryValue | null) =>
  String(raw ?? "")
    .split(/[\s,;]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

const emailSchema = z.string().email();

const editSchema = z.object({
  id: z.coerce.number().int().positive(),
  subject: z.string().trim().min(3, "Konu en az 3 karakter olmalı").max(200, "Konu en fazla 200 karakter olabilir"),
  body: z.string().trim().min(20, "Metin en az 20 karakter olmalı").max(20000, "Metin çok uzun"),
  audience: z.enum(Object.keys(AUDIENCES) as [Audience, ...Audience[]]),
});

function readDraftForm(formData: FormData) {
  const parsed = editSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Geçersiz bilgi");
  const recipients = [...new Set(emails(formData.get("recipients")))];
  const cc = [...new Set(emails(formData.get("cc")))].filter((x) => !recipients.includes(x));
  const bad = [...recipients, ...cc].find((x) => !emailSchema.safeParse(x).success);
  if (bad) throw new UserError(`Geçersiz e-posta adresi: ${bad}`);
  if (recipients.length > 10 || cc.length > 10) throw new UserError("En fazla 10 alıcı ve 10 bilgi alıcısı yazılabilir");
  const attachments = formData.getAll("attachments").map(String).filter((a): a is AttachmentKind => a in ATTACHMENTS);
  // Tarayıcı çok satırlı alanı CRLF ile gönderir; saklanan metin ve SHA-256 satır sonundan etkilenmesin.
  return { ...parsed.data, body: parsed.data.body.replace(/\r\n?/g, "\n"), recipients, cc, attachments };
}

async function loadEditable(user: AuthUser, id: number) {
  const d = await getDraft(user, id);
  if (!d) throw new UserError("Taslak bulunamadı");
  if (!isEditable(d.status)) throw new UserError("Gönderilmiş ya da iptal edilmiş taslak değiştirilemez");
  return d;
}

export async function saveDraft(_p: WizardState, formData: FormData): Promise<WizardState> {
  return guard(async () => {
    const user = await requirePermission("sihirbaz.kullan");
    const input = readDraftForm(formData);
    const d = await loadEditable(user, input.id);
    if (input.attachments.includes("magaza_docx") && !d.lease_id) throw new UserError("Mağaza denetim notu yalnız mağaza taslağına eklenebilir");
    const changed = d.subject !== input.subject || d.body !== input.body || d.recipients.join() !== input.recipients.join() || d.cc.join() !== input.cc.join() || [...d.attachments].sort().join() !== [...input.attachments].sort().join() || d.audience !== input.audience;
    if (!changed) return { ok: true, message: "Değişiklik yok" };
    await withScope(user.scope, async (tx) => {
      await tx
        .update(aiDrafts)
        .set({ subject: input.subject, body: input.body, recipients: input.recipients, cc: input.cc, attachments: input.attachments, audience: input.audience, updatedBy: user.id, updatedAt: new Date(), status: d.status === "onay_bekliyor" ? "onay_bekliyor" : "taslak" })
        .where(eq(aiDrafts.id, d.id));
      await audit(tx, user, { action: "sihirbaz.taslak_duzenle", entity: "ai_drafts", entityId: d.id, before: { konu: d.subject, alicilar: d.recipients, bilgi: d.cc, ekler: d.attachments, sha256: draftSha(d) }, after: { konu: input.subject, alicilar: input.recipients, bilgi: input.cc, ekler: input.attachments, sha256: draftSha(input) } });
    });
    revalidatePath("/sihirbaz");
    return { ok: true, message: "Taslak kaydedildi" };
  });
}

export async function submitDraft(_p: WizardState, formData: FormData): Promise<WizardState> {
  return guard(async () => {
    const user = await requirePermission("sihirbaz.kullan");
    const d = await loadEditable(user, toId(formData.get("id")) ?? 0);
    if (d.status === "onay_bekliyor") return { ok: true, message: "Taslak zaten onayda" };
    if (!d.recipients.length) throw new UserError("Önce alıcı ekleyin");
    await withScope(user.scope, async (tx) => {
      await tx.update(aiDrafts).set({ status: "onay_bekliyor", submittedBy: user.id, submittedAt: new Date() }).where(eq(aiDrafts.id, d.id));
      await audit(tx, user, { action: "sihirbaz.onaya_sun", entity: "ai_drafts", entityId: d.id, after: { sha256: draftSha(d), alicilar: d.recipients } });
    });
    revalidatePath("/sihirbaz");
    return { ok: true, message: "Taslak onaya sunuldu" };
  });
}

export async function rejectDraft(_p: WizardState, formData: FormData): Promise<WizardState> {
  return guard(async () => {
    const user = await requirePermission("sihirbaz.onayla");
    const note = String(formData.get("note") ?? "").trim();
    if (note.length < 5) throw new UserError("Düzeltme notu en az 5 karakter olmalı");
    const d = await loadEditable(user, toId(formData.get("id")) ?? 0);
    await withScope(user.scope, async (tx) => {
      await tx.update(aiDrafts).set({ status: "reddedildi", rejectNote: note.slice(0, 1000), rejectedBy: user.id, rejectedAt: new Date() }).where(eq(aiDrafts.id, d.id));
      await audit(tx, user, { action: "sihirbaz.duzeltme_iste", entity: "ai_drafts", entityId: d.id, reason: note.slice(0, 1000) });
    });
    revalidatePath("/sihirbaz");
    return { ok: true, message: "Düzeltme istendi" };
  });
}

export async function cancelDraft(_p: WizardState, formData: FormData): Promise<WizardState> {
  return guard(async () => {
    const user = await requirePermission("sihirbaz.kullan");
    const d = await loadEditable(user, toId(formData.get("id")) ?? 0);
    if (d.created_by !== user.id && !can(user.role, "sihirbaz.onayla")) throw new UserError("Yalnız taslağı hazırlayan ya da onaylayan iptal edebilir");
    await withScope(user.scope, async (tx) => {
      await tx.update(aiDrafts).set({ status: "iptal", updatedBy: user.id, updatedAt: new Date() }).where(eq(aiDrafts.id, d.id));
      await audit(tx, user, { action: "sihirbaz.taslak_iptal", entity: "ai_drafts", entityId: d.id });
    });
    revalidatePath("/sihirbaz");
    return { ok: true, message: "Taslak iptal edildi" };
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function mailHtml(body: string, footer: string) {
  const paras = body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!doctype html><html lang="tr"><body style="margin:0;background:#f4f5f8"><div style="max-width:640px;margin:0 auto;background:#ffffff;border-top:4px solid #181878;font:14px/1.55 Arial,Helvetica,sans-serif;color:#1b1c2b;padding:24px 28px">${paras}<p style="margin:20px 0 0;padding-top:12px;border-top:1px solid #c9cdd6;font-size:11px;color:#5b6170">${escapeHtml(footer)}</p></div></body></html>`;
}

/** Onayla ve gönder: kullanıcının gördüğü içerik (SHA-256) değişmediyse ekleri üretir ve gönderir. */
export async function approveAndSend(_p: WizardState, formData: FormData): Promise<WizardState> {
  return guard(async () => {
    const user = await requirePermission("sihirbaz.onayla");
    const d = await loadEditable(user, toId(formData.get("id")) ?? 0);
    if (formData.get("confirm") !== "on") throw new UserError("Metni, alıcıları ve ekleri kontrol ettiğinizi işaretleyin");
    if (String(formData.get("sha") ?? "") !== draftSha(d)) throw new UserError("Taslak siz incelerken değişti; sayfayı yenileyip yeniden kontrol edin");
    if (process.env.SIHIRBAZ_DORT_GOZ?.trim() === "true" && d.created_by === user.id) throw new UserError("Dört göz kuralı: taslağı hazırlayan kişi onaylayamaz");
    if (!d.recipients.length) throw new UserError("Alıcı yok");
    if (d.audience === "hukuk" && !formData.get("hukuk")) throw new UserError("Avukata giden yazıda ihtarnamenin avukat kontrolünden geçeceğini onaylayın");

    // Ekler onay anında üretilir; her dosyanın özeti gönderim kaydına yazılır.
    const files: (MailAttachment & { sha256: string })[] = [];
    for (const kind of d.attachments as AttachmentKind[]) {
      const f = await buildFile(user, d.mall_ids, kind, { leaseId: d.lease_id, audience: d.audience === "yonetim" ? "yonetim" : "ic" });
      if (f) files.push({ filename: f.filename, content: f.buf, sha256: f.sha256 });
    }
    const sha = draftSha(d);
    const org = await getOrgName(user);
    const footer = `Bu e-posta ${org} adına AVM Ciro Denetimi platformunda hazırlanmış ve ${user.name} tarafından onaylanarak gönderilmiştir.`;
    const log: NonNullable<Awaited<ReturnType<typeof getDraft>>>["send_log"] = [];
    for (const [i, to] of d.recipients.entries()) {
      const cc = i === 0 ? d.cc : [];
      const r = await sendEmail({ to, cc, replyTo: isReservedEmail(user.email) ? undefined : user.email, subject: d.subject, text: `${d.body}\n\n--\n${footer}`, html: mailHtml(d.body, footer), attachments: files });
      log!.push({ to, cc, status: r.status, error: r.error, providerId: r.providerId, at: new Date().toISOString(), attachments: files.map((f) => ({ file: f.filename, sha256: f.sha256, bytes: f.content.length })) });
    }
    const failed = log!.some((x) => x.status === "hata");
    const mallId = d.mall_ids.length === 1 ? d.mall_ids[0] : null;
    await withScope(user.scope, async (tx) => {
      await tx
        .update(aiDrafts)
        .set({ status: failed ? "hata" : "gonderildi", approvedBy: user.id, approvedAt: new Date(), approvedSha256: sha, sentAt: failed ? null : new Date(), sendLog: log })
        .where(eq(aiDrafts.id, d.id));
      for (const x of log!) {
        await tx
          .insert(notifications)
          .values({ orgId: user.orgId, mallId, userId: user.id, kind: "sihirbaz_eposta", channel: "eposta", recipient: x.to, subject: d.subject, body: d.body, status: x.status, providerId: x.providerId ?? null, error: x.error ?? null, dedupeKey: `sihirbaz:${d.id}:${x.to}:${sha.slice(0, 16)}:${Date.now()}`, createdBy: user.id, sentAt: x.status === "gonderildi" ? new Date() : null })
          .onConflictDoNothing();
      }
      await audit(tx, user, { action: "sihirbaz.eposta_onay", entity: "ai_drafts", entityId: d.id, mallId, after: { sha256: sha, konu: d.subject, alicilar: d.recipients, bilgi: d.cc, ekler: files.map((f) => ({ dosya: f.filename, sha256: f.sha256 })), sonuc: log!.map((x) => ({ alici: x.to, durum: x.status })) } });
    });
    revalidatePath("/sihirbaz");
    if (failed) return { error: "E-posta gönderilemedi; gönderim kaydına bakın" };
    const demo = log!.every((x) => x.status !== "gonderildi");
    return { ok: true, message: demo ? "Onaylandı. Demo modu: e-posta gönderilmedi, metin bildirim kaydına yazıldı" : "Onaylandı ve gönderildi" };
  });
}

/** Onay ekranından vazgeçilen gönderimi yeniden taslağa çevirir (gönderilemeyen e-posta için). */
export async function reopenDraft(_p: WizardState, formData: FormData): Promise<WizardState> {
  return guard(async () => {
    const user = await requirePermission("sihirbaz.kullan");
    const d = await getDraft(user, toId(formData.get("id")) ?? 0);
    if (!d || d.status !== "hata") throw new UserError("Yalnız gönderilemeyen taslak yeniden açılır");
    await withScope(user.scope, async (tx) => {
      await tx.update(aiDrafts).set({ status: "taslak", updatedBy: user.id, updatedAt: new Date() }).where(eq(aiDrafts.id, d.id));
      await audit(tx, user, { action: "sihirbaz.taslak_yeniden_ac", entity: "ai_drafts", entityId: d.id });
    });
    revalidatePath("/sihirbaz");
    return { ok: true, message: "Taslak yeniden açıldı" };
  });
}
