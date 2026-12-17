import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { RiskExplanation } from "@/db/schema";
import { latestRun, mallIn, one, rows } from "./common";
import { documentedGap } from "@/server/services/cases";

export type CaseRow = {
  id: number;
  title: string;
  status: string;
  origin: string;
  month: string;
  /** Çok aylı vakanın son ayı (tek aylıkta month ile aynı). */
  month_to?: string;
  brand: string;
  unit_code: string;
  unit_id: number;
  mall: string;
  risk_probability: number | null;
  est_rent_loss: number | null;
  decision: string | null;
  additional_rent: number | null;
  opened_at: Date;
  closed_at: Date | null;
  assignee: string | null;
  assigned_to: number | null;
  pending_docs: number;
  /** Bekleyen belge talebinin en yakın son günü. */
  next_due: string | null;
};

export async function getCases(user: AuthUser, mallIds: number[], status?: string) {
  return withScope(user.scope, async (tx) => {
    const cond = status === "acik" ? sql`c.status <> 'kapandi'` : status === "kapandi" ? sql`c.status = 'kapandi'` : sql`true`;
    const list = await rows<CaseRow>(
      tx,
      sql`select c.id, c.title, c.status::text, c.origin::text, c.month::text, coalesce(c.month_to, c.month)::text as month_to, b.name as brand, u.code as unit_code, u.id as unit_id, m.name as mall,
                 c.risk_probability, c.est_rent_loss::float8, c.decision::text, c.additional_rent::float8, c.opened_at, c.closed_at, us.name as assignee, c.assigned_to,
                 (select count(*) from document_requests d where d.case_id = c.id and d.status in ('beklemede', 'kismen'))::int as pending_docs,
                 (select min(d.due_date)::text from document_requests d where d.case_id = c.id and d.status in ('beklemede', 'kismen')) as next_due
          from cases c join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id join units u on u.id = c.unit_id join malls m on m.id = c.mall_id
          left join users us on us.id = c.assigned_to
          where ${mallIn("c.mall_id", mallIds)} and ${cond}
          order by (c.status = 'kapandi'), c.opened_at desc`,
    );
    const counts = await one<{ open: number; closed: number; recovered: number; verified: number; decided: number }>(
      tx,
      sql`select count(*) filter (where status <> 'kapandi')::int as open, count(*) filter (where status = 'kapandi')::int as closed,
                 coalesce(sum(additional_rent) filter (where status = 'kapandi' and decision in ('dogrulandi','kismen_dogrulandi')),0)::float8 as recovered,
                 count(*) filter (where decision in ('dogrulandi','kismen_dogrulandi'))::int as verified,
                 count(*) filter (where decision is not null)::int as decided
          from cases where ${mallIn("mall_id", mallIds)}`,
    );
    // Vaka kararından doğan tahakkukların aşaması: taslak (onay bekliyor), onaylı, ERP'ye aktarılmış.
    const billing = await one<{ draft: number; approved: number; exported: number }>(
      tx,
      sql`select coalesce(sum(additional_rent) filter (where status = 'taslak'),0)::float8 as draft,
                 coalesce(sum(additional_rent) filter (where status = 'onaylandi'),0)::float8 as approved,
                 coalesce(sum(additional_rent) filter (where status = 'aktarildi'),0)::float8 as exported
          from accruals where case_id is not null and ${mallIn("mall_id", mallIds)}`,
    );
    return { list, counts: { ...counts!, ...billing! } };
  });
}

