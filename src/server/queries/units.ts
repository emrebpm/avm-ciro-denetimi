import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { RentTier, RiskExplanation, TurnoverDefinition } from "@/db/schema";
import { addMonths, daysInMonth, eachDay, monthEnd, todayIstanbul } from "@/lib/dates";
import type { PeriodType } from "@/domain/periods";
import { latestRun, mallIn, one, rows, searchAny } from "./common";

export type UnitListRow = {
  unit_id: number;
  brand: string | null;
  tenant: string | null;
  unit_code: string;
  mall: string;
  category: string | null;
  floor: number;
  net_m2: number;
  location_type: string;
  lease_end: string | null;
  /** null: o ay beyan yok (0 TL beyandan farklı). */
  net: number | null;
  net_ly: number | null;
  per_m2: number | null;
  probability: number | null;
  evidence_share: number | null;
};

/** Mağaza listesi: son tamamlanan ay cirosu, m² verimliliği, risk ve belge kapsamı. */
export async function getUnitList(user: AuthUser, mallIds: number[], q?: string) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    const month = run?.toMonth ?? addMonths(todayIstanbul(), -1).slice(0, 8) + "01";
    const mEnd = monthEnd(month);
    const search = q?.trim() ? searchAny(["b.name", "u.code", "t.legal_name", "t.tax_no"], q) : sql`true`;
    const list = await rows<UnitListRow>(
      tx,
      sql`select u.id as unit_id, b.name as brand, t.legal_name as tenant, u.code as unit_code, m.name as mall, c.name as category,
                 u.floor, u.net_m2, u.location_type, l.end_date::text as lease_end,
                 s.net::float8 as net, sly.net::float8 as net_ly,
                 case when u.net_m2 > 0 and s.net is not null then (s.net / u.net_m2)::float8 end as per_m2,
                 r.probability, ev.share as evidence_share
          from units u
          join malls m on m.id = u.mall_id
          left join lateral (select * from leases l where l.unit_id = u.id and l.start_date <= ${mEnd} order by l.start_date desc limit 1) l on true
          left join brands b on b.id = l.brand_id left join tenants t on t.id = l.tenant_id left join categories c on c.id = b.category_id
          left join lateral (select sum(net) as net from declarations d where d.unit_id = u.id and d.is_current and d.period_type = 'aylik' and d.period_start = ${month}) s on true
          left join lateral (select sum(net) as net from declarations d where d.unit_id = u.id and d.is_current and d.period_type = 'aylik' and d.period_start = ${addMonths(month, -12)}) sly on true
          left join risk_scores r on r.unit_id = u.id and r.month = ${month} and r.run_id = ${run?.id ?? 0}
          left join lateral (
            select case when s.net is null then null else least(1, count(distinct e.business_date)::float8 / ${daysInMonth(month)}) end as share
            from evidence e where e.unit_id = u.id and e.kind = 'z_raporu' and e.business_date between ${month} and ${mEnd}
          ) ev on true
          where ${mallIn("u.mall_id", mallIds)} and ${search}
          order by m.id, u.code`,
    );
    return { month, list };
  });
}

export type UnitHeader = {
  unit_id: number;
  unit_code: string;
  floor: number;
  net_m2: number;
  gross_m2: number;
  location_type: string;
  mall_id: number;
  mall: string;
  lease_id: number | null;
  contract_no: string | null;
  start_date: string | null;
  end_date: string | null;
  reconciliation: string | null;
  turnover_definition: TurnoverDefinition | null;
  document_protocol: boolean | null;
  audit_right: boolean | null;
  declaration_due_day: number | null;
  brand: string | null;
  category: string | null;
  category_code: string | null;
  tenant_id: number | null;
  tenant: string | null;
  tax_no: string | null;
};

