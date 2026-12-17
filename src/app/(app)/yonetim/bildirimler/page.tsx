import Link from "next/link";
import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { todayIstanbul } from "@/lib/dates";
import { formatDateTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { rows } from "@/server/queries/common";
import { getWeeklyDigest } from "@/server/notify/digest";
import { appBaseUrl, missingMonthly } from "@/server/notify/jobs";
import { channelReady, isReservedEmail, mailFrom, whatsappTemplate } from "@/server/notify/channels";
import { dayLabel, digestHeadline, nextReminderDay, reminderParams, reminderText, renderDigestEmail, WHATSAPP_TEMPLATE_TEXT } from "@/domain/notify/messages";
import { periodLabel } from "@/domain/periods";
import { runJobNow, sendMyDigest } from "@/server/actions/notify";
import { ActionForm } from "@/components/forms/action-form";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, type Tone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/callout";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata = { title: "Bildirimler" };

const STATUS: Record<string, { label: string; tone: Tone }> = {
  gonderildi: { label: "Gönderildi", tone: "good" },
  demo: { label: "Demo (gönderilmedi)", tone: "brand" },
  atlandi: { label: "Atlandı", tone: "neutral" },
  hata: { label: "Hata", tone: "critical" },
  bekliyor: { label: "Bekliyor", tone: "warn" },
};
const KIND: Record<string, string> = { haftalik_ozet: "Haftalık özet", beyan_hatirlatma: "Beyan hatırlatması", belge_hatirlatma: "Belge hatırlatması", deneme: "Deneme", destek_talebi: "Destek talebi", destek_yaniti: "Destek yanıtı", sihirbaz_eposta: "Sihirbaz e-postası" };
const CHANNEL: Record<string, string> = { eposta: "E-posta", whatsapp: "WhatsApp", sms: "SMS" };
const STAGE: Record<string, string> = { "3_gun": "3 gün kaldı", son_gun: "Son gün", gecikti: "1 gün gecikti" };

const maskPhone = (p: string) => (p.startsWith("+") ? p.replace(/^(\+\d{5})\d+(\d{2})$/, "$1•••••$2") : p);

async function requestBase() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return undefined;
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
}

