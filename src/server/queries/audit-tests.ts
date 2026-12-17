import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { FieldFindingJson } from "@/db/schema";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import type { RegressionSummary } from "@/domain/forecast/regression";
import type { StatTestCode, TestStatus } from "@/domain/stat-tests/types";
import type { ObservationResult } from "@/domain/field/observation";
import type { Basis } from "@/domain/reconciliation/recalc";
import { loadFieldContext } from "@/server/services/field";
import { loadReconciliation } from "@/server/services/reconciliation";
import { AccrualBasisError, priceReconciliation } from "@/server/services/accruals";
import type { AnyDb } from "@/server/services/analysis";
import { latestRun, mallIn, one, rows } from "./common";

export type TestRow = {
  unit_id: number;
  test_code: StatTestCode;
  status: TestStatus;
  score: number;
  metric: number | null;
  metrics: Record<string, unknown>;
  message: string;
  period_start: string;
  period_end: string;
  unit_code: string;
  brand: string;
  category: string;
  mall: string;
};

const unitJoin = sql`join units u on u.id = t.unit_id join leases l on l.id = t.lease_id join brands b on b.id = l.brand_id
                     join categories c on c.id = b.category_id join malls m on m.id = t.mall_id`;

/** Son analiz çalıştırmasının istatistik test sonuçları ve regresyon modeli özeti. */
export async function getStatOverview(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    if (!run) return null;
    const results = await rows<TestRow>(
      tx,
      sql`select t.unit_id, t.test_code, t.status, t.score, t.metric, t.metrics, t.message, t.period_start::text, t.period_end::text,
                 u.code as unit_code, b.name as brand, c.name as category, m.name as mall
          from test_results t ${unitJoin}
          where t.run_id = ${run.id} and ${mallIn("t.mall_id", mallIds)}
          order by u.code`,
    );
    return { run, model: run.stats.regresyon as RegressionSummary | undefined, results };
  });
}

export type RegressionMonth = { month: string; declared: number; expected: number | null; lower: number | null; upper: number | null };

/** Bir mağazanın test sonuçları, aylık regresyon tahmini ve saha/mutabakat kayıtlarının sayısı. */
export async function getUnitStats(user: AuthUser, unitId: number) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    const head = await one<{ unit_id: number; unit_code: string; brand: string; tenant: string; category: string; mall: string; mall_id: number; lease_id: number }>(
      tx,
      sql`select u.id as unit_id, u.code as unit_code, b.name as brand, t.legal_name as tenant, c.name as category, m.name as mall, m.id as mall_id, l.id as lease_id
          from units u join leases l on l.unit_id = u.id join brands b on b.id = l.brand_id join tenants t on t.id = l.tenant_id
          join categories c on c.id = b.category_id join malls m on m.id = u.mall_id
          where u.id = ${unitId} order by l.start_date desc limit 1`,
    );
    if (!head) return null;
    const tests = run
      ? await rows<TestRow>(
          tx,
          sql`select t.unit_id, t.test_code, t.status, t.score, t.metric, t.metrics, t.message, t.period_start::text, t.period_end::text,
                     u.code as unit_code, b.name as brand, c.name as category, m.name as mall
              from test_results t ${unitJoin} where t.run_id = ${run.id} and t.unit_id = ${unitId}`,
        )
      : [];
    const months = run
      ? await rows<RegressionMonth>(
          tx,
          sql`select month::text, declared::float8 as declared, regression::float8 as expected, regression_lower::float8 as lower, regression_upper::float8 as upper
              from forecasts_monthly where run_id = ${run.id} and unit_id = ${unitId} order by month`,
        )
      : [];
    const counts = await one<{ ziyaret: number; gorusme: number; gozlem: number; belge: number }>(
      tx,
      sql`select (select count(*)::int from field_visits where unit_id = ${unitId}) as ziyaret,
                 (select count(*)::int from tenant_interviews where unit_id = ${unitId}) as gorusme,
                 (select count(*)::int from sales_observations where unit_id = ${unitId}) as gozlem,
                 (select count(*)::int from audit_documents where unit_id = ${unitId}) as belge`,
    );
    return { run, head, tests, months, counts: counts ?? { ziyaret: 0, gorusme: 0, gozlem: 0, belge: 0 } };
  });
}

