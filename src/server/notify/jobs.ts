import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { appDb } from "@/db/client";
import { notifications, users } from "@/db/schema";
import { withScope, type DataScope, type Tx } from "@/db/scoped";
import { userForJob, type AuthUser } from "@/lib/auth/session";
import { can, isTenantRole, type Role } from "@/lib/auth/rbac";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import { isoWeekKey, reminderParams, reminderStage, reminderText, renderDigestEmail, type ReminderStage } from "@/domain/notify/messages";
import { periodDueDate, periodLabel } from "@/domain/periods";
import { channelReady, sendEmail, sendSms, sendWhatsApp, type Channel, type SendResult } from "./channels";
import { getWeeklyDigest } from "./digest";

/** E-postadaki bağlantıların kök adresi: APP_URL, yoksa Railway'in verdiği alan adı. */
export function appBaseUrl(fallback?: string): string {
  const u = process.env.APP_URL?.trim();
  if (u) return u.replace(/\/$/, "");
  if (fallback) return fallback.replace(/\/$/, "");
  const r = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  return r ? `https://${r}` : "http://localhost:3000";
}

type NewNote = typeof notifications.$inferInsert;

/** Kaydı açar; aynı dedupe_key daha önce kullanıldıysa null (yinelenen gönderim yok). */
async function open(tx: Tx, row: NewNote): Promise<number | null> {
  const [r] = await tx.insert(notifications).values(row).onConflictDoNothing({ target: notifications.dedupeKey }).returning({ id: notifications.id });
  return r?.id ?? null;
}
async function close(tx: Tx, id: number, res: SendResult, channel?: Channel) {
  await tx
    .update(notifications)
    .set({ status: res.status, providerId: res.providerId ?? null, error: res.error ?? null, sentAt: res.status === "gonderildi" ? new Date() : null, ...(channel ? { channel } : {}) })
    .where(eq(notifications.id, id));
}

export type JobSummary = { total: number; byStatus: Record<string, number>; skippedDuplicates: number };
const summary = (): JobSummary => ({ total: 0, byStatus: {}, skippedDuplicates: 0 });
const count = (s: JobSummary, status: string) => {
  s.total++;
  s.byStatus[status] = (s.byStatus[status] ?? 0) + 1;
};

/* ------------------------------------------------------------------ */
/* Haftalık özet                                                       */
/* ------------------------------------------------------------------ */

export async function sendDigestTo(user: AuthUser, opts: { kind: "haftalik_ozet" | "deneme"; dedupeKey: string; baseUrl?: string; createdBy?: number; today?: string }) {
  const digest = await getWeeklyDigest(user, opts.today);
  const mail = renderDigestEmail(digest, { baseUrl: appBaseUrl(opts.baseUrl), settingsUrl: "/hesap" });
  const id = await withScope(user.scope, (tx) =>
    open(tx, { orgId: user.orgId, userId: user.id, kind: opts.kind, channel: "eposta", recipient: user.email, subject: mail.subject, body: mail.text, dedupeKey: opts.dedupeKey, createdBy: opts.createdBy ?? null }),
  );
  if (!id) return { status: "yinelenen" as const };
  const res = await sendEmail({ to: user.email, ...mail });
  await withScope(user.scope, (tx) => close(tx, id, res));
  return res;
}

const STAFF_ROLES = (r: Role) => !isTenantRole(r) && (can(r, "panel.gor") || can(r, "denetim.gor"));

