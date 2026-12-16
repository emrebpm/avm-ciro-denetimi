import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { RentTier, RiskExplanation, TurnoverDefinition } from "@/db/schema";
import { addMonths, eachDay, monthEnd, todayIstanbul, addDays } from "@/lib/dates";
import { latestRun, mallIn, one, rows } from "./common";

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
  net: number;
  net_ly: number;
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
    const search = q?.trim() ? sql`(b.name ilike ${"%" + q.trim() + "%"} or u.code ilike ${"%" + q.trim() + "%"} or t.legal_name ilike ${"%" + q.trim() + "%"})` : sql`true`;
    const list = await rows<UnitListRow>(
      tx,
      sql`select u.id as unit_id, b.name as brand, t.legal_name as tenant, u.code as unit_code, m.name as mall, c.name as category,
                 u.floor, u.net_m2, u.location_type, l.end_date::text as lease_end,
                 coalesce(s.net,0)::float8 as net, coalesce(sly.net,0)::float8 as net_ly,
                 case when u.net_m2 > 0 and s.net is not null then (s.net / u.net_m2)::float8 end as per_m2,
                 r.probability, ev.share as evidence_share
          from units u
          join malls m on m.id = u.mall_id
          left join lateral (select * from leases l where l.unit_id = u.id and l.start_date <= ${mEnd} order by l.start_date desc limit 1) l on true
          left join brands b on b.id = l.brand_id left join tenants t on t.id = l.tenant_id left join categories c on c.id = b.category_id
          left join lateral (select sum(net) as net from daily_sales d where d.unit_id = u.id and d.is_current and d.business_date between ${month} and ${mEnd}) s on true
          left join lateral (select sum(net) as net from daily_sales d where d.unit_id = u.id and d.is_current and d.business_date between ${addDays(month, -364)} and ${addDays(mEnd, -364)}) sly on true
          left join risk_scores r on r.unit_id = u.id and r.month = ${month} and r.run_id = ${run?.id ?? 0}
          left join lateral (
            select (count(distinct e.business_date)::float8 / nullif(count(distinct d.business_date),0)) as share
            from daily_sales d left join evidence e on e.unit_id = d.unit_id and e.business_date = d.business_date and e.kind = 'z_raporu'
            where d.unit_id = u.id and d.is_current and d.business_date between ${month} and ${mEnd}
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
  reporting_deadline_hour: number | null;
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
    const header = await one<UnitHeader>(
      tx,
      sql`select u.id as unit_id, u.code as unit_code, u.floor, u.net_m2, u.gross_m2, u.location_type, m.id as mall_id, m.name as mall,
                 l.id as lease_id, l.contract_no, l.start_date::text, l.end_date::text, l.reconciliation, l.turnover_definition, l.document_protocol, l.audit_right, l.reporting_deadline_hour,
                 b.name as brand, c.name as category, c.code as category_code, t.id as tenant_id, t.legal_name as tenant, t.tax_no
          from units u join malls m on m.id = u.mall_id
          left join lateral (select * from leases l where l.unit_id = u.id order by l.start_date desc limit 1) l on true
          left join brands b on b.id = l.brand_id left join categories c on c.id = b.category_id left join tenants t on t.id = l.tenant_id
          where u.id = ${unitId}`,
    );
    if (!header) return null;

    const months = run
      ? (await rows<{ month: string }>(tx, sql`select month::text from forecasts_monthly where run_id = ${run.id} and unit_id = ${unitId} order by month`)).map((r) => r.month)
      : [];
    const month = monthParam && months.includes(monthParam) ? monthParam : (months.at(-1) ?? run?.toMonth ?? `${todayIstanbul().slice(0, 7)}-01`);
    const mEnd = monthEnd(month);
    const from18 = addMonths(month, -17);

    const monthly = await rows<{
      month: string; declared: number; expected: number | null; lower: number | null; upper: number | null; peer: number | null; traffic: number | null; regression: number | null;
      weights: { peer: number; traffic: number; regression: number } | null; cold_start: boolean | null; z_net: number | null; pos_card: number | null; vat: number; days: number; z_days: number; pos_days: number; late: number;
    }>(
      tx,
      sql`with s as (
            select date_trunc('month', business_date)::date as month, sum(net) as net, sum(vat) as vat, count(*) as days, count(*) filter (where is_late) as late
            from daily_sales where unit_id = ${unitId} and is_current and business_date between ${from18} and ${mEnd} group by 1
          ), z as (
            select date_trunc('month', business_date)::date as month, sum(net_total) as z_net, count(distinct business_date) as z_days
            from evidence where unit_id = ${unitId} and kind = 'z_raporu' and business_date between ${from18} and ${mEnd} group by 1
          ), p as (
            select date_trunc('month', business_date)::date as month, sum(card_total) as pos_card, count(distinct business_date) as pos_days
            from evidence where unit_id = ${unitId} and kind = 'pos_gun_sonu' and business_date between ${from18} and ${mEnd} group by 1
          )
          select s.month::text, s.net::float8 as declared, f.expected::float8, f.lower::float8, f.upper::float8, f.peer::float8, f.traffic::float8, f.regression::float8, f.weights, f.cold_start,
                 z.z_net::float8, p.pos_card::float8, s.vat::float8, s.days::int, coalesce(z.z_days,0)::int as z_days, coalesce(p.pos_days,0)::int as pos_days, s.late::int
          from s left join z using (month) left join p using (month)
          left join forecasts_monthly f on f.unit_id = ${unitId} and f.month = s.month and f.run_id = ${run?.id ?? 0}
          order by s.month`,
    );

    const daily = await rows<{ date: string; net: number | null; vat: number | null; is_late: boolean | null; source: string | null; version: number | null; expected: number | null; lower: number | null; upper: number | null; z_net: number | null; pos_card: number | null }>(
      tx,
      sql`with days as (select generate_series(${month}::date, ${mEnd}::date, '1 day')::date as d)
          select days.d::text as date, s.net::float8, s.vat::float8, s.is_late, s.source::text, s.version, fd.expected::float8, fd.lower::float8, fd.upper::float8,
                 (select sum(net_total) from evidence e where e.unit_id = ${unitId} and e.kind = 'z_raporu' and e.business_date = days.d)::float8 as z_net,
                 (select sum(card_total) from evidence e where e.unit_id = ${unitId} and e.kind = 'pos_gun_sonu' and e.business_date = days.d)::float8 as pos_card
          from days
          left join daily_sales s on s.unit_id = ${unitId} and s.business_date = days.d and s.is_current
          left join forecasts_daily fd on fd.unit_id = ${unitId} and fd.date = days.d and fd.run_id = ${run?.id ?? 0}
          order by days.d`,
    );

    const findingsList = run
      ? await rows<{ id: number; rule_code: string; certainty: "kesin" | "guclu" | "zayif"; severity: number; metric: number | null; threshold: number | null; gap_amount: number | null; message: string; suppressed: boolean; suppression_reason: string | null; month: string }>(
          tx,
          sql`select id, rule_code, certainty::text as certainty, severity, metric, threshold, gap_amount::float8, message, suppressed, suppression_reason, month::text
              from findings where run_id = ${run.id} and unit_id = ${unitId} and month between ${addMonths(month, -5)} and ${month}
              order by month desc, case certainty when 'kesin' then 0 when 'guclu' then 1 else 2 end, severity desc`,
        )
      : [];

    const risk = run
      ? await one<{ probability: number; declared: number; est_turnover_gap: number; est_rent_loss: number; priority: number; has_certain: boolean; in_random_sample: boolean; explanation: RiskExplanation }>(
          tx,
          sql`select probability, declared::float8, est_turnover_gap::float8, est_rent_loss::float8, priority, has_certain, in_random_sample, explanation
              from risk_scores where run_id = ${run.id} and unit_id = ${unitId} and month = ${month}`,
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

    const casesList = await rows<{ id: number; title: string; status: string; month: string; decision: string | null; additional_rent: number | null; opened_at: Date }>(
      tx,
      sql`select id, title, status::text, month::text, decision::text, additional_rent::float8, opened_at from cases where unit_id = ${unitId} order by opened_at desc`,
    );

    const closures = await rows<{ reason: string; start_date: string; end_date: string; note: string | null }>(
      tx,
      sql`select reason::text, start_date::text, end_date::text, note from unit_closures where unit_id = ${unitId} order by start_date desc limit 5`,
    );

    return { run, header, month, months, monthly, daily, findings: findingsList, risk, riskHistory, terms, cases: casesList, closures, days: eachDay(month, mEnd).length };
  });
}
