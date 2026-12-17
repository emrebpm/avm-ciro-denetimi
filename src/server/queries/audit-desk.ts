import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { RiskExplanation } from "@/db/schema";
import { latestRun, mallIn, one, rows, searchAny } from "./common";

export type DeskRow = {
  unit_id: number;
  lease_id: number;
  brand: string;
  unit_code: string;
  mall: string;
  category: string;
  probability: number;
  declared: number;
  est_turnover_gap: number;
  est_rent_loss: number;
  priority: number;
  has_certain: boolean;
  in_random_sample: boolean;
  explanation: RiskExplanation;
  case_id: number | null;
  case_status: string | null;
  has_decl: boolean;
};

export type DeskFilter = { month?: string; level?: string; sample?: boolean; q?: string };

/** Denetim masası: seçili ayın risk listesi (öncelik sırası) ve özet sayılar. */
export async function getAuditDesk(user: AuthUser, mallIds: number[], f: DeskFilter) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    if (!run) return null;
    const months = await rows<{ month: string }>(
      tx,
      sql`select distinct month::text as month from risk_scores where run_id = ${run.id} order by 1 desc`,
    );
    const month = f.month && months.some((m) => m.month === f.month) ? f.month : run.toMonth;

    const levelCond =
      f.level === "kritik" ? sql`r.probability >= 90`
      : f.level === "yuksek" ? sql`r.probability >= 60 and r.probability < 90`
      : f.level === "orta" ? sql`r.probability >= 30 and r.probability < 60`
      : f.level === "dusuk" ? sql`r.probability < 30`
      : f.level === "tum" ? sql`true`
      : sql`(r.probability >= 30 or r.in_random_sample)`;
    const sampleCond = f.sample ? sql`r.in_random_sample` : sql`true`;
    const q = f.q?.trim();
    const searchCond = q ? searchAny(["b.name", "u.code"], q) : sql`true`;

    const list = await rows<DeskRow>(
      tx,
      sql`select r.unit_id, r.lease_id, b.name as brand, u.code as unit_code, m.name as mall, c.name as category,
                 r.probability, r.declared::float8, r.est_turnover_gap::float8, r.est_rent_loss::float8, r.priority,
                 r.has_certain, r.in_random_sample, r.explanation,
                 cs.id as case_id, cs.status::text as case_status,
                 exists (select 1 from declarations d where d.unit_id = r.unit_id and d.is_current and d.period_type = 'aylik' and d.period_start = r.month) as has_decl
          from risk_scores r
          join leases l on l.id = r.lease_id join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
          join units u on u.id = r.unit_id join malls m on m.id = r.mall_id
          left join lateral (select id, status from cases where unit_id = r.unit_id and r.month between month and coalesce(month_to, month) order by id desc limit 1) cs on true
          where r.run_id = ${run.id} and r.month = ${month} and ${mallIn("r.mall_id", mallIds)}
            and ${levelCond} and ${sampleCond} and ${searchCond}
          order by r.has_certain desc, r.priority desc, r.probability desc`,
    );

    const summary = await one<{ total: number; kritik: number; yuksek: number; orta: number; sample: number; loss: number; with_case: number }>(
      tx,
      sql`select count(*)::int as total,
                 count(*) filter (where probability >= 90)::int as kritik,
                 count(*) filter (where probability >= 60 and probability < 90)::int as yuksek,
                 count(*) filter (where probability >= 30 and probability < 60)::int as orta,
                 count(*) filter (where in_random_sample)::int as sample,
                 coalesce(sum(est_rent_loss) filter (where probability >= 30),0)::float8 as loss,
                 count(*) filter (where exists (select 1 from cases c where c.lease_id = r.lease_id and r.month between c.month and coalesce(c.month_to, c.month)))::int as with_case
          from risk_scores r where run_id = ${run.id} and month = ${month} and ${mallIn("mall_id", mallIds)}`,
    );

    return { run, month, months: months.map((m) => m.month), list, summary: summary! };
  });
}
