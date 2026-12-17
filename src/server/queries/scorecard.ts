import "server-only";
import { sql } from "drizzle-orm";
import { cache } from "react";
import { withScope, type Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, diffDays, eachMonth, monthStart, todayIstanbul } from "@/lib/dates";
import { periodDueDate } from "@/domain/periods";
import { buildScorecard, median, type Benchmarks, type Scorecard, type ScorecardInput } from "@/domain/scorecard";
import type { ControlSignal } from "@/domain/signals/types";
import { collectSignals } from "@/server/signals";
import { mallIn, rows } from "./common";

export type LeaseRef = {
  lease_id: number;
  due_day: number;
  unit_id: number;
  tenant_id: number;
  mall_id: number;
  brand: string;
  tenant: string;
  unit_code: string;
  mall: string;
  category: string;
  category_name: string;
  net_m2: number;
  floor: number;
  contract_no: string;
  start_date: string;
  end_date: string;
  reconciliation: string;
  tenant_type: string;
};

type MonthRow = { lease_id: number; month: string; net: number; gross: number; refunds: number; cash: number; card: number; other: number; receipts: number; is_late: boolean };
type RentRow = { lease_id: number; month: string; payable: number; above: boolean };
type PayRow = { lease_id: number; period_start: string; due_date: string; amount: number; paid_amount: number; paid_at: string | null };

export type ScorecardRow = { lease: LeaseRef; input: ScorecardInput; card: Scorecard };

/** Karne penceresi: son kapanmış ay ve geriye 12 ay. */
export function scorecardWindow(today = todayIstanbul()) {
  const last = monthStart(addMonths(today, -1));
  const from12 = addMonths(last, -11);
  return { today, last, from12, months12: eachMonth(from12, last) };
}

async function loadAll(tx: Tx, orgId: number, mallIds: number[]) {
  const w = scorecardWindow();
  const from24 = addMonths(w.from12, -12);
  const leases = await rows<LeaseRef>(
    tx,
    sql`select l.id as lease_id, l.unit_id, l.tenant_id, l.mall_id, b.name as brand, t.legal_name as tenant, u.code as unit_code, m.name as mall,
               c.code as category, c.name as category_name, u.net_m2, u.floor, l.contract_no, l.start_date::text, l.end_date::text, l.reconciliation,
               t.tenant_type::text, l.declaration_due_day as due_day
        from leases l join brands b on b.id = l.brand_id join categories c on c.id = b.category_id join tenants t on t.id = l.tenant_id
        join units u on u.id = l.unit_id join malls m on m.id = l.mall_id
        where ${mallIn("l.mall_id", mallIds)} and l.start_date <= ${w.today} and l.end_date >= ${w.from12}
        order by m.id, u.code`,
  );
  const months = await rows<MonthRow>(
    tx,
    sql`select lease_id, period_start::text as month, sum(net)::float8 as net, sum(gross)::float8 as gross, sum(refunds)::float8 as refunds,
               sum(cash)::float8 as cash, sum(card)::float8 as card, sum(other)::float8 as other, sum(receipt_count)::int as receipts, bool_or(is_late) as is_late
        from declarations
        where is_current and period_type = 'aylik' and ${mallIn("mall_id", mallIds)} and period_start between ${from24} and ${w.last}
        group by lease_id, period_start`,
  );
  const rents = await rows<RentRow>(
    tx,
    sql`select lease_id, period_start::text as month, sum(payable_rent)::float8 as payable, bool_or(turnover_rent > min_rent) as above
        from accruals where kind = 'aylik' and status <> 'iptal' and not declaration_missing and ${mallIn("mall_id", mallIds)} and period_start between ${w.from12} and ${w.last}
        group by lease_id, period_start`,
  );
  const pays = await rows<PayRow>(
    tx,
    // Ödeme yalnız onaylanmış (faturalanmış) tahakkuka bağlanır; taslak tahakkuka bağlı kayıt "zamanında ödendi" sayılmaz.
    sql`select p.lease_id, p.period_start::text, p.due_date::text, p.amount::float8, p.paid_amount::float8, p.paid_at::text
        from rent_payments p left join accruals a on a.id = p.accrual_id
        where ${mallIn("p.mall_id", mallIds)} and (p.due_date >= ${addMonths(w.today, -12)} or p.paid_amount < p.amount)
          and (a.id is null or a.status in ('onaylandi', 'aktarildi'))`,
  );
  const signals = await collectSignals(tx, { orgId, mallIds, from: w.from12, to: w.last });
  return { w, leases, months, rents, pays, signals };
}

