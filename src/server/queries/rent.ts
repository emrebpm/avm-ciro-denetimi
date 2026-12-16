import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { mallIn, one, rows } from "./common";
import { accrualPenalty, PENALTY_SELECT, type AccrualPenalty, type PenaltyCols } from "@/server/services/penalty";

export type AccrualRow = {
  id: number;
  unit_id: number;
  brand: string;
  unit_code: string;
  mall: string;
  contract_no: string;
  tenant: string;
  tax_no: string;
  kind: string;
  period_start: string;
  period_end: string;
  turnover: number;
  min_rent: number;
  turnover_rent: number;
  payable_rent: number;
  additional_rent: number;
  already_invoiced: number;
  status: string;
  declaration_missing: boolean;
  case_id: number | null;
  open_case_id: number | null;
  erp_ref: string | null;
  approved_by: string | null;
  approved_at: Date | null;
} & PenaltyCols & { penalty: AccrualPenalty | null };

export async function getAccruals(user: AuthUser, mallIds: number[], kind: "aylik" | "yil_sonu" | "denetim_farki", month?: string, opts: { allMonths?: boolean } = {}) {
  return withScope(user.scope, async (tx) => {
    const months = (await rows<{ m: string }>(tx, sql`select distinct period_start::text as m from accruals where kind = 'aylik' and ${mallIn("mall_id", mallIds)} order by 1 desc limit 24`)).map((r) => r.m);
    const m = kind === "aylik" && !opts.allMonths ? (month && months.includes(month) ? month : months[0]) : null;
    const raw = await rows<Omit<AccrualRow, "penalty">>(
      tx,
      sql`select a.id, a.unit_id, b.name as brand, u.code as unit_code, ml.name as mall, l.contract_no, t.legal_name as tenant, t.tax_no, a.kind::text,
                 a.period_start::text, a.period_end::text, a.turnover::float8, a.min_rent::float8, a.turnover_rent::float8, a.payable_rent::float8,
                 a.additional_rent::float8, a.already_invoiced::float8, a.status::text, a.declaration_missing, a.case_id,
                 (select c.id from cases c where c.unit_id = a.unit_id and c.status <> 'kapandi'
                    and a.period_start between c.month and coalesce(c.month_to, c.month) order by c.id limit 1) as open_case_id,
                 a.erp_ref, us.name as approved_by, a.approved_at, ${PENALTY_SELECT}
          from accruals a join leases l on l.id = a.lease_id join brands b on b.id = l.brand_id join units u on u.id = a.unit_id
          join malls ml on ml.id = a.mall_id join tenants t on t.id = a.tenant_id left join users us on us.id = a.approved_by
          where a.kind = ${kind} and ${mallIn("a.mall_id", mallIds)} ${m ? sql`and a.period_start = ${m}` : sql``}
          order by a.declaration_missing desc, a.additional_rent desc, b.name`,
    );
    const list: AccrualRow[] = raw.map((r) => ({ ...r, penalty: accrualPenalty(r) }));
    const totals = await one<{ draft: number; draftSum: number; missing: number; approved: number; approvedSum: number; exported: number; extra: number; payable: number }>(
      tx,
      sql`select count(*) filter (where status = 'taslak' and not declaration_missing)::int as draft,
                 coalesce(sum(payable_rent) filter (where status = 'taslak' and not declaration_missing),0)::float8 as "draftSum",
                 count(*) filter (where declaration_missing and status = 'taslak')::int as missing,
                 count(*) filter (where status = 'onaylandi')::int as approved,
                 coalesce(sum(greatest(0, additional_rent - already_invoiced)) filter (where status = 'onaylandi'),0)::float8 as "approvedSum",
                 count(*) filter (where status = 'aktarildi')::int as exported, coalesce(sum(additional_rent),0)::float8 as extra, coalesce(sum(payable_rent),0)::float8 as payable
          from accruals where kind = ${kind} and ${mallIn("mall_id", mallIds)} ${m ? sql`and period_start = ${m}` : sql``}`,
    );
    const exports = await rows<{ ref: string; n: number; exported_at: string; total: number }>(
      tx,
      sql`select erp_ref as ref, count(*)::int as n, max(exported_at)::text as exported_at, coalesce(sum(payable_rent),0)::float8 as total
          from accruals where status = 'aktarildi' and erp_ref is not null and kind = ${kind} and ${mallIn("mall_id", mallIds)} ${m ? sql`and period_start = ${m}` : sql``}
          group by erp_ref order by max(exported_at) desc nulls last limit 10`,
    );
    return { months, month: m, list, totals: totals!, exports };
  });
}