export async function getUnitDetail(user: AuthUser, unitId: number, monthParam?: string) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    const months = run
      ? (
          await rows<{ month: string }>(
            tx,
            sql`select month::text from forecasts_monthly where run_id = ${run.id} and unit_id = ${unitId}
                union select period_start::text from declarations where unit_id = ${unitId} and is_current and period_type = 'aylik' and period_start <= ${run.toMonth}
                order by 1`,
          )
        ).map((r) => r.month)
      : [];
    const month = monthParam && months.includes(monthParam) ? monthParam : (months.at(-1) ?? run?.toMonth ?? `${todayIstanbul().slice(0, 7)}-01`);
    const mEnd = monthEnd(month);
    const from18 = addMonths(month, -17);
    const header = await one<UnitHeader>(
      tx,
      sql`select u.id as unit_id, u.code as unit_code, u.floor, u.net_m2, u.gross_m2, u.location_type, m.id as mall_id, m.name as mall,
                 l.id as lease_id, l.contract_no, l.start_date::text, l.end_date::text, l.reconciliation, l.turnover_definition, l.document_protocol, l.audit_right, l.declaration_due_day,
                 b.name as brand, c.name as category, c.code as category_code, t.id as tenant_id, t.legal_name as tenant, t.tax_no
          from units u join malls m on m.id = u.mall_id
          -- Devir ayında birimin birden çok beyanı olabilir (B10): en çok günü kapsayan sözleşmenin beyanı esas alınır.
          left join lateral (
            select x.lease_id from declarations x join leases xl on xl.id = x.lease_id
            where x.unit_id = u.id and x.is_current and x.period_type = 'aylik' and x.period_start = ${month}
            order by least(xl.end_date, ${mEnd}::date) - greatest(xl.start_date, ${month}::date) desc, xl.start_date desc limit 1
          ) d on true
          left join leases l on l.unit_id = u.id and l.start_date <= ${mEnd} and l.end_date >= ${month}
            and (l.id = d.lease_id or (d.lease_id is null and not exists (
              select 1 from leases other where other.unit_id = u.id and other.id <> l.id and other.start_date <= ${mEnd} and other.end_date >= ${month}
            )))
          left join brands b on b.id = l.brand_id left join categories c on c.id = b.category_id left join tenants t on t.id = l.tenant_id
          where u.id = ${unitId}`,
    );
    if (!header) return null;

    const monthly = await rows<{
      month: string; declared: number | null; expected: number | null; lower: number | null; upper: number | null; peer: number | null; traffic: number | null; regression: number | null;
      weights: { peer: number; traffic: number; regression: number } | null; cold_start: boolean | null; z_net: number | null; pos_card: number | null; vat: number; days: number; z_days: number; pos_days: number; late: boolean | null; submitted_at: string | null; version: number | null;
    }>(
      tx,
      sql`with s as (
            select g.month::date as month, d.net, d.vat, extract(day from (g.month + interval '1 month - 1 day'))::int as days, d.is_late as late, d.submitted_at, d.version,
                   l.id as lease_id, l.tenant_id, greatest(g.month::date,l.start_date) as evidence_from,
                   least((g.month + interval '1 month - 1 day')::date,l.end_date) as evidence_to
            from generate_series(greatest(${from18}::date, (select date_trunc('month', min(start_date))::date from leases where unit_id = ${unitId})), ${month}::date, '1 month') g(month)
            left join lateral (
              select x.* from declarations x join leases xl on xl.id = x.lease_id
              where x.unit_id = ${unitId} and x.is_current and x.period_type = 'aylik' and x.period_start = g.month::date
              order by least(xl.end_date, (g.month + interval '1 month - 1 day')::date) - greatest(xl.start_date, g.month::date) desc, xl.start_date desc limit 1
            ) d on true
            left join leases l on l.unit_id = ${unitId} and l.start_date <= g.month + interval '1 month - 1 day' and l.end_date >= g.month
              and (l.id = d.lease_id or (d.lease_id is null and not exists (
                select 1 from leases other where other.unit_id = l.unit_id and other.id <> l.id
                  and other.start_date <= g.month + interval '1 month - 1 day' and other.end_date >= g.month
              )))
          ), z as (
            select s.month, sum(e.net_total) as z_net, count(distinct e.business_date) as z_days
            from s join evidence e on e.unit_id = ${unitId} and e.tenant_id = s.tenant_id and e.kind = 'z_raporu'
              and e.business_date between s.evidence_from and s.evidence_to group by 1
          ), p as (
            select s.month, sum(e.card_total) as pos_card, count(distinct e.business_date) as pos_days
            from s join evidence e on e.unit_id = ${unitId} and e.tenant_id = s.tenant_id and e.kind = 'pos_gun_sonu'
              and e.business_date between s.evidence_from and s.evidence_to group by 1
          )
          select s.month::text, s.net::float8 as declared, f.expected::float8, f.lower::float8, f.upper::float8, f.peer::float8, f.traffic::float8, f.regression::float8, f.weights, f.cold_start,
                 z.z_net::float8, p.pos_card::float8, s.vat::float8, s.days::int, coalesce(z.z_days,0)::int as z_days, coalesce(p.pos_days,0)::int as pos_days, s.late, s.submitted_at, s.version
          from s left join z using (month) left join p using (month)
          left join forecasts_monthly f on f.unit_id = ${unitId} and f.lease_id = s.lease_id and f.month = s.month and f.run_id = ${run?.id ?? 0}
          order by s.month`,
    );

    // 3 aylık ve yıllık beyanlar, aynı dönemin aylık beyan toplamıyla (kural R24)
    const periods = await rows<{ id: number; period_type: Exclude<PeriodType, "aylik">; period_start: string; period_end: string; net: number; monthly_sum: number | null; months: number; is_late: boolean; submitted_at: string; note: string | null }>(
      tx,
      sql`select d.id, d.period_type::text, d.period_start::text, d.period_end::text, d.net::float8, d.is_late, d.submitted_at, d.note,
                 (select sum(m.net) from declarations m where m.lease_id = d.lease_id and m.is_current and m.period_type = 'aylik' and m.period_start between d.period_start and d.period_end)::float8 as monthly_sum,
                 (select count(*) from declarations m where m.lease_id = d.lease_id and m.is_current and m.period_type = 'aylik' and m.period_start between d.period_start and d.period_end)::int as months
          from declarations d where d.lease_id = ${header.lease_id} and d.is_current and d.period_type in ('uc_aylik', 'yillik')
          order by d.period_end desc, d.period_type limit 8`,
    );

    const findingsList = run
      ? await rows<{ id: number; rule_code: string; certainty: "kesin" | "guclu" | "zayif"; severity: number; metric: number | null; threshold: number | null; gap_amount: number | null; message: string; suppressed: boolean; suppression_reason: string | null; month: string }>(
          tx,
          sql`select id, rule_code, certainty::text as certainty, severity, metric, threshold, gap_amount::float8, message, suppressed, suppression_reason, month::text
              from findings where run_id = ${run.id} and unit_id = ${unitId} and lease_id = ${header.lease_id} and month between ${addMonths(month, -5)} and ${month}
              order by month desc, case certainty when 'kesin' then 0 when 'guclu' then 1 else 2 end, severity desc`,
        )
      : [];

    const risk = run
      ? await one<{ probability: number; declared: number; est_turnover_gap: number; est_rent_loss: number; priority: number; has_certain: boolean; in_random_sample: boolean; explanation: RiskExplanation }>(
          tx,
          sql`select probability, declared::float8, est_turnover_gap::float8, est_rent_loss::float8, priority, has_certain, in_random_sample, explanation
              from risk_scores where run_id = ${run.id} and unit_id = ${unitId} and lease_id = ${header.lease_id} and month = ${month}`,
        )
      : null;

    const riskHistory = run
      ? await rows<{ month: string; probability: number }>(tx, sql`select month::text, probability from risk_scores where run_id = ${run.id} and unit_id = ${unitId} order by month`)
      : [];

    const terms = header.lease_id
      ? await rows<{ id: number; valid_from: string; valid_to: string | null; min_rent_monthly: number; tiers: RentTier[]; note: string | null }>(
          tx,
          sql`select id, valid_from::text, valid_to::text, min_rent_monthly::float8, tiers, note from lease_terms where lease_id = ${header.lease_id} order by valid_from`,
        )
      : [];

    const casesList = await rows<{ id: number; title: string; status: string; month: string; month_to: string; decision: string | null; additional_rent: number | null; opened_at: Date }>(
      tx,
      sql`select id, title, status::text, month::text, coalesce(month_to, month)::text as month_to, decision::text, additional_rent::float8, opened_at from cases where unit_id = ${unitId} and lease_id = ${header.lease_id} order by opened_at desc`,
    );

    const closures = await rows<{ reason: string; start_date: string; end_date: string; note: string | null }>(
      tx,
      sql`select reason::text, start_date::text, end_date::text, note from unit_closures where unit_id = ${unitId} order by start_date desc limit 5`,
    );

    return { run, header, month, months, monthly, periods, findings: findingsList, risk, riskHistory, terms, cases: casesList, closures, days: eachDay(month, mEnd).length };
  });
}