function inputsFor(lease: LeaseRef, data: Awaited<ReturnType<typeof loadAll>>, byLease: Map<number, Map<string, MonthRow>>): ScorecardInput {
  const { w } = data;
  const m = byLease.get(lease.lease_id) ?? new Map<string, MonthRow>();
  const pairSum = (list: string[]) => {
    let cur = 0;
    let prev = 0;
    let pairs = 0;
    for (const mo of list) {
      const a = m.get(mo);
      const b = m.get(addMonths(mo, -12));
      if (a && b) {
        cur += a.net;
        prev += b.net;
        pairs++;
      }
    }
    return { cur, prev, pairs };
  };
  const p12 = pairSum(w.months12);
  const p3 = pairSum(w.months12.slice(-3));
  let turnover12 = 0;
  let turnover3 = 0;
  let gross = 0;
  let refunds = 0;
  let cash = 0;
  let paidTotal = 0;
  let receipts = 0;
  let late = 0;
  let missing = 0;
  for (const mo of w.months12) {
    const r = m.get(mo);
    const active = mo >= monthStart(lease.start_date) && mo <= lease.end_date;
    if (!r) {
      // Sözleşmenin kendi beyan son günü (A11): son günü 20 olan kiracı 15'inde "beyan vermedi" sayılmaz.
      if (active && periodDueDate("aylik", mo, lease.due_day ?? 10) < w.today && mo >= monthStart(lease.start_date)) missing++;
      continue;
    }
    turnover12 += r.net;
    if (w.months12.slice(-3).includes(mo)) turnover3 += r.net;
    gross += r.gross;
    refunds += r.refunds;
    cash += r.cash;
    paidTotal += r.cash + r.card + r.other;
    receipts += r.receipts;
    if (r.is_late) late++;
  }
  const rents = data.rents.filter((r) => r.lease_id === lease.lease_id);
  const pays = data.pays.filter((p) => p.lease_id === lease.lease_id);
  let lateWeighted = 0;
  let weight = 0;
  let maxLate = 0;
  let overdue = 0;
  let oldest = 0;
  let overdue30 = 0;
  let overdueInvoices = 0;
  let invoices = 0;
  for (const p of pays) {
    const daysLate = Math.max(0, diffDays(p.paid_at ?? w.today, p.due_date));
    if (p.due_date >= addMonths(w.today, -12) && p.due_date < w.today) {
      invoices++;
      lateWeighted += daysLate * p.amount;
      weight += p.amount;
      maxLate = Math.max(maxLate, daysLate);
    }
    if (p.paid_amount < p.amount - 0.01 && p.due_date < w.today) {
      const age = diffDays(w.today, p.due_date);
      overdue += p.amount - p.paid_amount;
      overdueInvoices++;
      // Gecikme fatura bazında: ihtar (TBK 315) yalnız 30 günü geçen faturalar için önerilir.
      if (age > 30) overdue30 += p.amount - p.paid_amount;
      oldest = Math.max(oldest, age);
    }
  }
  const expiry = Math.floor(diffDays(lease.end_date, w.today) / 30.44);
  return {
    category: lease.category,
    netM2: lease.net_m2,
    turnover12,
    // Yıllık değişim yalnız geçen yılı da beyanlı aylar üzerinden ölçülür (en az 9 ay); karşılık 12 aya ölçeklenir.
    turnoverPrev12: p12.pairs >= 9 && p12.cur > 0 ? (turnover12 * p12.prev) / p12.cur : null,
    turnover3,
    turnoverPrev3: p3.pairs === 3 ? p3.prev : null,
    rent12: rents.reduce((a, r) => a + r.payable, 0),
    monthsAboveBreakpoint: rents.filter((r) => r.above).length,
    monthsDeclared: rents.length,
    cashShare: paidTotal > 0 ? cash / paidTotal : null,
    refundRate: gross > 0 ? refunds / gross : null,
    basket: receipts > 0 ? turnover12 / receipts : null,
    lateDeclarations: late,
    missingDeclarations: missing,
    avgDaysLate: weight > 0 ? lateWeighted / weight : 0,
    maxDaysLate: maxLate,
    overdueAmount: Math.round(overdue * 100) / 100,
    overdue30Amount: Math.round(overdue30 * 100) / 100,
    overdueInvoices,
    oldestOverdueDays: oldest,
    invoices12: invoices,
    monthsToExpiry: expiry,
  };
}

