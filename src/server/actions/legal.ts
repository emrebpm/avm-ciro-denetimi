"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { legalEvents, legalFiles } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { addDays, todayIstanbul } from "@/lib/dates";
import { toId } from "@/lib/utils";
import { toIstanbulDateString } from "@/lib/format";
import { audit } from "@/server/audit";
import { buildNoticeText, claimTotals, LEGAL_KIND_INFO, LEGAL_STATUS_INFO, notaryKey, type LegalStatus } from "@/domain/legal";
import { legalCandidates } from "@/server/queries/legal";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const createSchema = z.object({
  kind: z.enum(["odeme_ihtari", "beyan_ihtari", "eksik_beyan"]),
  leaseId: z.coerce.number().int().positive(),
  caseId: z.coerce.number().int().positive().optional().or(z.literal("")),
  ratePct: z.coerce.number().min(0, "Faiz oranı negatif olamaz").max(300),
  penalty: z.coerce.number().min(0).max(1e10).optional().or(z.literal("")),
});

/** Takip adayından dosya açar: alacak kalemleri o anki veriden alınır, ihtarname taslağı üretilir. */
export async function createLegalFile(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("hukuk.yonet");
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;
  const today = todayIstanbul();
  const id = await withScope(user.scope, async (tx) => {
    const list = await legalCandidates(tx, user.mallIds, today, d.leaseId);
    const c = list.find((x) => x.kind === d.kind && (d.kind !== "eksik_beyan" || x.caseId === Number(d.caseId)));
    if (!c) return null;
    const items = [...c.items];
    const extra = d.penalty ? Number(d.penalty) : 0;
    if (d.kind === "eksik_beyan" && extra > 0) items.push({ label: "Sözleşmedeki cezai şart", period: null, due: null, amount: extra, kind: "ceza" });
    const noticeDays = LEGAL_KIND_INFO[d.kind].noticeDays;
    const text = buildNoticeText({
      kind: d.kind,
      orgName: c.lease.org,
      mallName: c.lease.mall,
      tenantName: c.lease.tenant,
      taxNo: c.lease.tax_no,
      taxOffice: c.lease.tax_office,
      brand: c.lease.brand,
      unitCode: c.lease.unit_code,
      contractNo: c.lease.contract_no,
      startDate: c.lease.start_date,
      items,
      interestRate: d.ratePct / 100,
      noticeDays,
      today,
      penaltyClause: c.lease.late_penalty,
      dueDay: c.lease.declaration_due_day,
      caseRef: c.caseId ? `#${c.caseId} numaralı denetim vakası` : null,
      turnoverGap: c.turnoverGap,
    });
    const principal = items.filter((i) => i.kind !== "ceza").reduce((a, i) => a + i.amount, 0);
    const penalty = items.filter((i) => i.kind === "ceza").reduce((a, i) => a + i.amount, 0);
    const [f] = await tx
      .insert(legalFiles)
      .values({
        mallId: c.lease.mall_id,
        tenantId: c.lease.tenant_id,
        unitId: c.lease.unit_id,
        leaseId: c.lease.lease_id,
        caseId: c.caseId,
        kind: d.kind,
        title: `${LEGAL_KIND_INFO[d.kind].label}: ${c.lease.brand} ${c.lease.unit_code}`,
        items,
        principal: Math.round(principal * 100) / 100,
        penalty: Math.round(penalty * 100) / 100,
        interestRate: d.ratePct / 100,
        noticeDays,
        noticeText: text,
        createdBy: user.id,
      })
      .returning({ id: legalFiles.id });
    await tx.insert(legalEvents).values({ fileId: f.id, mallId: c.lease.mall_id, kind: "olusturuldu", body: `Dosya açıldı: ${c.reason}. İhtarname taslağı hazırlandı.`, eventDate: today, createdBy: user.id });
    await audit(tx, user, { action: "hukuk.dosya_ac", entity: "legal_files", entityId: f.id, mallId: c.lease.mall_id, after: { kind: d.kind, leaseId: d.leaseId, caseId: c.caseId, principal, penalty, ratePct: d.ratePct } });
    return f.id;
  });
  if (!id) return { error: "Bu sözleşme için açılacak alacak bulunamadı (ödenmiş ya da açık dosyası olabilir)" };
  revalidatePath("/hukuki");
  redirect(`/hukuki/${id}`);
}

async function loadFile(tx: Parameters<Parameters<typeof withScope>[1]>[0], id: number) {
  const [f] = await tx.select().from(legalFiles).where(eq(legalFiles.id, id)).limit(1);
  return f ?? null;
}

/** İhtarname metnini düzenler (yalnız taslakken). */
export async function saveNotice(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("hukuk.yonet");
  const id = toId(formData.get("fileId"));
  const text = String(formData.get("noticeText") ?? "").trim();
  if (!id || text.length < 50) return { error: "Metin çok kısa" };
  return withScope(user.scope, async (tx) => {
    const f = await loadFile(tx, id);
    if (!f) return { error: "Dosya bulunamadı" };
    if (f.status !== "taslak") return { error: "Gönderilmiş ihtarname değiştirilemez" };
    await tx.update(legalFiles).set({ noticeText: text, updatedAt: new Date() }).where(eq(legalFiles.id, id));
    await audit(tx, user, { action: "hukuk.metin", entity: "legal_files", entityId: id, mallId: f.mallId, before: { length: f.noticeText.length }, after: { length: text.length } });
    revalidatePath(`/hukuki/${id}`);
    return { ok: true, message: "Metin kaydedildi." };
  });
}

