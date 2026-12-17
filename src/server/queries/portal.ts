import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { Tx } from "@/db/scoped";
import { addDays, addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { declarationStatus, periodDueDate, trackingColumns, type PeriodType } from "@/domain/periods";
import { one, rows } from "./common";

export type PortalUnit = { unit_id: number; unit_code: string; brand: string; mall: string; mall_id: number; lease_id: number; due_day: number; net_m2: number; lease_start: string; lease_end: string;
  pen_method: string; pen_basis: string; pen_rate: number | null; pen_amount: number | null; pen_grace: number; pen_cap: number | null };

/** Kiracının (veya mağaza kullanıcısının) yetkili olduğu aktif birimler. RLS kapsamı otomatik uygular. */
export async function getPortalUnits(user: AuthUser) {
  const today = todayIstanbul();
  return withScope(user.scope, (tx) => unitsQuery(tx, today));
}

const unitsQuery = (tx: Tx, today: string) =>
  rows<PortalUnit>(
    tx,
    sql`select u.id as unit_id, u.code as unit_code, b.name as brand, m.name as mall, m.id as mall_id, l.id as lease_id, l.declaration_due_day as due_day, u.net_m2,
               l.start_date::text as lease_start, l.end_date::text as lease_end,
               l.late_penalty_method as pen_method, l.late_penalty_basis as pen_basis, l.late_penalty_rate::float8 as pen_rate,
               l.late_penalty_amount::float8 as pen_amount, l.late_penalty_grace_days as pen_grace, l.late_penalty_cap::float8 as pen_cap
        from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
        where l.start_date <= ${today} and l.end_date >= ${addMonths(today, -14)} order by m.id, u.code`,
  );

type DeclLite = { unit_id: number; type: PeriodType; start: string; net: number; is_late: boolean };

/** Son günü geçmiş ama verilmemiş beyanlar ve sıradaki son gün (mağaza × dönem). */
function openPeriods(units: PortalUnit[], decls: DeclLite[], today: string) {
  const { monthCols, quarterCols, yearCols } = trackingColumns(today);
  const have = new Set(decls.map((d) => `${d.unit_id}|${d.type}|${d.start}`));
  const open: { unit_id: number; unit_code: string; brand: string; type: PeriodType; start: string; due: string }[] = [];
  for (const u of units)
    for (const c of [...monthCols, ...quarterCols, ...yearCols]) {
      const st = declarationStatus({ col: c, today, leaseStart: u.lease_start, leaseEnd: u.lease_end, dueDay: u.due_day, decl: have.has(`${u.unit_id}|${c.key}`) ? { is_late: false } : null });
      if (st === "eksik" || st === "bekleniyor") open.push({ unit_id: u.unit_id, unit_code: u.unit_code, brand: u.brand, type: c.type, start: c.start, due: c.type === "aylik" ? periodDueDate("aylik", c.start, u.due_day) : c.due });
    }
  return open;
}

export async function getPortalSummary(user: AuthUser) {
  const today = todayIstanbul();
  const { lastMonth, monthCols } = trackingColumns(today);
  return withScope(user.scope, async (tx) => {
    const units = await unitsQuery(tx, today);
    const decls = await rows<DeclLite>(
      tx,
      sql`select unit_id, period_type::text as type, period_start::text as start, sum(net)::float8 as net, bool_or(is_late) as is_late from declarations
          where is_current and period_start >= ${addMonths(lastMonth, -24)} group by unit_id, period_type, period_start`,
    );
    const requests = await one<{ n: number }>(tx, sql`select count(*)::int as n from document_requests where status in ('beklemede', 'kismen')`);
    const corrections = await one<{ n: number }>(tx, sql`select count(*)::int as n from correction_requests where status = 'beklemede'`);
    const evidence30 = await one<{ z: number; pos: number }>(
      tx,
      sql`select count(*) filter (where kind = 'z_raporu')::int as z, count(*) filter (where kind = 'pos_gun_sonu')::int as pos from evidence where business_date > ${addDays(today, -31)}`,
    );
    const rent = await rows<{ unit_code: string; brand: string; period_start: string; turnover: number; min_rent: number; turnover_rent: number; payable_rent: number; status: string }>(
      tx,
      sql`select u.code as unit_code, b.name as brand, a.period_start::text, a.turnover::float8, a.min_rent::float8, a.turnover_rent::float8, a.payable_rent::float8, a.status::text
          from accruals a join units u on u.id = a.unit_id join leases l on l.id = a.lease_id join brands b on b.id = l.brand_id
          where a.kind = 'aylik' and a.period_start = (select max(period_start) from accruals where kind = 'aylik') order by u.code`,
    );

    const monthly = decls.filter((d) => d.type === "aylik");
    const byKey = new Map(monthly.map((d) => [`${d.unit_id}|${d.start}`, d]));
    const last12 = monthly.filter((d) => d.start >= monthCols[0].start);
    const open = openPeriods(units, decls, today);
    const overdue = open.filter((o) => o.due < today);
    const upcoming = open.filter((o) => o.due >= today).sort((a, b) => a.due.localeCompare(b.due));
    // Açık dönem yoksa sıradaki son gün, içinde bulunulan ayın aylık beyanıdır.
    const thisMonth = monthStart(today);
    const nextDue = units.length
      ? { type: "aylik" as PeriodType, start: thisMonth, due: periodDueDate("aylik", thisMonth, Math.min(...units.map((u) => u.due_day))) }
      : null;
    const sumMonth = (m: string) => units.reduce((a, u) => a + (byKey.get(`${u.unit_id}|${m}`)?.net ?? 0), 0);
    const trend = monthCols.map((c) => ({ month: c.start, current: sumMonth(c.start) || null, previous: sumMonth(addMonths(c.start, -12)) || null }));
    const unitRows = units.map((u) => ({
      ...u,
      last: byKey.get(`${u.unit_id}|${lastMonth}`) ?? null,
      lastLy: byKey.get(`${u.unit_id}|${addMonths(lastMonth, -12)}`) ?? null,
      strip: monthCols.map((c) => ({
        month: c.start,
        status: declarationStatus({ col: c, today, leaseStart: u.lease_start, leaseEnd: u.lease_end, dueDay: u.due_day, decl: byKey.get(`${u.unit_id}|${c.start}`) }),
      })),
    }));
    return {
      today,
      lastMonth,
      units: unitRows,
      overdue,
      upcoming,
      nextDue,
      trend,
      pendingRequests: requests?.n ?? 0,
      pendingCorrections: corrections?.n ?? 0,
      onTime: { late: last12.filter((d) => d.is_late).length, total: last12.length },
      evidence30,
      rent,
    };
  });
}

export async function getRecentDeclarations(user: AuthUser, limit = 40) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; unit_id: number; unit_code: string; brand: string; period_type: PeriodType; period_start: string; gross: number; refunds: number; discounts: number; net: number; vat: number; cash: number; card: number; other: number; receipt_count: number; source: string; status: string; version: number; is_late: boolean; submitted_at: string; pending_correction: boolean }>(
      tx,
      // Ay ortası yenilemede sözleşmelere bölünen beyan (B10) kiracıya verdiği tek beyan olarak, toplamıyla gösterilir.
      sql`select min(d.id)::int as id, d.unit_id, u.code as unit_code, (array_agg(b.name order by d.id))[1] as brand, d.period_type::text, d.period_start::text,
                 sum(d.gross)::float8 as gross, sum(d.refunds)::float8 as refunds, sum(d.discounts)::float8 as discounts, sum(d.net)::float8 as net, sum(d.vat)::float8 as vat,
                 sum(d.cash)::float8 as cash, sum(d.card)::float8 as card, sum(d.other)::float8 as other, sum(d.receipt_count)::int as receipt_count,
                 min(d.source::text) as source, min(d.status::text) as status, max(d.version)::int as version, bool_or(d.is_late) as is_late, max(d.submitted_at) as submitted_at,
                 exists (select 1 from correction_requests c where c.declaration_id = any(array_agg(d.id)) and c.status = 'beklemede') as pending_correction
          from declarations d join units u on u.id = d.unit_id join leases l on l.id = d.lease_id join brands b on b.id = l.brand_id
          where d.is_current group by d.tenant_id, d.unit_id, u.code, d.period_type, d.period_start
          order by max(d.submitted_at) desc, u.code limit ${limit}`,
    ),
  );
}

