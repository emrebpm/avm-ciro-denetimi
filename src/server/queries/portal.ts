import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import { one, rows } from "./common";

export type PortalUnit = { unit_id: number; unit_code: string; brand: string; mall: string; mall_id: number; lease_id: number; deadline: number; net_m2: number };

/** Kiracının (veya mağaza kullanıcısının) yetkili olduğu aktif birimler. RLS kapsamı otomatik uygular. */
export async function getPortalUnits(user: AuthUser) {
  const today = todayIstanbul();
  return withScope(user.scope, (tx) =>
    rows<PortalUnit>(
      tx,
      sql`select u.id as unit_id, u.code as unit_code, b.name as brand, m.name as mall, m.id as mall_id, l.id as lease_id, l.reporting_deadline_hour as deadline, u.net_m2
          from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
          where l.start_date <= ${today} and l.end_date >= ${addDays(today, -1)} order by m.id, u.code`,
    ),
  );
}

export async function getPortalSummary(user: AuthUser) {
  const today = todayIstanbul();
  const yesterday = addDays(today, -1);
  const mFrom = `${today.slice(0, 7)}-01`;
  const lastMonth = addMonths(mFrom, -1);
  return withScope(user.scope, async (tx) => {
    const units = await rows<PortalUnit & { y_status: string | null; mtd: number; mtd_ly: number; last_month: number; missing_30: number }>(
      tx,
      sql`select u.id as unit_id, u.code as unit_code, b.name as brand, m.name as mall, m.id as mall_id, l.id as lease_id, l.reporting_deadline_hour as deadline, u.net_m2,
                 (select case when is_late then 'gec' else 'zamaninda' end from daily_sales d where d.unit_id = u.id and d.is_current and d.business_date = ${yesterday}) as y_status,
                 coalesce((select sum(net) from daily_sales d where d.unit_id = u.id and d.is_current and d.business_date between ${mFrom} and ${yesterday}),0)::float8 as mtd,
                 coalesce((select sum(net) from daily_sales d where d.unit_id = u.id and d.is_current and d.business_date between ${addDays(mFrom, -364)} and ${addDays(yesterday, -364)}),0)::float8 as mtd_ly,
                 coalesce((select sum(net) from daily_sales d where d.unit_id = u.id and d.is_current and d.business_date between ${lastMonth} and ${addDays(mFrom, -1)}),0)::float8 as last_month,
                 (select count(*) from generate_series(greatest(${addDays(yesterday, -29)}::date, l.start_date), ${yesterday}::date, '1 day') g(d)
                   where not exists (select 1 from daily_sales d where d.unit_id = u.id and d.is_current and d.business_date = g.d::date))::int as missing_30
          from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
          where l.start_date <= ${today} and l.end_date >= ${yesterday} order by m.id, u.code`,
    );
    const requests = await one<{ n: number }>(tx, sql`select count(*)::int as n from document_requests where status = 'beklemede'`);
    const corrections = await one<{ n: number }>(tx, sql`select count(*)::int as n from correction_requests where status = 'beklemede'`);
    const lateRate = await one<{ late: number; total: number }>(
      tx,
      sql`select count(*) filter (where is_late)::int as late, count(*)::int as total from daily_sales where is_current and business_date > ${addDays(today, -91)}`,
    );
    const evidence30 = await one<{ z: number; pos: number }>(
      tx,
      sql`select count(*) filter (where kind = 'z_raporu')::int as z, count(*) filter (where kind = 'pos_gun_sonu')::int as pos from evidence where business_date > ${addDays(today, -31)}`,
    );
    const rent = await rows<{ unit_code: string; brand: string; period_start: string; turnover: number; min_rent: number; turnover_rent: number; payable_rent: number; status: string }>(
      tx,
      sql`select u.code as unit_code, b.name as brand, a.period_start::text, a.turnover::float8, a.min_rent::float8, a.turnover_rent::float8, a.payable_rent::float8, a.status::text
          from accruals a join units u on u.id = a.unit_id join leases l on l.id = a.lease_id join brands b on b.id = l.brand_id
          where a.kind = 'aylik' and a.period_start = ${lastMonth} order by u.code`,
    );
    const trend = await rows<{ d: string; net: number }>(
      tx,
      sql`select business_date::text as d, sum(net)::float8 as net from daily_sales where is_current and business_date between ${addDays(yesterday, -65)} and ${yesterday} group by 1 order by 1`,
    );
    // Son 14 günün beyan durumu (mağaza × gün): zamanında, geç, eksik, kayıtlı kapanış, sözleşme dışı.
    const recent = await rows<{ unit_id: number; d: string; status: "zamaninda" | "gec" | "eksik" | "kapali" | "yok" }>(
      tx,
      sql`select u.id as unit_id, g.d::date::text as d,
                 case when g.d::date < l.start_date then 'yok'
                      when s.id is not null then case when s.is_late then 'gec' else 'zamaninda' end
                      when exists (select 1 from unit_closures c where c.unit_id = u.id and g.d::date between c.start_date and c.end_date and c.reason in ('tadilat','kapali_gun')) then 'kapali'
                      else 'eksik' end as status
          from leases l join units u on u.id = l.unit_id
          cross join generate_series(${addDays(yesterday, -13)}::date, ${yesterday}::date, '1 day') g(d)
          left join daily_sales s on s.unit_id = u.id and s.is_current and s.business_date = g.d::date
          where l.start_date <= ${today} and l.end_date >= ${yesterday}
          order by u.id, g.d`,
    );
    return { today, yesterday, lastMonth, units, pendingRequests: requests?.n ?? 0, pendingCorrections: corrections?.n ?? 0, lateRate, evidence30, rent, trend, recent };
  });
}

