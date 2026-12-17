import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import { formatMonth, formatTL } from "@/lib/format";
import type { DigestItem, WeeklyDigest } from "@/domain/notify/messages";
import { periodDueDate } from "@/domain/periods";
import { latestRun, mallIn, one, rows } from "@/server/queries/common";

const names = (list: { brand: string }[], total: number) => {
  const shown = [...new Set(list.map((r) => r.brand))].slice(0, 3);
  if (!shown.length) return undefined;
  return total > shown.length ? `${shown.join(", ")} ve ${total - shown.length} kiracı daha` : shown.join(", ");
};

/**
 * Kullanıcının yetkisine ve AVM'lerine göre haftalık özet: son 7 gün (dün dahil).
 * Veri yoksa (boş pilot veritabanı) boş özet döner.
 */
export async function getWeeklyDigest(user: AuthUser, today = todayIstanbul()): Promise<WeeklyDigest> {
  const to = addDays(today, -1);
  const from = addDays(today, -7);
  const mallIds = user.mallIds;
  return withScope(user.scope, async (tx) => {
    const items: DigestItem[] = [];
    const malls = await rows<{ name: string }>(tx, sql`select name from malls where ${mallIn("id", mallIds)} order by id`);
    const run = await latestRun(tx, user.orgId);
    let risky = 0;
    let missing = 0;

    if (run && can(user.role, "denetim.gor")) {
      const top = await rows<{ brand: string; n: number }>(
        tx,
        sql`select b.name as brand, count(*) over ()::int as n
            from risk_scores r join leases l on l.id = r.lease_id join brands b on b.id = l.brand_id
            where r.run_id = ${run.id} and r.month = ${run.toMonth} and r.probability >= 60 and ${mallIn("r.mall_id", mallIds)}
            order by r.priority desc, r.probability desc limit 3`,
      );
      risky = top[0]?.n ?? 0;
      if (risky) items.push({ key: "riskli", count: risky, title: "{n} kiracı yüksek riskte", detail: `${formatMonth(run.toMonth)}: ${names(top, risky)}`, href: "/denetim", tone: "kritik" });

      const certain = await one<{ n: number }>(
        tx,
        sql`select count(distinct f.unit_id)::int as n from findings f
            where f.run_id = ${run.id} and f.certainty = 'kesin' and not f.suppressed and ${mallIn("f.mall_id", mallIds)}
              and not exists (select 1 from cases c where c.lease_id = f.lease_id and f.month between c.month and coalesce(c.month_to, c.month))`,
      );
      if (certain?.n) items.push({ key: "kesin", count: certain.n, title: "{n} mağazada vakası açılmamış kesin bulgu", detail: "Beyan ile belge ya da sözleşme arasında kesin fark", href: "/denetim", tone: "kritik" });
    }

    if (can(user.role, "beyan.takip")) {
      // Son günü geçmiş en yakın aylık dönem.
      let month = addMonths(today.slice(0, 7) + "-01", -1);
      if (periodDueDate("aylik", month) >= today) month = addMonths(month, -1);
      const miss = await rows<{ brand: string; n: number }>(
        tx,
        sql`select b.name as brand, count(*) over ()::int as n
            from leases l join brands b on b.id = l.brand_id
            where l.start_date <= (${month}::date + interval '1 month' - interval '1 day') and l.end_date >= ${month} and ${mallIn("l.mall_id", mallIds)}
              and not exists (select 1 from declarations d where d.lease_id = l.id and d.is_current and d.period_type = 'aylik' and d.period_start = ${month})
            order by b.name limit 3`,
      );
      missing = miss[0]?.n ?? 0;
      if (missing) items.push({ key: "eksik", count: missing, title: "{n} beyan eksik", detail: `${formatMonth(month)} aylık beyanı: ${names(miss, missing)}`, href: "/beyanlar", tone: "uyari" });

      const late = await one<{ n: number }>(
        tx,
        sql`select count(*)::int as n from declarations where is_current and is_late and submitted_at >= ${from}::date and submitted_at < (${to}::date + 1) and ${mallIn("mall_id", mallIds)}`,
      );
      if (late?.n) items.push({ key: "gec", count: late.n, title: "Bu hafta {n} beyan geç geldi", href: "/beyanlar", tone: "bilgi" });
    }

    if (can(user.role, "duzeltme.onayla")) {
      const corr = await one<{ n: number }>(tx, sql`select count(*)::int as n from correction_requests where status = 'beklemede' and ${mallIn("mall_id", mallIds)}`);
      if (corr?.n) items.push({ key: "duzeltme", count: corr.n, title: "{n} düzeltme talebi onay bekliyor", href: "/beyanlar?sekme=duzeltme", tone: "uyari" });
    }

    if (can(user.role, "denetim.gor")) {
      const docs = await rows<{ brand: string; n: number }>(
        tx,
        sql`select b.name as brand, count(*) over ()::int as n
            from document_requests r join leases l on l.unit_id = r.unit_id and ${today}::date between l.start_date and l.end_date join brands b on b.id = l.brand_id
            where r.status in ('beklemede', 'kismen') and r.due_date < ${today} and ${mallIn("r.mall_id", mallIds)}
            order by r.due_date limit 3`,
      );
      const nDocs = docs[0]?.n ?? 0;
      if (nDocs) items.push({ key: "belge", count: nDocs, title: "{n} belge talebinin süresi geçti", detail: names(docs, nDocs), href: "/vakalar", tone: "uyari" });

      const cs = await one<{ open: number; mine: number; opened: number; closed: number }>(
        tx,
        sql`select count(*) filter (where status <> 'kapandi')::int as open,
                   count(*) filter (where status <> 'kapandi' and assigned_to = ${user.id})::int as mine,
                   count(*) filter (where opened_at >= ${from}::date and opened_at < (${to}::date + 1))::int as opened,
                   count(*) filter (where closed_at >= ${from}::date and closed_at < (${to}::date + 1))::int as closed
            from cases where ${mallIn("mall_id", mallIds)}`,
      );
      if (cs?.mine) items.push({ key: "vakam", count: cs.mine, title: "Size atanmış {n} açık vaka", href: "/vakalar", tone: "bilgi" });
      else if (cs?.open) items.push({ key: "vaka", count: cs.open, title: "{n} açık vaka", detail: cs.opened || cs.closed ? `Bu hafta ${cs.opened} açıldı, ${cs.closed} kapandı` : undefined, href: "/vakalar", tone: "bilgi" });
    }

    let kpi: WeeklyDigest["kpi"] = null;
    if (can(user.role, "panel.gor")) {
      const m = run?.toMonth ?? addMonths(today.slice(0, 7) + "-01", -1);
      const k = await one<{ cur: number; ly: number }>(
        tx,
        sql`select coalesce(sum(net) filter (where period_start = ${m}), 0)::float8 as cur, coalesce(sum(net) filter (where period_start = ${addMonths(m, -12)}), 0)::float8 as ly
            from declarations where is_current and period_type = 'aylik' and period_start in (${m}, ${addMonths(m, -12)}) and ${mallIn("mall_id", mallIds)}`,
      );
      if (k?.cur) {
        const yoy = k.ly ? (k.cur / k.ly - 1) * 100 : null;
        kpi = { label: `${formatMonth(m)} net ciro`, value: formatTL(k.cur), note: yoy == null ? undefined : `geçen yıla göre ${yoy >= 0 ? "+" : "−"}%${Math.abs(yoy).toFixed(1).replace(".", ",")}` };
      }
    }

    return { userName: user.name, malls: malls.map((m) => m.name), from, to, risky, missing, items, kpi };
  });
}
