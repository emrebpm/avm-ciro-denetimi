import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { can, isTenantRole } from "@/lib/auth/rbac";
import { todayIstanbul } from "@/lib/dates";
import { mallIn, one } from "./common";
import { getOpenDeclarations } from "./portal";
import { defaultPlanYear } from "./audit-plan";
import { getSupportInbox } from "./support";
import type { Tx } from "@/db/scoped";

/** Destek talepleri: denetim ekibine yanıt bekleyenler, talep edene gelen yanıt ve bilgi istekleri. */
async function supportItems(tx: Tx, user: AuthUser, mallIds: number[]): Promise<InboxItem[]> {
  if (!can(user.role, "destek.kullan")) return [];
  const r = await getSupportInbox(tx, user, mallIds);
  const items: InboxItem[] = [];
  if (r.kind === "destek") {
    if (r.waiting)
      items.push({
        key: "destek",
        count: r.waiting,
        label: "Yanıt bekleyen destek talebi",
        hint: r.late ? `${r.late} talepte ilk yanıt süresi aşıldı` : r.mine ? `${r.mine} tanesi size atanmış` : undefined,
        href: "/destek?sekme=bekleyen",
        tone: r.late ? "critical" : "warn",
      });
    return items;
  }
  if (r.info) items.push({ key: "destek-bilgi", count: r.info, label: "Denetim ekibinin bilgi beklediği talep", href: "/destek", tone: "warn" });
  if (r.replies) items.push({ key: "destek-yanit", count: r.replies, label: "Okunmamış destek yanıtı", href: "/destek", tone: "info" });
  return items;
}

/** Üst çubuktaki "Bekleyen işler" listesinin bir satırı: kullanıcının rolüne göre yapması gereken iş. */
export type InboxItem = { key: string; count: number; label: string; hint?: string; href: string; tone: "critical" | "warn" | "info" };

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Rol bazlı iş kutusu (SAP "Benim gelen kutum" benzeri): yalnız kullanıcının işlem yapabileceği kalemler.
 * Sayılar küçük sorgularla alınır; satırın bağlantısı işin yapıldığı sayfaya gider.
 */