/* ------------------------------------------------------------------ */
/* Saha testleri                                                       */
/* ------------------------------------------------------------------ */

export type FieldRow = {
  kind: "ziyaret" | "gorusme" | "gozlem";
  id: number;
  unit_id: number;
  unit_code: string;
  brand: string;
  mall: string;
  day: string;
  score: number | null;
  findings: FieldFindingJson;
  summary: string | null;
  ratio: number | null;
  gap: number | null;
  rent: number | null;
  created_by: string | null;
};

export async function getFieldList(user: AuthUser, mallIds: number[], unitId?: number | null) {
  return withScope(user.scope, async (tx) => {
    const unitFilter = unitId ? sql`and x.unit_id = ${unitId}` : sql``;
    return rows<FieldRow>(
      tx,
      sql`select x.*, u.code as unit_code, b.name as brand, m.name as mall, us.name as created_by
          from (
            select 'ziyaret' as kind, id, unit_id, lease_id, mall_id, visit_date::text as day, score, findings, (data->>'notes') as summary,
                   null::float8 as ratio, null::float8 as gap, null::float8 as rent, created_by as user_id from field_visits
            union all
            select 'gorusme', id, unit_id, lease_id, mall_id, interview_date::text, score, findings, interviewee || coalesce(' · ' || interviewee_title, ''),
                   null, null, null, created_by from tenant_interviews
            union all
            select 'gozlem', id, unit_id, lease_id, mall_id, observation_date::text, null, '[]'::jsonb, note,
                   (result->>'ratio')::float8, (result->>'totalGap')::float8, (result->>'totalAdditionalRent')::float8, created_by from sales_observations
          ) x
          join units u on u.id = x.unit_id join leases l on l.id = x.lease_id join brands b on b.id = l.brand_id join malls m on m.id = x.mall_id
          left join users us on us.id = x.user_id
          where ${mallIn("x.mall_id", mallIds)} ${unitFilter}
          order by x.day desc, x.id desc`,
    );
  });
}

export type UnitOption = { unit_id: number; label: string; mall: string };

/** Saha formlarındaki mağaza seçimi: yürürlükteki sözleşmesi olan mağazalar. */
export async function getUnitOptions(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, async (tx) =>
    rows<UnitOption>(
      tx,
      sql`select u.id as unit_id, b.name || ' · ' || u.code as label, m.name as mall
          from units u join leases l on l.unit_id = u.id join brands b on b.id = l.brand_id join malls m on m.id = u.mall_id
          where ${mallIn("u.mall_id", mallIds)} and l.end_date >= ${todayIstanbul()} and l.start_date <= ${todayIstanbul()}
          order by m.name, b.name`,
    ),
  );
}

export async function getFieldContext(user: AuthUser, unitId: number) {
  return withScope(user.scope, (tx) => loadFieldContext(tx as unknown as AnyDb, unitId));
}

type Head = { unit_id: number; unit_code: string; brand: string; tenant: string; mall: string; created_by: string | null; created_at: string };
const headSql = (table: string, id: number) =>
  sql`select x.*, u.code as unit_code, b.name as brand, t.legal_name as tenant, m.name as mall, us.name as created_by_name, x.created_at::text as created_at
      from ${sql.raw(table)} x join units u on u.id = x.unit_id join leases l on l.id = x.lease_id join brands b on b.id = l.brand_id
      join tenants t on t.id = x.tenant_id join malls m on m.id = x.mall_id left join users us on us.id = x.created_by
      where x.id = ${id}`;

export async function getVisit(user: AuthUser, id: number) {
  return withScope(user.scope, (tx) =>
    one<Head & { visit_date: string; visit_time: string; data: Record<string, unknown>; findings: FieldFindingJson; score: number; created_by_name: string | null }>(tx, headSql("field_visits", id)),
  );
}

export async function getInterview(user: AuthUser, id: number) {
  return withScope(user.scope, (tx) =>
    one<Head & { interview_date: string; interviewee: string; interviewee_title: string | null; answers: Record<string, { answer: string; note?: string }>; findings: FieldFindingJson; score: number; created_by_name: string | null }>(
      tx,
      headSql("tenant_interviews", id),
    ),
  );
}