/** Sekme başlığı için mağaza adı (marka · birim kodu). RLS kapsamı dışında kalan birimde null. */
export async function getUnitTitle(user: AuthUser, unitId: number) {
  return withScope(user.scope, async (tx) => {
    const r = await one<{ code: string; brand: string | null }>(
      tx,
      sql`select u.code, (select b.name from leases l join brands b on b.id = l.brand_id where l.unit_id = u.id order by l.start_date desc limit 1) as brand from units u where u.id = ${unitId}`,
    );
    return r ? `${r.brand ? `${r.brand} · ` : ""}${r.code}` : null;
  });
}

/** Sekme başlığı için sözleşmenin marka ve birim kodu (ör. "Moda Kuzey · L-112"). */
export async function getLeaseTitle(user: AuthUser, leaseId: number) {
  return withScope(user.scope, async (tx) => {
    const r = await one<{ code: string; brand: string }>(tx, sql`select u.code, b.name as brand from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id where l.id = ${leaseId}`);
    return r ? `${r.brand} · ${r.code}` : null;
  });
}

/** Sekme başlığı için hukuki dosyanın markası. */
export async function getLegalFileTitle(user: AuthUser, fileId: number) {
  return withScope(user.scope, async (tx) => {
    const r = await one<{ brand: string }>(tx, sql`select b.name as brand from legal_files f join leases l on l.id = f.lease_id join brands b on b.id = l.brand_id where f.id = ${fileId}`);
    return r?.brand ?? null;
  });
}