export async function getInbox(user: AuthUser, mallIds: number[]): Promise<InboxItem[]> {
  const today = todayIstanbul();
  const soon = addDays(today, 7);
  const role = user.role;
  const items: InboxItem[] = [];

  if (isTenantRole(role)) {
    if (can(role, "talep.yanitla")) {
      const r = await withScope(user.scope, (tx) =>
        one<{ open: number; overdue: number }>(
          tx,
          sql`select count(*)::int as open, count(*) filter (where due_date < ${today})::int as overdue
              from document_requests where status in ('beklemede', 'kismen')`,
        ),
      );
      if (r?.open)
        items.push({
          key: "talep",
          count: r.open,
          label: "Yanıt bekleyen belge talebi",
          hint: r.overdue ? `${r.overdue} talebin son günü geçti` : undefined,
          href: "/portal/talepler",
          tone: r.overdue ? "critical" : "warn",
        });
    }
    if (can(role, "beyan.gir")) {
      const open = await getOpenDeclarations(user);
      const overdue = open.filter((o) => o.due < today).length;
      const dueSoon = open.filter((o) => o.due >= today && o.due <= soon).length;
      if (overdue) items.push({ key: "beyan-gecikti", count: overdue, label: "Son günü geçmiş beyan", href: "/portal/beyan", tone: "critical" });
      if (dueSoon) items.push({ key: "beyan-yakin", count: dueSoon, label: "7 gün içinde verilmesi gereken beyan", href: "/portal/beyan", tone: "warn" });
    }
    items.push(...(await withScope(user.scope, (tx) => supportItems(tx, user, mallIds))));
    return items;
  }

  return withScope(user.scope, async (tx) => {
    if (can(role, "vaka.yonet")) {
      const r = await one<{ mine: number; overdue: number; answered: number }>(
        tx,
        sql`select
              (select count(*) from cases where assigned_to = ${user.id} and status <> 'kapandi' and ${mallIn("mall_id", mallIds)})::int as mine,
              (select count(*) from document_requests where status in ('beklemede', 'kismen') and due_date < ${today} and ${mallIn("mall_id", mallIds)})::int as overdue,
              (select count(*) from document_requests d join cases c on c.id = d.case_id
                where d.status = 'yanitlandi' and c.status = 'belge_istendi' and ${mallIn("d.mall_id", mallIds)})::int as answered`,
      );
      if (r?.answered) items.push({ key: "yanit", count: r.answered, label: "Kiracının yanıtladığı belge talebi", hint: "İnceleyip vakayı ilerletin", href: "/vakalar?durum=acik", tone: "warn" });
      if (r?.overdue) items.push({ key: "talep-gecikti", count: r.overdue, label: "Son günü geçen belge talebi", href: "/vakalar?durum=acik", tone: "critical" });
      if (r?.mine) items.push({ key: "vakam", count: r.mine, label: "Size atanmış açık vaka", href: "/vakalar?durum=acik&sorumlu=ben", tone: "info" });
    }
    if (can(role, "kira.onayla")) {
      const r = await one<{ draft: number; approved: number }>(
        tx,
        sql`select count(*) filter (where status = 'taslak')::int as draft, count(*) filter (where status = 'onaylandi')::int as approved
            from accruals where ${mallIn("mall_id", mallIds)}`,
      );
      if (r?.draft) items.push({ key: "tahakkuk", count: r.draft, label: "Onay bekleyen ciro kirası tahakkuku", href: "/ciro-kirasi", tone: "warn" });
      if (r?.approved) items.push({ key: "erp", count: r.approved, label: "ERP'ye aktarılmayı bekleyen tahakkuk", href: "/ciro-kirasi", tone: "info" });
    }
    if (can(role, "duzeltme.onayla")) {
      const r = await one<{ n: number }>(tx, sql`select count(*)::int as n from correction_requests where status = 'beklemede' and ${mallIn("mall_id", mallIds)}`);
      if (r?.n) items.push({ key: "duzeltme", count: r.n, label: "Onay bekleyen beyan düzeltmesi", href: "/beyanlar?sekme=duzeltme", tone: "warn" });
    }
    if (can(role, "hukuk.yonet")) {
      const r = await one<{ draft: number; due: number }>(
        tx,
        sql`select count(*) filter (where status = 'taslak')::int as draft,
                   count(*) filter (where status in ('gonderildi', 'teblig_edildi') and deadline is not null and deadline <= ${soon})::int as due
            from legal_files where ${mallIn("mall_id", mallIds)}`,
      );
      if (r?.due) items.push({ key: "hukuk-sure", count: r.due, label: "Süresi dolan ya da 7 gün içinde dolacak ihtar", href: "/hukuki", tone: "critical" });
      if (r?.draft) items.push({ key: "hukuk-taslak", count: r.draft, label: "Gönderilmemiş ihtarname taslağı", href: "/hukuki", tone: "info" });
    }
    if (can(role, "plan.onayla")) {
      // Plan yılı Kasım'dan itibaren gelecek yıl: onaylı planı olmayan AVM sayısı.
      const year = defaultPlanYear(today);
      const r = await one<{ n: number }>(
        tx,
        sql`select count(*)::int as n from malls m
            where ${mallIn("m.id", mallIds)} and not exists (select 1 from audit_plans p where p.mall_id = m.id and p.year = ${year} and p.status = 'onayli')`,
      );
      if (r?.n) items.push({ key: "plan", count: r.n, label: "Onay bekleyen denetim planı", hint: `${year} · AVM başına bir plan`, href: `/denetim-plani?yil=${year}`, tone: "warn" });
    }
    if (can(role, "plan.onayla") && !can(role, "plan.yonet")) {
      const r = await one<{ n: number }>(tx, sql`select count(*)::int as n from cases where status = 'karar' and ${mallIn("mall_id", mallIds)}`);
      if (r?.n) items.push({ key: "karar", count: r.n, label: "Karar aşamasındaki vaka", href: "/vakalar?durum=acik", tone: "info" });
    }
    if (can(role, "sihirbaz.onayla")) {
      // Sihirbazın hazırladığı e-posta taslakları: onaya sunulan ya da gönderilemeyen.
      const r = await one<{ pending: number; failed: number }>(
        tx,
        sql`select count(*) filter (where status = 'onay_bekliyor')::int as pending, count(*) filter (where status = 'hata')::int as failed
            from ai_drafts where mall_ids && ${sql.raw(`array[${mallIds.map(Number).join(",") || "0"}]::int[]`)}`,
      );
      if (r?.failed) items.push({ key: "eposta-hata", count: r.failed, label: "Gönderilemeyen e-posta", href: "/sihirbaz?adim=onay", tone: "critical" });
      if (r?.pending) items.push({ key: "eposta-onay", count: r.pending, label: "Onay bekleyen e-posta taslağı", hint: "Sihirbaz: gönderim ve onay", href: "/sihirbaz?adim=onay", tone: "warn" });
    }
    items.push(...(await supportItems(tx, user, mallIds)));
    const order = { critical: 0, warn: 1, info: 2 } as const;
    return items.sort((a, b) => order[a.tone] - order[b.tone]);
  });
}
