import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { RentTier, TurnoverDefinition } from "@/db/schema";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { mallIn, one, rows } from "./common";

export type LeaseRow = {
  id: number;
  contract_no: string;
  brand: string;
  tenant: string;
  unit_id: number;
  unit_code: string;
  mall: string;
  start_date: string;
  end_date: string;
  reconciliation: string;
  document_protocol: boolean;
  min_rent: number | null;
  tiers: RentTier[] | null;
  last12: number;
  /** Son 12 ayda beyan verilen ay sayısı (ortalama bu sayıya bölünür; yeni açılan ve beyan eksik mağaza doğru görünür). */
  months12: number;
};

export async function getLeases(user: AuthUser, mallIds: number[]) {
  const today = todayIstanbul();
  return withScope(user.scope, (tx) =>
    rows<LeaseRow>(
      tx,
      sql`select l.id, l.contract_no, b.name as brand, t.legal_name as tenant, u.id as unit_id, u.code as unit_code, m.name as mall,
                 l.start_date::text, l.end_date::text, l.reconciliation, l.document_protocol, lt.min_rent_monthly::float8 as min_rent, lt.tiers,
                 coalesce((select sum(net) from declarations d where d.lease_id = l.id and d.is_current and d.period_type = 'aylik' and d.period_start >= ${addMonths(monthStart(today), -12)}),0)::float8 as last12,
                 (select count(*)::int from declarations d where d.lease_id = l.id and d.is_current and d.period_type = 'aylik' and d.period_start >= ${addMonths(monthStart(today), -12)}) as months12
          from leases l join brands b on b.id = l.brand_id join tenants t on t.id = l.tenant_id join units u on u.id = l.unit_id join malls m on m.id = l.mall_id
          left join lateral (select * from lease_terms x where x.lease_id = l.id and x.valid_from <= ${today} order by x.valid_from desc limit 1) lt on true
          where ${mallIn("l.mall_id", mallIds)} order by m.id, l.contract_no`,
    ),
  );
}

export async function getLease(user: AuthUser, id: number) {
  return withScope(user.scope, async (tx) => {
    const lease = await one<{
      id: number; contract_no: string; brand: string; category: string; tenant: string; tax_no: string; tax_office: string; tenant_type: string; unit_id: number; unit_code: string; net_m2: number; mall: string; mall_id: number;
      start_date: string; end_date: string; reconciliation: string; turnover_definition: TurnoverDefinition; declaration_due_day: number; audit_right: boolean; document_protocol: boolean; late_penalty: string | null; pen_method: string; pen_basis: string; pen_rate: number | null; pen_amount: number | null; pen_grace: number; pen_cap: number | null;
    }>(
      tx,
      sql`select l.id, l.contract_no, b.name as brand, c.name as category, t.legal_name as tenant, t.tax_no, t.tax_office, t.tenant_type::text, u.id as unit_id, u.code as unit_code, u.net_m2, m.name as mall, m.id as mall_id,
                 l.start_date::text, l.end_date::text, l.reconciliation, l.turnover_definition, l.declaration_due_day, l.audit_right, l.document_protocol, l.late_penalty,
                 l.late_penalty_method as pen_method, l.late_penalty_basis as pen_basis, l.late_penalty_rate::float8 as pen_rate, l.late_penalty_amount::float8 as pen_amount, l.late_penalty_grace_days as pen_grace, l.late_penalty_cap::float8 as pen_cap
          from leases l join brands b on b.id = l.brand_id join categories c on c.id = b.category_id join tenants t on t.id = l.tenant_id join units u on u.id = l.unit_id join malls m on m.id = l.mall_id
          where l.id = ${id}`,
    );
    if (!lease) return null;
    const terms = await rows<{ id: number; valid_from: string; valid_to: string | null; min_rent_monthly: number; tiers: RentTier[]; note: string | null }>(
      tx,
      sql`select id, valid_from::text, valid_to::text, min_rent_monthly::float8, tiers, note from lease_terms where lease_id = ${id} order by valid_from desc`,
    );
    const devices = await rows<{ id: number; kind: string; serial_no: string; bank: string | null; terminal_id: string | null; active: boolean; model: string | null }>(
      tx,
      sql`select id, kind::text, serial_no, model, bank, terminal_id, active from devices where unit_id = ${lease.unit_id} order by kind, id`,
    );
    const avgMonthly = await one<{ v: number }>(
      tx,
      sql`select (coalesce(sum(net),0) / greatest(1, count(*)))::float8 as v from declarations where lease_id = ${id} and is_current and period_type = 'aylik' and period_start >= ${addMonths(monthStart(todayIstanbul()), -12)}`,
    );
    return { lease, terms, devices, avgMonthly: avgMonthly?.v ?? 0 };
  });
}
