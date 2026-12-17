"use server";

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { users } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission, requireUser } from "@/lib/auth/session";
import { isTenantRole } from "@/lib/auth/rbac";
import { formatPhone, normalizePhone } from "@/domain/notify/messages";
import { audit } from "@/server/audit";
import { isDemoMode } from "@/lib/demo";
import { runReminders, runWeeklyDigest, sendDigestTo, sendTestReminder, type JobSummary } from "@/server/notify/jobs";

export type NotifyState = { ok?: boolean; error?: string; message?: string; vars?: Record<string, string | number> };

/** Bu isteğin kök adresi (önizleme ve "kendime gönder" bağlantıları için). */
async function requestBase(): Promise<string | undefined> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return undefined;
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Hesabım > Bildirimler: AVM personeli haftalık özeti açar/kapatır; kiracı telefon ve hatırlatma kanalını seçer. */
export async function updateNotifyPrefs(_p: NotifyState, fd: FormData): Promise<NotifyState> {
  const user = await requireUser();
  const [cur] = await withScope(user.scope, (tx) =>
    tx.select({ weeklyDigest: users.weeklyDigest, phone: users.phone, channel: users.reminderChannel, consent: users.reminderConsentAt }).from(users).where(eq(users.id, user.id)).limit(1),
  );
  if (!cur) return { error: "Kullanıcı bulunamadı" };

  if (!isTenantRole(user.role)) {
    const weeklyDigest = fd.get("haftalikOzet") === "on";
    await withScope(user.scope, async (tx) => {
      await tx.update(users).set({ weeklyDigest }).where(eq(users.id, user.id));
      await audit(tx, user, { action: "kullanici.bildirim", entity: "users", entityId: user.id, before: { haftalikOzet: cur.weeklyDigest }, after: { haftalikOzet: weeklyDigest } });
    });
    revalidatePath("/hesap");
    return { ok: true, message: weeklyDigest ? "Haftalık özet açık: her pazartesi 08:30'da gelir." : "Haftalık özet kapatıldı." };
  }

  // Demo kiracı hesabı bütün ziyaretçilerde ortak: girilen telefon numarası ötekilere görünürdü.
  if (isDemoMode()) return { error: "Demoda telefon numarası kaydedilmez; hatırlatma kanalını pilot ortamında seçersiniz." };
  const channel = String(fd.get("kanal") ?? "yok");
  if (!["yok", "whatsapp", "sms"].includes(channel)) return { error: "Geçersiz kanal" };
  const rawPhone = String(fd.get("telefon") ?? "").trim();
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !phone) return { error: "Cep telefonu 05xx xxx xx xx biçiminde olmalı" };
  if (channel !== "yok" && !phone) return { error: "Hatırlatma için cep telefonu gerekli" };
  if (channel !== "yok" && fd.get("onay") !== "on") return { error: "Hatırlatma için onay kutusunu işaretleyin" };
  const consentAt = channel === "yok" ? null : (cur.consent ?? new Date());
  await withScope(user.scope, async (tx) => {
    await tx.update(users).set({ phone, reminderChannel: channel, reminderConsentAt: consentAt }).where(eq(users.id, user.id));
    await audit(tx, user, {
      action: "kullanici.bildirim",
      entity: "users",
      entityId: user.id,
      before: { kanal: cur.channel, telefon: cur.phone, onay: cur.consent },
      after: { kanal: channel, telefon: phone, onay: consentAt },
    });
  });
  revalidatePath("/hesap");
  if (channel === "yok") return { ok: true, message: "Beyan hatırlatması kapalı." };
  return {
    ok: true,
    message: "Beyan hatırlatması açık: son günden 3 gün önce, son gün ve süre geçince {kanal} ile {tel} numarasına gelir.",
    vars: { kanal: channel === "whatsapp" ? "WhatsApp" : "SMS", tel: formatPhone(phone!) },
  };
}

const statusMessage = (status: string, error?: string): NotifyState => {
  if (status === "gonderildi") return { ok: true, message: "Gönderildi." };
  if (status === "demo") return { ok: true, message: "Gönderim servisi henüz bağlı değil (demo): mesaj gönderilmedi, Bildirimler ekranındaki kayda yazıldı." };
  if (status === "atlandi" && error === "Örnek (demo) adres") return { error: "Örnek (demo) adrese e-posta gönderilmez; gidecek e-posta yandaki önizlemenin aynısıdır." };
  if (status === "atlandi") return { error: "Gönderilmedi: {e}", vars: { e: error ?? "" } };
  return { error: "Gönderilemedi: {e}", vars: { e: error ?? "" } };
};

/** Haftalık özeti şimdi kendi e-postama gönder. */
export async function sendMyDigest(): Promise<NotifyState> {
  const user = await requirePermission("panel.gor");
  const r = await sendDigestTo(user, { kind: "deneme", dedupeKey: `deneme-ozet:${user.id}:${Date.now()}`, baseUrl: await requestBase(), createdBy: user.id });
  revalidatePath("/yonetim/bildirimler");
  if (r.status === "yinelenen") return { error: "Biraz önce gönderildi" };
  const m = statusMessage(r.status, "error" in r ? r.error : undefined);
  return m.ok && r.status === "gonderildi" ? { ok: true, message: "Özet {e} adresine gönderildi.", vars: { e: user.email } } : m;
}

/** Kiracı: kayıtlı telefonuma deneme hatırlatması gönder. */
export async function sendMyTestReminder(): Promise<NotifyState> {
  const user = await requirePermission("beyan.gir");
  const [u] = await withScope(user.scope, (tx) => tx.select({ phone: users.phone, channel: users.reminderChannel }).from(users).where(eq(users.id, user.id)).limit(1));
  if (!u?.phone || (u.channel !== "whatsapp" && u.channel !== "sms")) return { error: "Önce telefonu ve kanalı kaydedin" };
  const r = await sendTestReminder(user, u.phone, u.channel);
  return statusMessage(r.status, r.error);
}

const STATUS_TEXT: Record<string, string> = { gonderildi: "gönderildi", demo: "demo, gönderilmedi", atlandi: "atlandı (örnek adres ya da geçersiz numara)", hata: "hata" };
const jobText = (s: JobSummary) =>
  Object.entries(s.byStatus)
    .map(([k, v]) => `${STATUS_TEXT[k] ?? k}: ${v}`)
    .join(", ") || "—";

/** Yönetici: zamanlanmış işi beklemeden çalıştır. Aynı hafta/gün daha önce gönderilenler yinelenmez. */
export async function runJobNow(_p: NotifyState, fd: FormData): Promise<NotifyState> {
  const user = await requirePermission("kullanici.yonet");
  const job = fd.get("is");
  const s = job === "haftalik-ozet" ? await runWeeklyDigest() : job === "hatirlatma" ? await runReminders() : null;
  if (!s) return { error: "Bilinmeyen iş" };
  await withScope(user.scope, (tx) => audit(tx, user, { action: "bildirim.calistir", entity: "notifications", after: { is: job, ...s } }));
  revalidatePath("/yonetim/bildirimler");
  return { ok: true, message: "{n} bildirim işlendi ({d}); daha önce gönderildiği için atlanan: {s}.", vars: { n: s.total, d: jobText(s), s: s.skippedDuplicates } };
}