export default async function NotificationsPage() {
  const user = await requirePermission("panel.gor");
  const t = await getT();
  const today = todayIstanbul();
  const isAdmin = can(user.role, "kullanici.yonet");

  const [digest, base, data] = await Promise.all([
    getWeeklyDigest(user, today),
    requestBase(),
    withScope(user.scope, async (tx) => {
      const log = await rows<{ id: number; created_at: string; kind: string; channel: string; recipient: string; subject: string | null; body: string; status: string; error: string | null }>(
        tx,
        sql`select id, created_at::text, kind, channel, recipient, subject, body, status, error from notifications
            where mall_id is null or mall_id = any(${`{${user.mallIds.join(",")}}`}::int[]) order by id desc limit 60`,
      );
      const queue = await missingMonthly(tx, today);
      const optIn = await rows<{ tenant_id: number; n: number }>(
        tx,
        sql`select tenant_id, count(*)::int as n from users where org_id = ${user.orgId} and is_active and tenant_id is not null
              and reminder_channel <> 'yok' and phone is not null and reminder_consent_at is not null group by tenant_id`,
      );
      const tenants = await rows<{ total: number; opted: number }>(
        tx,
        sql`select count(*)::int as total, count(*) filter (where reminder_channel <> 'yok' and phone is not null and reminder_consent_at is not null)::int as opted
            from users where org_id = ${user.orgId} and is_active and tenant_id is not null and role in ('kiraci_magaza', 'kiraci_merkez')`,
      );
      return { log, queue: queue.filter((q) => user.mallIds.includes(q.mallId)), optIn: new Map(optIn.map((o) => [o.tenant_id, o.n])), tenants: tenants[0] ?? { total: 0, opted: 0 } };
    }),
  ]);
  const mail = renderDigestEmail(digest, { baseUrl: appBaseUrl(base), settingsUrl: "/hesap" });

  const channels = [
    { name: "E-posta (Resend)", ready: channelReady.eposta(), note: channelReady.eposta() ? t("Gönderen: {f}", { f: mailFrom() }) : t("E-posta hizmeti bağlı değil; kayıtlar yalnız bu ekrana yazılır") },
    { name: "WhatsApp (Meta Cloud API)", ready: channelReady.whatsapp(), note: channelReady.whatsapp() ? t("Şablon: {s}", { s: whatsappTemplate() }) : t("WhatsApp hizmeti bağlı değil; kayıtlar yalnız bu ekrana yazılır") },
    { name: "SMS (iletiMerkezi)", ready: channelReady.sms(), note: channelReady.sms() ? t("Gönderici adı: {s}", { s: process.env.SMS_GONDEREN ?? "" }) : t("SMS hizmeti bağlı değil; kayıtlar yalnız bu ekrana yazılır") },
  ];

  return (
    <>
      <PageHeader title="Bildirimler" description="Haftalık özet e-postası ve kiracıya WhatsApp/SMS beyan hatırlatması" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title="Bu haftanın özeti" description={t("Size gidecek e-postanın önizlemesi: {h}", { h: digestHeadline(digest) })} />
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3 text-[13px]">
              <div className="min-w-0">
                <div className="text-ink-3">{t("Konu")}</div>
                <div className="font-medium text-ink">{mail.subject}</div>
                <div className="mt-1 text-ink-3">
                  {t("Alıcı")}: {user.email}
                  {isReservedEmail(user.email) ? ` · ${t("örnek adres: gerçek gönderim yapılmaz")}` : ""}
                </div>
              </div>
              <ActionForm action={sendMyDigest} submitLabel="Kendime şimdi gönder" variant="secondary" resetOnSuccess={false}>
                <span className="sr-only">{t("Haftalık özet")}</span>
              </ActionForm>
            </div>
            <iframe title={t("E-posta önizlemesi")} srcDoc={mail.html} sandbox="allow-popups allow-popups-to-escape-sandbox" className="h-[620px] w-full rounded-[var(--radius-control)] border border-line bg-white" />
            <p className="text-[12px] text-ink-3">
              {t("Her pazartesi 08:30'da, özeti açık olan AVM personeline gider. Kapatmak için:")}{" "}
              <Link href="/hesap" className="text-brand-600 hover:underline">
                {t("Hesabım")}
              </Link>
            </p>
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Gönderim kanalları" description="Anahtar tanımlanana kadar demo: mesaj gönderilmez, kayda yazılır" />
            <ul className="divide-y divide-line text-[13px]">
              {channels.map((c) => (
                <li key={c.name} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="font-medium text-ink">{c.name}</div>
                    <div className="truncate text-[12px] text-ink-3" title={c.note}>
                      {c.note}
                    </div>
                  </div>
                  <Badge tone={c.ready ? "good" : "brand"}>{c.ready ? t("Bağlı") : t("Demo")}</Badge>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Zamanlama" />
            <CardBody className="space-y-2 text-[13px]">
              <p>
                <span className="font-medium">{t("Haftalık özet")}:</span> {t("her pazartesi 08:30")}
              </p>
              <p>
                <span className="font-medium">{t("Beyan hatırlatması")}:</span> {t("her gün 10:00; son günden 3 gün önce, son gün ve 1 gün gecikince")}
              </p>
              <p className="text-ink-3">{t("{a} / {b} kiracı kullanıcısı hatırlatmayı açtı.", { a: data.tenants.opted, b: data.tenants.total })}</p>
              {isAdmin ? (
                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  <ActionForm action={runJobNow} submitLabel="Özeti şimdi çalıştır" variant="secondary" resetOnSuccess={false}>
                    <input type="hidden" name="is" value="haftalik-ozet" />
                  </ActionForm>
                  <ActionForm action={runJobNow} submitLabel="Hatırlatmaları şimdi çalıştır" variant="secondary" resetOnSuccess={false}>
                    <input type="hidden" name="is" value="hatirlatma" />
                  </ActionForm>
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="WhatsApp şablonu" description="Meta'da Utility kategorisinde, Türkçe onaylatılır" />
            <CardBody className="text-[12.5px]">
              <p className="rounded-[3px] border border-line bg-surface-2 p-2 font-mono text-ink-2">{WHATSAPP_TEMPLATE_TEXT}</p>
              <p className="mt-2 text-ink-3">{t("Şablon adı: {s}. SMS aynı metnin kısa hâlidir ve bilgilendirme iletisidir (İYS izni gerekmez).", { s: whatsappTemplate() })}</p>
            </CardBody>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader title="Beyanı gelmemiş dönemler" description={t("Hatırlatma takvimi ({d} itibarıyla)", { d: dayLabel(today) })} />
        {data.queue.length === 0 ? (
          <EmptyState title="Beyanı gecikmiş ya da son günü yaklaşan dönem yok" />
        ) : (
          <>
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>Dönem</TH>
                    <TH>Son gün</TH>
                    <TH>Sıradaki hatırlatma</TH>
                    <TH numeric>Hatırlatma açık kullanıcı</TH>
                  </tr>
                </THead>
                <tbody>
                  {data.queue.map((q) => {
                    const next = nextReminderDay(q.due, today);
                    return (
                      <TR key={`${q.leaseId}-${q.month}`}>
                        <TD>
                          {q.brand} <span className="text-ink-3">{q.unitCode}</span>
                        </TD>
                        <TD>{periodLabel("aylik", q.month)}</TD>
                        <TD>{dayLabel(q.due)}</TD>
                        <TD>{next ? `${next.day === today ? t("Bugün 10:00") : dayLabel(next.day)} · ${t(STAGE[next.stage])}` : t("Hatırlatma günleri geçti")}</TD>
                        <TD numeric>{data.optIn.get(q.tenantId) ?? 0}</TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
            <p className="border-t border-line px-4 py-2.5 text-[12.5px] text-ink-3">
              {t("Örnek mesaj")}:{" "}
              <span className="text-ink-2">
                {reminderText(
                  reminderParams({ brand: data.queue[0].brand, unitCode: data.queue[0].unitCode, periodLabel: periodLabel("aylik", data.queue[0].month), due: data.queue[0].due, stage: nextReminderDay(data.queue[0].due, today)?.stage ?? "gecikti" }),
                  `${appBaseUrl(base)}/portal/beyan`,
                )}
              </span>
            </p>
          </>
        )}
      </Card>

      <Card className="mt-4">
        <CardHeader title="Gönderim kaydı" description="Son 60 bildirim" />
        {data.log.length === 0 ? (
          <EmptyState title="Henüz bildirim yok" />
        ) : (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Zaman</TH>
                  <TH>Tür</TH>
                  <TH>Kanal</TH>
                  <TH>Alıcı</TH>
                  <TH>İçerik</TH>
                  <TH>Durum</TH>
                </tr>
              </THead>
              <tbody>
                {data.log.map((n) => (
                  <TR key={n.id}>
                    <TD className="whitespace-nowrap">{formatDateTime(n.created_at)}</TD>
                    <TD className="whitespace-nowrap">{t(KIND[n.kind] ?? n.kind)}</TD>
                    <TD>{t(CHANNEL[n.channel] ?? n.channel)}</TD>
                    <TD className="whitespace-nowrap">{n.channel === "eposta" ? n.recipient : maskPhone(n.recipient)}</TD>
                    <TD className="max-w-0 w-full truncate" title={n.body}>
                      {n.subject ?? n.body}
                    </TD>
                    <TD className="whitespace-nowrap">
                      <Badge tone={STATUS[n.status]?.tone ?? "neutral"} title={n.error ?? undefined}>
                        {t(STATUS[n.status]?.label ?? n.status)}
                      </Badge>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>
    </>
  );
}