export async function getCase(user: AuthUser, id: number) {
  return withScope(user.scope, async (tx) => {
    const c = await one<CaseRow & { month_to: string; lease_id: number; tenant: string; decision_note: string | null; additional_turnover: number | null; category: string; net_m2: number }>(
      tx,
      sql`select c.id, c.title, c.status::text, c.origin::text, c.month::text, coalesce(c.month_to, c.month)::text as month_to, b.name as brand, u.code as unit_code, u.id as unit_id, u.net_m2, m.name as mall, cat.name as category,
                 c.risk_probability, c.est_rent_loss::float8, c.decision::text, c.decision_note, c.additional_turnover::float8, c.additional_rent::float8, c.opened_at, c.closed_at,
                 us.name as assignee, c.lease_id, t.legal_name as tenant, 0 as pending_docs
          from cases c join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id join categories cat on cat.id = b.category_id
          join units u on u.id = c.unit_id join malls m on m.id = c.mall_id join tenants t on t.id = c.tenant_id
          left join users us on us.id = c.assigned_to where c.id = ${id}`,
    );
    if (!c) return null;
    const events = await rows<{ id: number; kind: string; body: string; data: Record<string, unknown>; created_at: Date; author: string | null; author_role: string | null }>(
      tx,
      sql`select e.id, e.kind, e.body, e.data, e.created_at, u.name as author, u.role::text as author_role
          from case_events e left join users u on u.id = e.created_by where e.case_id = ${id} order by e.created_at, e.id`,
    );
    const docs = await rows<{ id: number; items: string[]; message: string; due_date: string; status: string; response_text: string | null; responded_at: Date | null; item_files: Record<string, number[]> | null }>(
      tx,
      sql`select id, items, message, due_date::text, status, response_text, responded_at, item_files from document_requests where case_id = ${id} order by created_at`,
    );
    // Talep kalemlerine yüklenen dosyaların adları (vaka ekranında kalem kalem indirme bağlantısı).
    const fileIds = [...new Set(docs.flatMap((d) => Object.values(d.item_files ?? {}).flat()))];
    const fileNames = new Map(
      fileIds.length
        ? (await rows<{ id: number; file_name: string }>(tx, sql`select id::int as id, file_name from stored_files where id = any(${sql.raw(`array[${fileIds.map(Number).join(",")}]::int[]`)})`)).map((f) => [Number(f.id), f.file_name])
        : [],
    );
    const run = await latestRun(tx, user.orgId);
    const risk = run
      ? await one<{ probability: number; declared: number; est_turnover_gap: number; est_rent_loss: number; explanation: RiskExplanation }>(
          tx,
          // Çok aylı vakada kapsanan ayların toplamı; açıklama vakanın ilk ayından.
          sql`select max(probability)::float8 as probability, sum(declared)::float8 as declared, sum(est_turnover_gap)::float8 as est_turnover_gap, sum(est_rent_loss)::float8 as est_rent_loss,
                     (array_agg(explanation order by month))[1] as explanation
              from risk_scores where run_id = ${run.id} and unit_id = ${c.unit_id} and month between ${c.month} and ${c.month_to} having count(*) > 0`,
        )
      : null;
    const evidenceRows = await rows<{ kind: string; n: number; net: number | null; card: number | null }>(
      tx,
      sql`select kind::text, count(*)::int as n, sum(net_total)::float8 as net, sum(card_total)::float8 as card from evidence
          where unit_id = ${c.unit_id} and business_date between ${c.month} and (${c.month_to}::date + interval '1 month - 1 day') group by kind`,
    );
    const accrualList = await rows<{ id: number; status: string; kind: string; period_start: string; period_end: string; additional_rent: number; turnover: number; origin: string | null; note: string | null }>(
      tx,
      sql`select id, status::text, kind::text, period_start::text, period_end::text, additional_rent::float8, turnover::float8, origin, note from accruals where case_id = ${id} order by period_start, id`,
    );
    const live = accrualList.filter((a) => a.status !== "iptal");
    const accrual = live.length
      ? { id: live[0].id, status: live.some((a) => a.status === "taslak") ? "taslak" : live[0].status, additional_rent: live.reduce((t, a) => t + a.additional_rent, 0), turnover: live.reduce((t, a) => t + a.turnover, 0) }
      : null;
    // Telefon saha formu: vakaya bağlı ya da vaka döneminde aynı mağazada alınan kayıtlar zaman çizelgesine girer.
    const field = await rows<{ id: number; kind: string; captured_at: string; note: string | null; photo_count: number; distance_m: number | null; case_id: number | null; checklist: Record<string, string>; author: string | null }>(
      tx,
      sql`select f.id, f.kind, f.captured_at::text, f.note, f.photo_count, f.distance_m, f.case_id, f.checklist, u.name as author
          from field_evidence f left join users u on u.id = f.created_by
          where f.case_id = ${id} or (f.unit_id = ${c.unit_id} and f.case_id is null and (f.captured_at at time zone 'Europe/Istanbul')::date between ${c.month} and (${c.month_to}::date + interval '2 month'))
          order by f.captured_at`,
    );
    const documented = await documentedGap(tx, { unitId: c.unit_id, leaseId: c.lease_id, month: c.month, monthTo: c.month_to });
    // Belge mutabakatına yüklenen muhasebe, banka ve franchise belgeleri (bulgunun dayanağı vakada görünür).
    const auditDocs = await rows<{ id: number; kind: string; period_start: string; period_end: string; amount: number; vat_included: boolean; file_name: string | null; file_id: number | null; counterparty: string | null }>(
      tx,
      sql`select id, kind, period_start::text, period_end::text, amount::float8, vat_included, file_name, file_id, counterparty from audit_documents
          where unit_id = ${c.unit_id} and period_start <= (${c.month_to}::date + interval '1 month - 1 day') and period_end >= ${c.month} order by period_start, kind`,
    );
    return { c, events, docs, fileNames, risk, evidence: evidenceRows, accrual, accruals: accrualList, field, documented, auditDocs };
  });
}

export type CaseActivity = { id: number; case_id: number; kind: string; body: string; created_at: Date; author: string | null; brand: string; unit_code: string; status: string };

/** Seçili AVM'lerdeki vakaların son hareketleri (genel bakış akışı). */
export async function getRecentCaseActivity(user: AuthUser, mallIds: number[], limit = 6) {
  return withScope(user.scope, (tx) =>
    rows<CaseActivity>(
      tx,
      sql`select e.id, e.case_id, e.kind, e.body, e.created_at, us.name as author, b.name as brand, u.code as unit_code, c.status::text
          from case_events e join cases c on c.id = e.case_id join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id join units u on u.id = c.unit_id
          left join users us on us.id = e.created_by
          where ${mallIn("c.mall_id", mallIds)}
          order by e.created_at desc, e.id desc limit ${limit}`,
    ),
  );
}
