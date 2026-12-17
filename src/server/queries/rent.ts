import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { mallIn, rows } from "./common";
import { accrualPenalty, PENALTY_SELECT, type AccrualPenalty, type PenaltyCols } from "@/server/services/penalty";
import { AUDIT_CALCULATION_VERSION, billable } from "@/server/services/accruals";
import { listBatches } from "@/server/services/erp";
import { approvalFingerprint } from "@/server/services/approval-check";

export type AccrualRow = {
  id: number;
  unit_id: number;
  lease_id: number;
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
  audit_calculation_version: number | null;
  case_id: number | null;
  open_case_id: number | null;
  erp_ref: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  mall_id: number;
  ref_accrual_id: number | null;
  origin: string | null;
  note: string | null;
  erp_batch_id: number | null;
  reconciliation: string;
} & PenaltyCols & { penalty: AccrualPenalty | null };

export type AccrualKind = "aylik" | "yil_sonu" | "denetim_farki" | "duzeltme";
export const ACCRUAL_KINDS: AccrualKind[] = ["aylik", "yil_sonu", "denetim_farki", "duzeltme"];

/** Onay teyidinin parmak izi (ekranda görülen satırlar, tutarlar ve ceza); sunucu onayda aynısını yeniden hesaplar. */
export const approvalHash = (xs: AccrualRow[]) =>
  approvalFingerprint(xs.map((a) => ({ id: a.id, billable: billable(a), turnover: a.turnover, alreadyInvoiced: a.already_invoiced, penalty: a.penalty?.amount ?? 0 })));

export const needsAuditRecalc = (a: Pick<AccrualRow, "status" | "kind" | "audit_calculation_version">) =>
  a.status === "taslak" && a.kind === "denetim_farki" && a.audit_calculation_version !== AUDIT_CALCULATION_VERSION;

export async function getAccruals(user: AuthUser, mallIds: number[], kind: AccrualKind, month?: string, opts: { allMonths?: boolean; ids?: number[] } = {}) {
  return withScope(user.scope, async (tx) => {
    const months = (await rows<{ m: string }>(tx, sql`select distinct period_start::text as m from accruals where kind = 'aylik' and ${mallIn("mall_id", mallIds)} order by 1 desc limit 24`)).map((r) => r.m);
    const m = kind === "aylik" && !opts.allMonths ? (month && months.includes(month) ? month : months[0]) : null;
    const raw = await rows<Omit<AccrualRow, "penalty">>(
      tx,
      sql`select a.id, a.unit_id, a.lease_id, b.name as brand, u.code as unit_code, ml.name as mall, l.contract_no, t.legal_name as tenant, t.tax_no, a.kind::text,
                 a.period_start::text, a.period_end::text, a.turnover::float8, a.min_rent::float8, a.turnover_rent::float8, a.payable_rent::float8,
                 a.additional_rent::float8, a.already_invoiced::float8, a.status::text, a.declaration_missing, a.audit_calculation_version, a.case_id,
                 (select c.id from cases c where c.lease_id = a.lease_id and c.status <> 'kapandi'
                    and a.period_start between c.month and coalesce(c.month_to, c.month) order by c.id limit 1) as open_case_id,
                 a.erp_ref, us.name as approved_by, a.approved_at, a.mall_id, a.ref_accrual_id, a.origin, a.note, a.erp_batch_id, l.reconciliation, ${PENALTY_SELECT}
          from accruals a join leases l on l.id = a.lease_id join brands b on b.id = l.brand_id join units u on u.id = a.unit_id
          join malls ml on ml.id = a.mall_id join tenants t on t.id = a.tenant_id left join users us on us.id = a.approved_by
          where a.kind = ${kind} and a.status <> 'iptal' and ${mallIn("a.mall_id", mallIds)} ${m ? sql`and a.period_start = ${m}` : sql``}
            ${opts.ids ? sql`and a.id = any(${sql.raw(`array[${opts.ids.map(Number).join(",") || 0}]::int[]`)})` : sql``}
          order by a.declaration_missing desc, a.additional_rent desc, b.name`,
    );
    const list: AccrualRow[] = raw.map((r) => ({ ...r, penalty: accrualPenalty(r) }));
    // Toplamlar listeden hesaplanır: onay kutusu, ERP dosyası ve ekran aynı satır kümesini ve tek "faturalanacak" tanımını kullanır.
    const sum = (xs: AccrualRow[], f: (a: AccrualRow) => number) => Math.round(xs.reduce((t, a) => t + f(a), 0) * 100) / 100;
    const drafts = list.filter((a) => a.status === "taslak" && !a.declaration_missing && !needsAuditRecalc(a));
    const draftsNoCase = drafts.filter((a) => !a.open_case_id);
    const approvedRows = list.filter((a) => a.status === "onaylandi" && !a.erp_batch_id);
    const pen = (a: AccrualRow) => a.penalty?.amount ?? 0;
    const totals = {
      draft: drafts.length,
      draftSum: sum(drafts, (a) => a.payable_rent),
      draftBillable: sum(drafts, billable),
      draftPenalty: sum(drafts, pen),
      draftNoCase: draftsNoCase.length,
      draftNoCaseSum: sum(draftsNoCase, (a) => a.payable_rent),
      draftNoCaseBillable: sum(draftsNoCase, billable),
      draftNoCasePenalty: sum(draftsNoCase, pen),
      draftHash: approvalHash(drafts),
      draftNoCaseHash: approvalHash(draftsNoCase),
      missing: list.filter((a) => a.declaration_missing && a.status === "taslak").length,
      approved: approvedRows.length,
      approvedSum: sum(approvedRows, billable),
      approvedPenalty: sum(approvedRows, pen),
      inBatch: list.filter((a) => a.status === "onaylandi" && a.erp_batch_id).length,
      exported: list.filter((a) => a.status === "aktarildi").length,
      extra: sum(list, (a) => a.additional_rent),
      payable: sum(list, (a) => a.payable_rent),
      contracts: new Set(list.map((a) => a.lease_id)).size,
    };
    const exports = await rows<{ ref: string; n: number; exported_at: string; total: number }>(
      tx,
      sql`select erp_ref as ref, count(*)::int as n, max(exported_at)::text as exported_at, coalesce(sum(payable_rent),0)::float8 as total
          from accruals where status = 'aktarildi' and erp_ref is not null and kind = ${kind} and ${mallIn("mall_id", mallIds)} ${m ? sql`and period_start = ${m}` : sql``}
          group by erp_ref order by max(exported_at) desc nulls last limit 10`,
    );
    return { months, month: m, list, totals, exports };
  });
}

/** Finans ekranındaki ERP partileri (seçili AVM'ler ve sekme türü). */
export async function getErpBatches(user: AuthUser, mallIds: number[], kind: AccrualKind) {
  return withScope(user.scope, (tx) => listBatches(tx, mallIds, kind));
}