/** Kategori medyanları: yıllık değişim, m² verimi, kira/ciro, nakit payı, iade oranı, sepet. */
function benchmarksOf(rowsIn: { lease: LeaseRef; input: ScorecardInput }[]): Map<string, Benchmarks> {
  const byCat = new Map<string, ScorecardInput[]>();
  for (const r of rowsIn) byCat.set(r.lease.category, [...(byCat.get(r.lease.category) ?? []), r.input]);
  const out = new Map<string, Benchmarks>();
  for (const [cat, list] of byCat) {
    out.set(cat, {
      m2Sales: median(list.map((i) => (i.netM2 > 0 && i.monthsDeclared >= 6 ? i.turnover12 / i.netM2 / Math.max(1, i.monthsDeclared) : null))),
      ocr: median(list.map((i) => (i.turnover12 > 0 ? i.rent12 / i.turnover12 : null))),
      yoy: median(list.map((i) => (i.turnoverPrev12 ? i.turnover12 / i.turnoverPrev12 - 1 : null))),
      cashShare: median(list.map((i) => i.cashShare)),
      refundRate: median(list.map((i) => i.refundRate)),
      basket: median(list.map((i) => i.basket)),
    });
  }
  return out;
}

const linksFor = (l: LeaseRef) => ({
  case: `/magazalar/${l.unit_id}`,
  legal: `/hukuki?sozlesme=${l.lease_id}`,
  leasing: `/sozlesmeler/${l.lease_id}`,
});

/**
 * Tüm sözleşmelerin karnesi. Kıyaslar kullanıcının yetkili olduğu tüm AVM'lerden hesaplanır,
 * liste ekrandaki AVM seçimine göre süzülür.
 */
export const getScorecards = cache(async (user: AuthUser, selectedMallIds: number[]) => {
  return withScope(user.scope, async (tx) => {
    const data = await loadAll(tx, user.orgId, user.mallIds);
    const byLease = new Map<number, Map<string, MonthRow>>();
    for (const r of data.months) {
      if (!byLease.has(r.lease_id)) byLease.set(r.lease_id, new Map());
      byLease.get(r.lease_id)!.set(r.month, r);
    }
    const base = data.leases.map((lease) => ({ lease, input: inputsFor(lease, data, byLease) }));
    const bench = benchmarksOf(base);
    const signalsByLease = new Map<number, ControlSignal[]>();
    for (const s of data.signals) signalsByLease.set(s.leaseId, [...(signalsByLease.get(s.leaseId) ?? []), s]);
    const list: ScorecardRow[] = base
      .filter((r) => selectedMallIds.includes(r.lease.mall_id))
      .map((r) => ({ ...r, card: buildScorecard(r.input, bench.get(r.lease.category)!, signalsByLease.get(r.lease.lease_id) ?? [], linksFor(r.lease)) }));
    return { window: data.w, list, benchmarks: bench };
  });
});

/** Tek sözleşmenin karnesi, aylık seri ve ödeme geçmişiyle. */
export async function getScorecard(user: AuthUser, leaseId: number) {
  const all = await getScorecards(user, user.mallIds);
  const row = all.list.find((r) => r.lease.lease_id === leaseId);
  if (!row) return null;
  return withScope(user.scope, async (tx) => {
    const w = all.window;
    const from = addMonths(w.last, -23);
    const monthly = await rows<{ month: string; net: number; rent: number | null; min_rent: number | null }>(
      tx,
      sql`select d.period_start::text as month, d.net::float8 as net, a.payable_rent::float8 as rent, a.min_rent::float8 as min_rent
          from declarations d left join accruals a on a.lease_id = d.lease_id and a.kind = 'aylik' and a.period_start = d.period_start
          where d.lease_id = ${leaseId} and d.is_current and d.period_type = 'aylik' and d.period_start between ${from} and ${w.last}
          order by d.period_start`,
    );
    const payments = await rows<{ invoice_no: string | null; period_start: string; due_date: string; amount: number; paid_amount: number; paid_at: string | null }>(
      tx,
      sql`select invoice_no, period_start::text, due_date::text, amount::float8, paid_amount::float8, paid_at::text
          from rent_payments where lease_id = ${leaseId} order by due_date desc limit 12`,
    );
    const rank = all.list
      .filter((r) => r.lease.category === row.lease.category)
      .sort((a, b) => b.card.score - a.card.score)
      .findIndex((r) => r.lease.lease_id === leaseId);
    const peers = all.list.filter((r) => r.lease.category === row.lease.category).length;
    return { ...row, monthly, payments, window: w, benchmark: all.benchmarks.get(row.lease.category)!, rank: rank + 1, peers };
  });
}