const stepSchema = z.object({
  fileId: z.coerce.number().int().positive(),
  step: z.enum(["gonderildi", "teblig_edildi", "tahsilat", "dava", "icra", "kapandi", "not"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih seçin"),
  amount: z.coerce.number().min(0).max(1e10).optional().or(z.literal("")),
  note: z.string().trim().max(1000).optional(),
});

/** Süreç adımı: noterden gönderim, tebliğ, tahsilat, dava/icra, kapanış ya da not. */
export async function legalStep(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("hukuk.yonet");
  const parsed = stepSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;
  if (d.date > todayIstanbul()) return { error: "Tarih bugünden ileri olamaz" };
  return withScope(user.scope, async (tx) => {
    const f = await loadFile(tx, d.fileId);
    if (!f) return { error: "Dosya bulunamadı" };
    if (f.status === "kapandi" && d.step !== "not") return { error: "Dosya kapalı" };
    const set: Partial<typeof legalFiles.$inferInsert> = { updatedAt: new Date() };
    let body = d.note ?? "";
    let amount: number | null = null;
    const opened = toIstanbulDateString(f.createdAt);
    if (d.date < opened && d.step !== "not") return { error: `Tarih dosyanın açıldığı günden (${opened.split("-").reverse().join(".")}) önce olamaz` };
    if (d.step === "gonderildi") {
      if (!d.note || d.note.length < 3) return { error: "Noter ve yevmiye numarasını yazın" };
      // Aynı noterlik ve yevmiye numarası başka dosyada kayıtlıysa yanlış yazılmıştır.
      const key = notaryKey(d.note);
      const others = await tx
        .select({ id: legalFiles.id, notary: legalFiles.notary })
        .from(legalFiles)
        .where(sql`${legalFiles.id} <> ${f.id} and ${legalFiles.notary} is not null`);
      const dup = others.find((o) => o.notary && notaryKey(o.notary) === key);
      if (dup) return { error: `Bu noter ve yevmiye numarası #${dup.id} numaralı dosyada kayıtlı. Numarayı kontrol edin.` };
      // Denetim farkı faturalanmadan (ERP'ye aktarılmadan) ödeme istenemez.
      if (f.kind === "eksik_beyan" && f.caseId) {
        const [inv] = await tx.execute<{ n: number }>(
          sql`select count(*)::int as n from accruals where case_id = ${f.caseId} and status = 'aktarildi'`,
        );
        if (!inv || Number(inv.n) === 0)
          return { error: "Kira farkı henüz faturalanmadı. Önce Ciro kirası ekranında tahakkuku onaylayıp ERP'ye aktarın, sonra ihtarı gönderin." };
      }
      set.status = "gonderildi";
      set.sentAt = d.date;
      set.notary = d.note;
      body = `Noterden gönderildi: ${d.note}`;
    } else if (d.step === "teblig_edildi") {
      if (!f.sentAt) return { error: "Önce gönderim tarihini girin" };
      if (d.date < f.sentAt) return { error: "Tebliğ tarihi gönderimden önce olamaz" };
      set.status = "teblig_edildi";
      set.servedAt = d.date;
      set.deadline = addDays(d.date, f.noticeDays);
      body = `Muhataba tebliğ edildi. Süre ${f.noticeDays} gün: son gün ${set.deadline.split("-").reverse().join(".")}.${d.note ? ` ${d.note}` : ""}`;
    } else if (d.step === "tahsilat") {
      amount = d.amount ? Number(d.amount) : 0;
      if (amount <= 0) return { error: "Tahsil edilen tutarı girin" };
      const [{ paid }] = await tx.select({ paid: sql<number>`coalesce(sum(${legalEvents.amount}), 0)::float8` }).from(legalEvents).where(sql`${legalEvents.fileId} = ${f.id} and ${legalEvents.kind} = 'tahsilat'`);
      const totals = claimTotals({ items: f.items, interestRate: f.interestRate, status: f.status as LegalStatus }, [{ amount: paid + amount, date: d.date }], d.date);
      body = `Tahsilat: ${amount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}\u00a0₺.${d.note ? ` ${d.note}` : ""}`;
      if (totals.balance <= 0.005) {
        set.status = "odendi";
        set.closedAt = new Date();
        body += " Alacak kapandı.";
      }
    } else if (d.step === "dava" || d.step === "icra" || d.step === "kapandi") {
      if (!d.note || d.note.length < 5) return { error: "Açıklama yazın (mahkeme/icra dairesi, esas no ya da kapanış gerekçesi)" };
      set.status = d.step;
      if (d.step === "kapandi") set.closedAt = new Date();
      body = `${LEGAL_STATUS_INFO[d.step].label}: ${d.note}`;
    } else if (!body) return { error: "Not yazın" };
    await tx.update(legalFiles).set(set).where(eq(legalFiles.id, f.id));
    await tx.insert(legalEvents).values({ fileId: f.id, mallId: f.mallId, kind: d.step === "teblig_edildi" ? "teblig" : d.step === "dava" || d.step === "icra" || d.step === "kapandi" ? "durum" : d.step, body, amount, eventDate: d.date, createdBy: user.id });
    await audit(tx, user, { action: `hukuk.${d.step}`, entity: "legal_files", entityId: f.id, mallId: f.mallId, before: { status: f.status }, after: { status: set.status ?? f.status, date: d.date, amount } });
    revalidatePath(`/hukuki/${f.id}`);
    revalidatePath("/hukuki");
    return { ok: true, message: "Kaydedildi." };
  });
}