export type DeclaredRow = { id: number; unit_code: string; period_type: PeriodType; period_start: string; gross: number; refunds: number; discounts: number; net: number; vat: number; cash: number; card: number; other: number; receipt_count: number; version: number; is_late: boolean; submitted_at: string; pending_correction: boolean };

/** Son 3 yılda verilmiş (güncel sürüm) beyanlar: formda dönemi "gönderildi" göstermek ve düzeltme talebi için. */
export async function getDeclaredPeriods(user: AuthUser) {
  const today = todayIstanbul();
  return withScope(user.scope, (tx) =>
    rows<DeclaredRow>(
      tx,
      sql`select min(d.id)::int as id, u.code as unit_code, d.period_type::text, d.period_start::text, sum(d.gross)::float8 as gross, sum(d.refunds)::float8 as refunds,
                 sum(d.discounts)::float8 as discounts, sum(d.net)::float8 as net, sum(d.vat)::float8 as vat, sum(d.cash)::float8 as cash, sum(d.card)::float8 as card,
                 sum(d.other)::float8 as other, sum(d.receipt_count)::int as receipt_count, max(d.version)::int as version, bool_or(d.is_late) as is_late, max(d.submitted_at)::text as submitted_at,
                 exists (select 1 from correction_requests c where c.declaration_id = any(array_agg(d.id)) and c.status = 'beklemede') as pending_correction
          from declarations d join units u on u.id = d.unit_id
          where d.is_current and d.period_start >= ${addMonths(monthStart(today), -38)}
          group by d.tenant_id, d.unit_id, u.code, d.period_type, d.period_start`,
    ),
  );
}