export async function getRecentDeclarations(user: AuthUser, days = 35) {
  const today = todayIstanbul();
  return withScope(user.scope, (tx) =>
    rows<{ id: number; unit_id: number; unit_code: string; brand: string; business_date: string; gross: number; refunds: number; discounts: number; net: number; vat: number; cash: number; card: number; other: number; receipt_count: number; source: string; status: string; version: number; is_late: boolean; submitted_at: Date; pending_correction: boolean }>(
      tx,
      sql`select d.id, d.unit_id, u.code as unit_code, b.name as brand, d.business_date::text, d.gross::float8, d.refunds::float8, d.discounts::float8, d.net::float8, d.vat::float8,
                 d.cash::float8, d.card::float8, d.other::float8, d.receipt_count, d.source::text, d.status::text, d.version, d.is_late, d.submitted_at,
                 exists (select 1 from correction_requests c where c.daily_sales_id = d.id and c.status = 'beklemede') as pending_correction
          from daily_sales d join units u on u.id = d.unit_id join leases l on l.id = d.lease_id join brands b on b.id = l.brand_id
          where d.is_current and d.business_date > ${addDays(today, -days)} order by d.business_date desc, u.code`,
    ),
  );
}

export async function getMissingDays(user: AuthUser, days = 14) {
  const today = todayIstanbul();
  return withScope(user.scope, (tx) =>
    rows<{ unit_id: number; unit_code: string; brand: string; d: string }>(
      tx,
      sql`select u.id as unit_id, u.code as unit_code, b.name as brand, g.d::date::text as d
          from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id
          cross join generate_series(${addDays(today, -days)}::date, ${addDays(today, -1)}::date, '1 day') g(d)
          where g.d::date between l.start_date and l.end_date
            and not exists (select 1 from daily_sales s where s.unit_id = u.id and s.is_current and s.business_date = g.d::date)
            and not exists (select 1 from unit_closures c where c.unit_id = u.id and g.d::date between c.start_date and c.end_date and c.reason in ('tadilat','kapali_gun'))
          order by g.d desc, u.code`,
    ),
  );
}

export async function getTenantRequests(user: AuthUser) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; case_id: number; unit_code: string; brand: string; month: string; items: string[]; message: string; due_date: string; status: string; response_text: string | null; responded_at: Date | null; created_at: Date }>(
      tx,
      sql`select r.id, r.case_id, u.code as unit_code, b.name as brand, c.month::text, r.items, r.message, r.due_date::text, r.status, r.response_text, r.responded_at, r.created_at
          from document_requests r join cases c on c.id = r.case_id join units u on u.id = r.unit_id join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id
          order by (r.status = 'beklemede') desc, r.created_at desc`,
    ),
  );
}

export async function getTenantEvidence(user: AuthUser) {
  const today = todayIstanbul();
  return withScope(user.scope, async (tx) => {
    const list = await rows<{ id: number; kind: string; unit_code: string; business_date: string | null; z_no: number | null; net_total: number | null; card_total: number | null; source: string; file_name: string | null; created_at: Date; device: string | null }>(
      tx,
      sql`select e.id, e.kind::text, u.code as unit_code, e.business_date::text, e.z_no, e.net_total::float8, e.card_total::float8, e.source::text, e.file_name, e.created_at,
                 coalesce(dv.terminal_id, dv.serial_no) as device
          from evidence e join units u on u.id = e.unit_id left join devices dv on dv.id = e.device_id
          where e.business_date > ${addDays(today, -21)} order by e.business_date desc nulls last, e.id desc limit 60`,
    );
    const devicesList = await rows<{ id: number; kind: string; serial_no: string; terminal_id: string | null; unit_code: string; bank: string | null; model: string | null }>(
      tx,
      sql`select d.id, d.kind::text, d.serial_no, d.terminal_id, u.code as unit_code, d.bank, d.model from devices d join units u on u.id = d.unit_id where d.active order by u.code, d.kind`,
    );
    return { list, devices: devicesList };
  });
}

export async function getIngestBatches(user: AuthUser) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; file_name: string | null; status: string; row_count: number; valid_count: number; error_count: number; errors: { row: number; field?: string; message: string }[]; created_at: Date; decided_at: Date | null }>(
      tx,
      sql`select id, file_name, status::text, row_count, valid_count, error_count, errors, created_at, decided_at from ingest_batches where source = 'excel' order by id desc limit 15`,
    ),
  );
}
