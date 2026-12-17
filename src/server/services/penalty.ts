import "server-only";
import { sql } from "drizzle-orm";
import type { Tx } from "@/db/scoped";
import { daysBetween, latePenalty, termsOf, type PenaltyResult, type PenaltyTerms } from "@/domain/penalty";

export { termsOf };
import { periodDueDate } from "@/domain/periods";
import { todayIstanbul } from "@/lib/dates";
import { rows } from "@/server/queries/common";

/** Tahakkuk sorgusuna eklenen sütunlar (a = accruals, l = leases). */
export const PENALTY_SELECT = sql`l.late_penalty_method as pen_method, l.late_penalty_basis as pen_basis, l.late_penalty_rate::float8 as pen_rate,
  l.late_penalty_amount::float8 as pen_amount, l.late_penalty_grace_days as pen_grace, l.late_penalty_cap::float8 as pen_cap, l.declaration_due_day as due_day,
  a.late_days, a.late_penalty::float8 as late_penalty,
  (select (min(d.submitted_at) at time zone 'Europe/Istanbul')::date::text from declarations d
    where d.lease_id = a.lease_id and d.unit_id = a.unit_id and d.period_type = 'aylik' and d.period_start = a.period_start) as submitted_on`;

export type PenaltyCols = {
  pen_method: string;
  pen_basis: string;
  pen_rate: number | null;
  pen_amount: number | null;
  pen_grace: number;
  pen_cap: number | null;
  due_day: number;
  late_days: number | null;
  late_penalty: number | null;
  submitted_on: string | null;
};

type AccrualBase = { kind: string; status: string; period_start: string; min_rent: number; turnover_rent: number; payable_rent: number; turnover: number; declaration_missing: boolean };

export type AccrualPenalty = PenaltyResult & { due: string; frozen: boolean; terms: PenaltyTerms };

/**
 * Aylık tahakkukun geç beyan cezası. Onaylı/aktarılmış kayıtta onay anında dondurulan tutar gösterilir;
 * taslakta sözleşmenin güncel ceza maddesinden hesaplanır. Beyan yoksa gecikme bugüne kadar sayılır.
 */
export function accrualPenalty(r: AccrualBase & PenaltyCols, today = todayIstanbul()): AccrualPenalty | null {
  if (r.kind !== "aylik") return null;
  const terms = termsOf(r);
  const due = periodDueDate("aylik", r.period_start, r.due_day ?? 10);
  const missing = r.declaration_missing;
  const res = latePenalty(terms, {
    daysLate: daysBetween(due, r.submitted_on ?? today),
    minRent: r.min_rent,
    turnoverRent: missing ? null : r.turnover_rent,
    payableRent: missing ? null : r.payable_rent,
    netTurnover: missing ? null : r.turnover,
  });
  if (r.status !== "taslak" && r.late_penalty != null) {
    return { ...res, amount: r.late_penalty, daysLate: r.late_days ?? res.daysLate, frozen: true, due, terms, note: "Onayda donduruldu" };
  }
  return { ...res, due, terms, frozen: false };
}

/** Onaylanacak aylık tahakkukların bugünkü ceza tutarı (taslak gibi hesaplanır). Onay teyidi ve dondurma aynı hesabı kullanır. */
export async function previewPenalties(tx: Tx, ids: number[]): Promise<Map<number, AccrualPenalty>> {
  const out = new Map<number, AccrualPenalty>();
  if (!ids.length) return out;
  const list = await rows<AccrualBase & PenaltyCols & { id: number }>(
    tx,
    sql`select a.id, a.kind::text, 'taslak' as status, a.period_start::text, a.min_rent::float8, a.turnover_rent::float8, a.payable_rent::float8,
               a.turnover::float8, a.declaration_missing, ${PENALTY_SELECT}
        from accruals a join leases l on l.id = a.lease_id
        where a.kind = 'aylik' and a.id = any(${sql.raw(`array[${ids.map(Number).join(",")}]::int[]`)})`,
  );
  for (const r of list) {
    const p = accrualPenalty(r);
    if (p) out.set(r.id, p);
  }
  return out;
}

/** Onaylanan aylık tahakkuklarda cezayı dondurur (sözleşme maddesi sonradan değişse de onaylı tutar sabit kalır). */
/** Onay anındaki gecikme cezasını satıra yazar; yazılan cezaların toplamını döndürür. */
export async function freezePenalties(tx: Tx, ids: number[], preview?: Map<number, AccrualPenalty>): Promise<number> {
  if (!ids.length) return 0;
  const map = preview ?? (await previewPenalties(tx, ids));
  let total = 0;
  for (const id of ids) {
    const p = map.get(id);
    if (!p || p.amount == null) continue;
    await tx.execute(sql`update accruals set late_days = ${p.daysLate}, late_penalty = ${p.amount} where id = ${id}`);
    total += p.amount;
  }
  return Math.round(total * 100) / 100;
}
