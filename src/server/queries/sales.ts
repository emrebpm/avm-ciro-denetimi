import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { todayIstanbul } from "@/lib/dates";
import { declarationStatus, trackingColumns, type DeclStatus, type PeriodType } from "@/domain/periods";
import { mallIn, rows } from "./common";

export type TrackingCell = { status: DeclStatus; net?: number; source?: string; version?: number };

/**
 * Beyan takibi: mağaza × dönem matrisi. Son 12 ayın aylık beyanı, son 4 çeyreğin 3 aylık beyanı ve
 * son yılın yıllık beyanı. Son günü geçmiş ve verilmemiş beyan "eksik", süresi dolmamışsa "bekleniyor".
 */
export async function getDeclarationTracking(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, async (tx) => {
    const today = todayIstanbul();
    const { lastMonth, monthCols, quarterCols, yearCols } = trackingColumns(today);
    const columns = [...monthCols, ...quarterCols, ...yearCols];
    const from = columns.reduce((m, c) => (c.start < m ? c.start : m), lastMonth);

    const units = await rows<{ unit_id: number; lease_id: number; brand: string; unit_code: string; mall: string; lease_start: string; lease_end: string; due_day: number }>(
      tx,
      sql`select u.id as unit_id, l.id as lease_id, b.name as brand, u.code as unit_code, m.name as mall, l.start_date::text as lease_start, l.end_date::text as lease_end, l.declaration_due_day as due_day
          from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
          where l.start_date <= ${today} and l.end_date >= ${from} and ${mallIn("l.mall_id", mallIds)} order by m.id, u.code`,
    );
    // Beyan sözleşmeye bağlıdır (B10): devir ayında birimin iki sözleşmesi ayrı satırda kendi beyanıyla görünür.
    const decls = await rows<{ tenant_id: number; unit_id: number; lease_id: number; type: string; start: string; net: number; is_late: boolean; source: string; version: number }>(
      tx,
      sql`select tenant_id, unit_id, lease_id, period_type::text as type, period_start::text as start, net::float8, is_late, source::text, version from declarations
          where is_current and period_start >= ${from} and ${mallIn("mall_id", mallIds)}`,
    );
    const closures = await rows<{ unit_id: number; start_date: string; end_date: string }>(
      tx,
      sql`select unit_id, start_date::text, end_date::text from unit_closures where end_date >= ${from} and reason in ('tadilat','kapali_gun') and ${mallIn("mall_id", mallIds)}`,
    );
    const map = new Map(decls.map((d) => [`${d.lease_id}|${d.type}|${d.start}`, d]));
    const matrix = units.map((u) => ({
      ...u,
      cells: columns.map<TrackingCell>((c) => {
        const d = map.get(`${u.lease_id}|${c.key}`);
        const status = declarationStatus({
          col: c,
          today,
          leaseStart: u.lease_start,
          leaseEnd: u.lease_end,
          dueDay: u.due_day,
          decl: d,
          closedWholePeriod: closures.some((x) => x.unit_id === u.unit_id && x.start_date <= c.start && x.end_date >= c.end),
        });
        return d && status !== "yok" ? { status, net: d.net, source: d.source, version: d.version } : { status };
      }),
    }));
    // Sözleşmelere bölünmüş tek beyan (aynı kiracı, ay ortası yenileme) bir kez sayılır.
    const seen = new Set<string>();
    const monthly = decls.filter((d) => {
      const key = `${d.tenant_id}|${d.unit_id}|${d.start}`;
      if (d.type !== "aylik" || d.start < monthCols[0].start || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const summary = {
      total: monthly.length,
      late: monthly.filter((d) => d.is_late).length,
      portal: monthly.filter((d) => d.source === "portal").length,
      excel: monthly.filter((d) => d.source === "excel").length,
      api: monthly.filter((d) => d.source === "api").length,
    };
    const lastIdx = monthCols.length - 1;
    const missingLastMonth = matrix.filter((m) => m.cells[lastIdx]?.status === "eksik");
    const missingAll = matrix.reduce((n, m) => n + m.cells.filter((c) => c.status === "eksik").length, 0);
    return { columns, groups: { aylik: monthCols.length, uc_aylik: quarterCols.length, yillik: yearCols.length }, matrix, summary, lastMonth, missingLastMonth, missingAll };
  });
}

export type CorrectionRow = {
  id: number;
  unit_id: number;
  brand: string;
  unit_code: string;
  mall: string;
  period_type: PeriodType;
  period_start: string;
  requested: Record<string, number>;
  current: Record<string, number>;
  reason: string;
  attachment_name: string | null;
  attachment_file_id: number | null;
  status: string;
  requested_at: Date;
  requested_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  /** Onay bağlamı: dönemin Z ve POS toplamı, açık vaka, tahakkuk durumu. */
  z_net: number | null;
  z_days: number;
  pos_card: number | null;
  open_case_id: number | null;
  accrual_status: string | null;
};

export async function getCorrections(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, (tx) =>
    rows<CorrectionRow>(
      tx,
      sql`select cr.id, cr.unit_id, b.name as brand, u.code as unit_code, m.name as mall, ds.period_type::text, cr.period_start::text, cr.requested,
                 jsonb_build_object('net', ds.net, 'gross', ds.gross, 'refunds', ds.refunds, 'discounts', ds.discounts, 'vat', ds.vat, 'receiptCount', ds.receipt_count, 'card', ds.card, 'cash', ds.cash, 'other', ds.other) as current,
                 cr.reason, cr.attachment_name, cr.attachment_file_id, cr.status::text, cr.requested_at, us.name as requested_by, cr.decided_at, cr.decision_note,
                 (select sum(e.net_total)::float8 from evidence e where e.unit_id = cr.unit_id and e.tenant_id = ds.tenant_id and e.kind = 'z_raporu' and e.business_date between ds.period_start and ds.period_end) as z_net,
                 (select count(distinct e.business_date)::int from evidence e where e.unit_id = cr.unit_id and e.tenant_id = ds.tenant_id and e.kind = 'z_raporu' and e.business_date between ds.period_start and ds.period_end) as z_days,
                 (select sum(e.card_total)::float8 from evidence e where e.unit_id = cr.unit_id and e.tenant_id = ds.tenant_id and e.kind = 'pos_gun_sonu' and e.business_date between ds.period_start and ds.period_end) as pos_card,
                 (select c.id from cases c where c.lease_id = ds.lease_id and c.status <> 'kapandi' and ds.period_start <= coalesce(c.month_to, c.month) and ds.period_end >= c.month order by c.id limit 1) as open_case_id,
                 (select a.status::text from accruals a where a.lease_id = ds.lease_id and a.kind = 'aylik' and a.period_start = ds.period_start limit 1) as accrual_status
          from correction_requests cr
          join declarations ds on ds.id = cr.declaration_id
          join units u on u.id = cr.unit_id join malls m on m.id = cr.mall_id
          join leases l on l.id = ds.lease_id join brands b on b.id = l.brand_id
          left join users us on us.id = cr.requested_by
          where ${mallIn("cr.mall_id", mallIds)}
          order by (cr.status = 'beklemede') desc, cr.requested_at desc`,
    ),
  );
}