export async function getObservation(user: AuthUser, id: number) {
  return withScope(user.scope, (tx) =>
    one<
      Head & {
        observation_date: string;
        start_time: string;
        end_time: string;
        full_day: boolean;
        coverage: number;
        observed_gross: number;
        vat_rate: number;
        observed_net: number;
        receipt_count: number | null;
        customer_count: number | null;
        note: string | null;
        result: ObservationResult;
        created_by_name: string | null;
      }
    >(tx, headSql("sales_observations", id)),
  );
}

/* ------------------------------------------------------------------ */
/* Belge mutabakatı                                                    */
/* ------------------------------------------------------------------ */

export type ReconListRow = {
  unit_id: number;
  unit_code: string;
  brand: string;
  mall: string;
  records_access: boolean;
  is_franchise: boolean;
  docs: number;
  bank_lines: number;
  last_doc: string | null;
  findings: number;
  certain: number;
  gap: number | null;
};

/** Mağaza bazında belge ve banka satırı sayısı, son analizdeki mutabakat bulguları (R33/R34). */
export async function getReconList(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    return rows<ReconListRow>(
      tx,
      sql`select u.id as unit_id, u.code as unit_code, b.name as brand, m.name as mall, l.records_access, l.is_franchise,
                 (select count(*)::int from audit_documents d where d.unit_id = u.id) as docs,
                 (select count(*)::int from bank_lines bl where bl.unit_id = u.id) as bank_lines,
                 (select max(created_at)::text from audit_documents d where d.unit_id = u.id) as last_doc,
                 coalesce(f.n, 0)::int as findings, coalesce(f.certain, 0)::int as certain, f.gap
          from units u join leases l on l.unit_id = u.id and l.start_date <= ${todayIstanbul()} and l.end_date >= ${todayIstanbul()}
          join brands b on b.id = l.brand_id join malls m on m.id = u.mall_id
          left join lateral (
            select count(*) as n, count(*) filter (where certainty = 'kesin') as certain,
                   sum(gap_amount) filter (where rule_code = 'R33')::float8 as gap
            from findings where run_id = ${run?.id ?? 0} and unit_id = u.id and rule_code in ('R33', 'R34')
          ) f on true
          where ${mallIn("u.mall_id", mallIds)}
          order by (select count(*) from audit_documents d where d.unit_id = u.id) = 0, coalesce(f.certain, 0) desc, coalesce(f.n, 0) desc, b.name`,
    );
  });
}

/** Mutabakat çalışma kâğıdı: son 12 ay (seçilen aya kadar). */
export async function getReconciliation(user: AuthUser, unitId: number, opts: { basis?: Basis; leaseId?: number } = {}) {
  const today = todayIstanbul();
  const lastDataDate = addDays(today, -1);
  const to = `${addMonths(today, -1).slice(0, 7)}-01`;
  const from = addMonths(to, -11);
  return withScope(user.scope, async (tx) => {
    const rec = await loadReconciliation(tx as unknown as AnyDb, unitId, { from, to, lastDataDate, ...opts });
    if (!rec) return null;
    const head = await one<{ mall: string; mall_id: number; tenant_id: number; lease_end: string; accruals: number }>(
      tx,
      sql`select m.name as mall, m.id as mall_id, l.tenant_id, l.end_date::text as lease_end,
                 (select count(*)::int from accruals a where a.lease_id = l.id and a.kind = 'denetim_farki' and a.case_id is null and a.period_start between ${from} and ${to}) as accruals
          from leases l join malls m on m.id = l.mall_id where l.id = ${rec.unit.leaseId}`,
    );
    let rentError: string | null = null;
    let result = rec.result;
    try {
      result = await priceReconciliation(tx, rec.unit.leaseId, result);
    } catch (error) {
      if (!(error instanceof AccrualBasisError)) throw error;
      rentError = error.message;
      result = { months: result.months.map((m) => ({ ...m, additionalRent: 0 })), totals: { ...result.totals, additionalRent: 0 } };
    }
    return { ...rec, result, rentError, head: head!, from: rec.months[0] ?? from, to: rec.months.at(-1) ?? to, lastDataDate };
  });
}