/** Pazartesi sabahı: özeti açık olan tüm AVM personeline. Aynı hafta ikinci kez çalışırsa kimseye yinelenmez. */
export async function runWeeklyDigest(today = todayIstanbul()): Promise<JobSummary> {
  const s = summary();
  const list = await appDb
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.isActive, true), eq(users.weeklyDigest, true), isNull(users.tenantId)));
  const week = isoWeekKey(today);
  for (const u of list) {
    if (!STAFF_ROLES(u.role as Role)) continue;
    const user = await userForJob(u.id);
    if (!user) continue;
    try {
      const r = await sendDigestTo(user, { kind: "haftalik_ozet", dedupeKey: `ozet:${u.id}:${week}`, today });
      if (r.status === "yinelenen") s.skippedDuplicates++;
      else count(s, r.status);
    } catch (e) {
      console.error("[haftalik-ozet]", u.id, e);
      count(s, "hata");
    }
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Kiracıya beyan hatırlatması (WhatsApp, yoksa SMS)                   */
/* ------------------------------------------------------------------ */

type Recipient = { id: number; phone: string; channel: "whatsapp" | "sms" };

/** Kanal seçimi: kullanıcının tercihi; WhatsApp kurulu değilse ya da hata verirse SMS (kuruluysa). */
async function deliver(to: Recipient, params: string[], text: string): Promise<{ res: SendResult; channel: Channel }> {
  if (to.channel === "whatsapp" && (channelReady.whatsapp() || !channelReady.sms())) {
    const res = await sendWhatsApp({ to: to.phone, params });
    if (res.status !== "hata" || !channelReady.sms()) return { res, channel: "whatsapp" };
  }
  return { res: await sendSms({ to: to.phone, text }), channel: "sms" };
}

async function orgScope(orgId: number): Promise<DataScope | null> {
  const res = await appDb.execute<{ ids: number[] }>(sql`select app.org_mall_ids(${orgId}) as ids`);
  const mallIds = res[0]?.ids ?? [];
  return mallIds.length ? { orgId, userId: null, mallIds, tenantIds: "*", unitIds: "*" } : null;
}

export type DueReminder = { leaseId: number; tenantId: number; mallId: number; unitId: number; unitCode: string; brand: string; month: string; due: string; stage: ReminderStage | null };

/** Son iki ayın beyanı gelmemiş aylık dönemleri; stage bugünkü hatırlatma aşaması (3 gün kala, son gün, 1 gün gecikmiş) ya da null. */
export async function missingMonthly(tx: Tx, today: string): Promise<DueReminder[]> {
  const thisMonth = `${today.slice(0, 7)}-01`;
  const months = [addMonths(thisMonth, -1), addMonths(thisMonth, -2)];
  const out: DueReminder[] = [];
  for (const month of months) {
    const list = (await tx.execute(
      sql`select l.id as lease_id, l.tenant_id, l.mall_id, l.unit_id, u.code as unit_code, b.name as brand, l.declaration_due_day as due_day
          from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id
          where l.start_date <= (${month}::date + interval '1 month' - interval '1 day') and l.end_date >= ${month}
            and not exists (select 1 from declarations d where d.lease_id = l.id and d.is_current and d.period_type = 'aylik' and d.period_start = ${month})`,
    )) as unknown as { lease_id: number; tenant_id: number; mall_id: number; unit_id: number; unit_code: string; brand: string; due_day: number | null }[];
    for (const r of list) {
      const due = periodDueDate("aylik", month, r.due_day ?? 10);
      if (due > addDays(today, 10)) continue;
      const stage = reminderStage(due, today);
      out.push({ leaseId: r.lease_id, tenantId: r.tenant_id, mallId: r.mall_id, unitId: r.unit_id, unitCode: r.unit_code, brand: r.brand, month, due, stage });
    }
  }
  return out;
}

export async function runReminders(today = todayIstanbul()): Promise<JobSummary> {
  const s = summary();
  const portal = `${appBaseUrl()}/portal/beyan`;
  const orgs = await appDb.execute<{ id: number }>(sql`select id from organizations order by id`);
  for (const { id: orgId } of orgs) {
    const scope = await orgScope(orgId);
    if (!scope) continue;
    const due = (await withScope(scope, (tx) => missingMonthly(tx, today))).filter((d) => d.stage);
    if (!due.length) continue;
    const tenantIds = [...new Set(due.map((d) => d.tenantId))];
    const people = await appDb
      .select({ id: users.id, tenantId: users.tenantId, unitIds: users.unitIds, phone: users.phone, channel: users.reminderChannel, consent: users.reminderConsentAt, role: users.role })
      .from(users)
      .where(and(eq(users.orgId, orgId), eq(users.isActive, true), inArray(users.tenantId, tenantIds)));
    for (const d of due) {
      const params = reminderParams({ brand: d.brand, unitCode: d.unitCode, periodLabel: periodLabel("aylik", d.month), due: d.due, stage: d.stage! });
      const text = reminderText(params, portal);
      for (const p of people) {
        if (p.tenantId !== d.tenantId || !p.phone || !p.consent || (p.channel !== "whatsapp" && p.channel !== "sms")) continue;
        if (!can(p.role as Role, "beyan.gir")) continue;
        if (p.role === "kiraci_magaza" && !(p.unitIds ?? []).includes(d.unitId)) continue;
        const to: Recipient = { id: p.id, phone: p.phone, channel: p.channel };
        const id = await withScope(scope, (tx) =>
          open(tx, { orgId, mallId: d.mallId, tenantId: d.tenantId, userId: p.id, kind: "beyan_hatirlatma", channel: to.channel, recipient: p.phone!, body: text, dedupeKey: `beyan:${d.leaseId}:${d.month}:${d.stage}:${p.id}` }),
        );
        if (!id) {
          s.skippedDuplicates++;
          continue;
        }
        const { res, channel } = await deliver(to, params, text);
        await withScope(scope, (tx) => close(tx, id, res, channel));
        count(s, res.status);
      }
    }
  }
  return s;
}

/** Kiracı kullanıcısının kendi telefonuna deneme mesajı ("Bana deneme gönder"). */
export async function sendTestReminder(user: AuthUser, phone: string, channel: "whatsapp" | "sms") {
  const params = reminderParams({ brand: "Deneme", unitCode: "", periodLabel: "örnek dönem", due: todayIstanbul(), stage: "3_gun" });
  params[0] = "Deneme mağazası";
  const text = reminderText(params, `${appBaseUrl()}/portal/beyan`);
  const id = await withScope(user.scope, (tx) =>
    open(tx, { orgId: user.orgId, tenantId: user.tenantId, userId: user.id, kind: "deneme", channel, recipient: phone, body: text, dedupeKey: `deneme:${user.id}:${Date.now()}`, createdBy: user.id }),
  );
  if (!id) return { status: "hata" as const, error: "Kayıt açılamadı" };
  const { res, channel: used } = await deliver({ id: user.id, phone, channel }, params, text);
  await withScope(user.scope, (tx) => close(tx, id, res, used));
  return { ...res, channel: used };
}
