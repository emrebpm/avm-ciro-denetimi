import { requireUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { getUserMalls } from "@/server/context";
import { sql } from "drizzle-orm";
import { appDb } from "@/db/client";
import { formatDateTime } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PasswordForm } from "@/components/forms/password-form";
import { ActionForm } from "@/components/forms/action-form";
import { DigestField, ReminderFields } from "@/components/forms/notify-fields";
import { getT } from "@/lib/i18n/server";
import { can, isTenantRole } from "@/lib/auth/rbac";
import { formatPhone } from "@/domain/notify/messages";
import { sendMyTestReminder, updateNotifyPrefs } from "@/server/actions/notify";
import Link from "next/link";
import { isDemoMode } from "@/lib/demo";
import { DemoLockNote } from "@/components/ui/demo-lock-note";

export const metadata = { title: "Hesabım" };

/** Son giriş ve açık oturum sayısı (yalnız oturumdaki kullanıcının kendisi için). */
async function accountInfo(userId: number) {
  const [r] = await appDb.execute<{ last_login_at: string | null; sessions: number; weekly_digest: boolean; phone: string | null; reminder_channel: string; reminder_consent_at: string | null }>(
    sql`select u.last_login_at, (select count(*)::int from sessions s where s.user_id = u.id and s.expires_at > now()) as sessions,
               u.weekly_digest, u.phone, u.reminder_channel, u.reminder_consent_at
        from users u where u.id = ${userId}`,
  );
  return r;
}

export default async function AccountPage() {
  const user = await requireUser();
  const [malls, info] = await Promise.all([getUserMalls(user), accountInfo(user.id)]);
  const rows: [string, string][] = [
    ["Ad soyad", user.name],
    ["E-posta", user.email],
    ["Unvan", user.title ?? "—"],
    ["Rol", ROLE_LABELS[user.role]],
    ["AVM'ler", malls.map((m) => m.name).join(", ")],
    ["Son giriş", formatDateTime(info?.last_login_at ?? null)],
    ["Açık oturum", String(info?.sessions ?? 1)],
  ];
  return (
    <>
      <PageHeader title="Hesabım" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Hesap bilgileri" description="Değişiklik için sistem yöneticinize başvurun" />
          <CardBody>
            <dl className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-[13px]">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Şifre değiştir" description="Size verilen geçici şifreyi ilk girişte değiştirin" />
          <CardBody>{isDemoMode() ? <DemoLockNote /> : <PasswordForm />}</CardBody>
        </Card>
        <NotifyCard role={user.role} info={info} />
      </div>
    </>
  );
}

/** Bildirim tercihleri: AVM personeli için haftalık özet, kiracı için WhatsApp/SMS beyan hatırlatması. */
async function NotifyCard({ role, info }: { role: Parameters<typeof can>[0]; info?: { weekly_digest: boolean; phone: string | null; reminder_channel: string; reminder_consent_at: string | null } }) {
  const t = await getT();
  if (!isTenantRole(role)) {
    if (!can(role, "panel.gor")) return null;
    return (
      <Card>
        <CardHeader title="Bildirimler" description="Haftalık özet e-postası" />
        <CardBody>
          <ActionForm action={updateNotifyPrefs} submitLabel="Kaydet" resetOnSuccess={false}>
            <DigestField initial={info?.weekly_digest ?? true} />
            <p className="text-[12.5px]">
              <Link href="/yonetim/bildirimler" className="text-brand-600 underline-offset-2 hover:underline">
                {t("Bu haftanın özetini önizle")}
              </Link>
            </p>
          </ActionForm>
        </CardBody>
      </Card>
    );
  }
  if (!can(role, "beyan.gir")) return null;
  const channel = info?.reminder_channel ?? "yok";
  return (
    <Card>
      <CardHeader title="Beyan hatırlatması" description="WhatsApp ya da SMS ile" />
      <CardBody className="space-y-4">
        {isDemoMode() ? (
          <>
            <p className="text-[13px] text-ink-2">{t("Aylık beyanın son gününden 3 gün önce, son gün ve süre geçince, beyan henüz girilmemişse kısa bir hatırlatma gönderilir.")}</p>
            <DemoLockNote text="Demoda telefon numarası kaydedilmez; hatırlatma kanalını pilot ortamında seçersiniz." />
          </>
        ) : (
          <ActionForm action={updateNotifyPrefs} submitLabel="Kaydet" resetOnSuccess={false}>
            <p className="text-[13px] text-ink-2">{t("Aylık beyanın son gününden 3 gün önce, son gün ve süre geçince, beyan henüz girilmemişse kısa bir hatırlatma gönderilir.")}</p>
            <ReminderFields phone={info?.phone ? formatPhone(info.phone) : ""} channel={channel} consent={Boolean(info?.reminder_consent_at)} />
          </ActionForm>
        )}
        {channel !== "yok" && info?.phone ? (
          <ActionForm action={sendMyTestReminder} submitLabel="Bana deneme mesajı gönder" variant="secondary" resetOnSuccess={false}>
            <span className="sr-only">{t("Deneme mesajı")}</span>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}