/** Verilmesi gereken beyanlar: son günü geçenler ve sıradakiler. */
export async function getOpenDeclarations(user: AuthUser) {
  const today = todayIstanbul();
  return withScope(user.scope, async (tx) => {
    const units = await unitsQuery(tx, today);
    const decls = await rows<DeclLite>(
      tx,
      sql`select unit_id, period_type::text as type, period_start::text as start, sum(net)::float8 as net, bool_or(is_late) as is_late from declarations
          where is_current and period_start >= ${addMonths(today, -26)} group by unit_id, period_type, period_start`,
    );
    return openPeriods(units, decls, today).sort((a, b) => a.due.localeCompare(b.due));
  });
}

export async function getTenantRequests(user: AuthUser) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; case_id: number; unit_code: string; brand: string; month: string; items: string[]; message: string; due_date: string; status: string; response_text: string | null; responded_at: Date | null; created_at: Date; item_files: Record<string, number[]> | null }>(
      tx,
      sql`select r.id, r.case_id, u.code as unit_code, b.name as brand, c.month::text, r.items, r.message, r.due_date::text, r.status, r.response_text, r.responded_at, r.created_at, r.item_files
          from document_requests r join cases c on c.id = r.case_id join units u on u.id = r.unit_id join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id
          order by (r.status in ('beklemede', 'kismen')) desc, r.created_at desc`,
    ),
  );
}

export const EVIDENCE_PAGE = 50;

/** Kiracının son 3 haftadaki belgeleri, sayfalı; toplam gerçek sayıdan. */
export async function getTenantEvidence(user: AuthUser, page = 1) {
  const today = todayIstanbul();
  const from = addDays(today, -21);
  return withScope(user.scope, async (tx) => {
    const total = (await one<{ n: number }>(tx, sql`select count(*)::int as n from evidence where business_date > ${from}`))?.n ?? 0;
    const list = await rows<{ id: number; kind: string; unit_code: string; business_date: string | null; z_no: number | null; net_total: number | null; card_total: number | null; source: string; file_name: string | null; file_id: number | null; created_at: string; device: string | null }>(
      tx,
      sql`select e.id, e.kind::text, u.code as unit_code, e.business_date::text, e.z_no, e.net_total::float8, e.card_total::float8, e.source::text, e.file_name, e.file_id, e.created_at,
                 coalesce(dv.terminal_id, dv.serial_no) as device
          from evidence e join units u on u.id = e.unit_id left join devices dv on dv.id = e.device_id
          where e.business_date > ${from} order by e.business_date desc nulls last, e.id desc limit ${EVIDENCE_PAGE} offset ${(Math.max(1, page) - 1) * EVIDENCE_PAGE}`,
    );
    const devicesList = await rows<{ id: number; kind: string; serial_no: string; terminal_id: string | null; unit_code: string; bank: string | null; model: string | null }>(
      tx,
      sql`select d.id, d.kind::text, d.serial_no, d.terminal_id, u.code as unit_code, d.bank, d.model from devices d join units u on u.id = d.unit_id where d.active order by u.code, d.kind`,
    );
    return { list, total, devices: devicesList };
  });
}

export async function getIngestBatches(user: AuthUser) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; file_name: string | null; status: string; row_count: number; valid_count: number; error_count: number; errors: { row: number; field?: string; message: string }[]; created_at: Date; decided_at: Date | null }>(
      tx,
      // Mağaza kullanıcısı kiracının diğer mağazalarına ait toplu yüklemeleri görmez: yalnız kendi yüklediklerini.
      sql`select id, file_name, status::text, row_count, valid_count, error_count, errors, created_at, decided_at from ingest_batches
          where source = 'excel' ${user.role === "kiraci_magaza" ? sql`and created_by = ${user.id}` : sql``} order by id desc limit 15`,
    ),
  );
}
