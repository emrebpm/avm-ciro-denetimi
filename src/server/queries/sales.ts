import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addDays, eachDay, todayIstanbul } from "@/lib/dates";
import { mallIn, one, rows } from "./common";

export type TrackingCell = { status: "zamaninda" | "gec" | "eksik" | "kapali" | "yok"; net?: number; source?: string; version?: number };

/** Beyan takibi: son N günün mağaza × gün matrisi ve özetler. */
export async function getDeclarationTracking(user: AuthUser, mallIds: number[], days = 14) {
  return withScope(user.scope, async (tx) => {
    const today = todayIstanbul();
    const to = addDays(today, -1);
    const from = addDays(to, -(days - 1));
    const dates = eachDay(from, to);
    const units = await rows<{ unit_id: number; brand: string; unit_code: string; mall: string; lease_start: string; lease_end: string }>(
      tx,
      sql`select u.id as unit_id, b.name as brand, u.code as unit_code, m.name as mall, l.start_date::text as lease_start, l.end_date::text as lease_end
          from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
          where l.start_date <= ${to} and l.end_date >= ${from} and ${mallIn("l.mall_id", mallIds)} order by m.id, u.code`,
    );
    const sales = await rows<{ unit_id: number; d: string; net: number; is_late: boolean; source: string; version: number }>(
      tx,
      sql`select unit_id, business_date::text as d, net::float8, is_late, source::text, version from daily_sales
          where is_current and business_date between ${from} and ${to} and ${mallIn("mall_id", mallIds)}`,
    );
    const closures = await rows<{ unit_id: number; start_date: string; end_date: string }>(
      tx,
      sql`select unit_id, start_date::text, end_date::text from unit_closures where end_date >= ${from} and start_date <= ${to} and reason in ('tadilat','kapali_gun') and ${mallIn("mall_id", mallIds)}`,
    );
    const map = new Map(sales.map((s) => [`${s.unit_id}|${s.d}`, s]));
    const matrix = units.map((u) => ({
      ...u,
      cells: dates.map<TrackingCell>((d) => {
        if (d < u.lease_start || d > u.lease_end) return { status: "yok" };
        const s = map.get(`${u.unit_id}|${d}`);
        if (s) return { status: s.is_late ? "gec" : "zamaninda", net: s.net, source: s.source, version: s.version };
        if (closures.some((c) => c.unit_id === u.unit_id && d >= c.start_date && d <= c.end_date)) return { status: "kapali" };
        return { status: "eksik" };
      }),
    }));
    const monthFrom = `${today.slice(0, 7)}-01`;
    const month = await one<{ total: number; late: number; portal: number; excel: number; api: number }>(
      tx,
      sql`select count(*)::int as total, count(*) filter (where is_late)::int as late,
                 count(*) filter (where source = 'portal')::int as portal, count(*) filter (where source = 'excel')::int as excel, count(*) filter (where source = 'api')::int as api
          from daily_sales where is_current and business_date >= ${monthFrom > from ? addDays(to, -29) : from} and business_date <= ${to} and ${mallIn("mall_id", mallIds)}`,
    );
    const missingYesterday = matrix.filter((m) => m.cells.at(-1)?.status === "eksik");
    return { dates, matrix, month: month!, missingYesterday };
  });
}

export type CorrectionRow = {
  id: number;
  unit_id: number;
  brand: string;
  unit_code: string;
  mall: string;
  business_date: string;
  requested: Record<string, number>;
  current: Record<string, number>;
  reason: string;
  attachment_name: string | null;
  status: string;
  requested_at: Date;
  requested_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
};

export async function getCorrections(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, (tx) =>
    rows<CorrectionRow>(
      tx,
      sql`select cr.id, cr.unit_id, b.name as brand, u.code as unit_code, m.name as mall, cr.business_date::text, cr.requested,
                 jsonb_build_object('net', ds.net, 'gross', ds.gross, 'refunds', ds.refunds, 'discounts', ds.discounts, 'receiptCount', ds.receipt_count, 'card', ds.card, 'cash', ds.cash) as current,
                 cr.reason, cr.attachment_name, cr.status::text, cr.requested_at, us.name as requested_by, cr.decided_at, cr.decision_note
          from correction_requests cr
          join daily_sales ds on ds.id = cr.daily_sales_id
          join units u on u.id = cr.unit_id join malls m on m.id = cr.mall_id
          join leases l on l.id = ds.lease_id join brands b on b.id = l.brand_id
          left join users us on us.id = cr.requested_by
          where ${mallIn("cr.mall_id", mallIds)}
          order by (cr.status = 'beklemede') desc, cr.requested_at desc`,
    ),
  );
}
