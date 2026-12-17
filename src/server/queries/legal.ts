import "server-only";
import { sql } from "drizzle-orm";
import { withScope, type Tx } from "@/db/scoped";
import type { LegalItem } from "@/db/schema";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, diffDays, monthStart, todayIstanbul } from "@/lib/dates";
import { formatMonth } from "@/lib/format";
import { claimTotals, justifiedNotices, OPEN_STATUSES, type ClaimTotals, type LegalKind, type LegalStatus } from "@/domain/legal";
import { formatRate, latePenalty, PENALTY_BASIS_LABELS, termsOf, type PenaltyTerms } from "@/domain/penalty";
import { mallIn, one, rows } from "./common";

export type LeaseInfo = {
  lease_id: number;
  mall_id: number;
  tenant_id: number;
  unit_id: number;
  brand: string;
  unit_code: string;
  mall: string;
  org: string;
  tenant: string;
  tax_no: string | null;
  tax_office: string | null;
  contract_no: string;
  start_date: string;
  end_date: string;
  declaration_due_day: number;
  late_penalty: string | null;
};

/** İhtar kaleminde cezanın sözleşmedeki dayanağı. */
function penaltyText(t: PenaltyTerms, amount: number) {
  if (t.method === "yok") return "sözleşmede ceza yok";
  const daily = t.method === "gunluk_oran" || t.method === "gunluk_sabit" ? ", günlük" : "";
  const how = t.method === "sabit" || t.method === "gunluk_sabit" ? `sabit ${t.amount?.toLocaleString("tr-TR")}\u00a0₺${daily}` : `${PENALTY_BASIS_LABELS[t.basis].toLocaleLowerCase("tr-TR")} × ${formatRate(t.rate ?? 0)}${daily}`;
  return amount > 0 ? `sözleşme cezası: ${how}` : `ceza yok (${how})`;
}

export type LegalCandidate = {
  key: string;
  kind: LegalKind;
  lease: LeaseInfo;
  caseId: number | null;
  items: LegalItem[];
  amount: number;
  reason: string;
  turnoverGap: number | null;
};

const leaseCols = sql`l.id as lease_id, l.mall_id, l.tenant_id, l.unit_id, b.name as brand, u.code as unit_code, m.name as mall, o.name as org,
  t.legal_name as tenant, t.tax_no, t.tax_office, l.contract_no, l.start_date::text, l.end_date::text, l.declaration_due_day, l.late_penalty`;
const leaseJoins = sql`join brands b on b.id = l.brand_id join units u on u.id = l.unit_id join malls m on m.id = l.mall_id
  join organizations o on o.id = m.org_id join tenants t on t.id = l.tenant_id`;

/**
 * Hukuki takip adayları: vadesi 30 günü geçmiş kira, geç ya da verilmemiş beyan (cezai şart) ve
 * denetimde doğrulanmış eksik beyan. Aynı türde açık dosyası olan sözleşme aday sayılmaz.
 */
export async function legalCandidates(tx: Tx, mallIds: number[], today: string, leaseId?: number): Promise<LegalCandidate[]> {
  const leaseFilter = leaseId ? sql`and l.id = ${leaseId}` : sql``;
  const open = await rows<{ lease_id: number; kind: LegalKind; case_id: number | null; items: LegalItem[] }>(
    tx,
    sql`select lease_id, kind::text, case_id, items from legal_files where ${mallIn("mall_id", mallIds)}
        and status = any(${sql.raw(`array[${OPEN_STATUSES.map((s) => `'${s}'`).join(",")}]::hukuk_durumu[]`)})`,
  );
  const allFiles = await rows<{ case_id: number }>(tx, sql`select case_id from legal_files where case_id is not null and ${mallIn("mall_id", mallIds)}`);
  const hasOpen = (lease: number, kind: LegalKind) => open.some((f) => f.lease_id === lease && f.kind === kind);
  const usedCases = new Set(allFiles.map((f) => f.case_id));

  const unpaid = await rows<LeaseInfo & { period_start: string; invoice_no: string | null; due_date: string; open_amount: number }>(
    tx,
    sql`select ${leaseCols}, p.period_start::text, p.invoice_no, p.due_date::text, (p.amount - p.paid_amount)::float8 as open_amount
        from rent_payments p join leases l on l.id = p.lease_id ${leaseJoins}
        where ${mallIn("p.mall_id", mallIds)} and p.paid_amount < p.amount and p.due_date < ${today} ${leaseFilter}
        order by l.id, p.due_date`,
  );

  const last = monthStart(addMonths(today, -1));
  const from = addMonths(last, -11);
  type DeclRow = LeaseInfo & {
    month: string;
    due: string;
    submitted: string | null;
    min_rent: number | null;
    pen_method: string;
    pen_basis: string;
    pen_rate: number | null;
    pen_amount: number | null;
    pen_grace: number;
    pen_cap: number | null;
    acc_status: string | null;
    acc_penalty: number | null;
    acc_turnover_rent: number | null;
    acc_payable: number | null;
    acc_turnover: number | null;
    acc_missing: boolean | null;
  };
  const declarations = await rows<DeclRow>(
    tx,
    sql`with ay as (select generate_series(${from}::date, ${last}::date, interval '1 month')::date as month)
        select ${leaseCols}, ay.month::text, (ay.month + interval '1 month' + (l.declaration_due_day - 1) * interval '1 day')::date::text as due,
               (coalesce(d.first_submitted_at, d.submitted_at) at time zone 'Europe/Istanbul')::date::text as submitted, lt.min_rent_monthly::float8 as min_rent,
               l.late_penalty_method as pen_method, l.late_penalty_basis as pen_basis, l.late_penalty_rate::float8 as pen_rate,
               l.late_penalty_amount::float8 as pen_amount, l.late_penalty_grace_days as pen_grace, l.late_penalty_cap::float8 as pen_cap,
               a.status::text as acc_status, a.late_penalty::float8 as acc_penalty, a.turnover_rent::float8 as acc_turnover_rent,
               a.payable_rent::float8 as acc_payable, a.turnover::float8 as acc_turnover, a.declaration_missing as acc_missing
        from leases l cross join ay ${leaseJoins}
        left join declarations d on d.lease_id = l.id and d.period_type = 'aylik' and d.period_start = ay.month and d.is_current
        left join accruals a on a.lease_id = l.id and a.kind = 'aylik' and a.period_start = ay.month
        left join lateral (
          select min_rent_monthly from lease_terms x
          where x.lease_id = l.id and x.valid_from <= (ay.month + interval '1 month - 1 day')::date and (x.valid_to is null or x.valid_to >= ay.month)
          order by x.valid_from desc limit 1
        ) lt on true
        where ${mallIn("l.mall_id", mallIds)} and l.start_date <= ay.month and l.end_date >= ay.month ${leaseFilter}
          and ((d.id is null and (ay.month + interval '1 month' + (l.declaration_due_day - 1) * interval '1 day')::date < ${today}) or d.is_late)
        order by l.id, ay.month`,
  );

  const verified = await rows<LeaseInfo & { case_id: number; month: string; month_to: string | null; additional_rent: number; additional_turnover: number | null; closed: string; invoiced: boolean }>(
    tx,
    sql`select ${leaseCols}, c.id as case_id, c.month::text, c.month_to::text, c.additional_rent::float8, c.additional_turnover::float8,
               (c.closed_at at time zone 'Europe/Istanbul')::date::text as closed,
               exists (select 1 from accruals a where a.case_id = c.id and a.status = 'aktarildi') as invoiced
        from cases c join leases l on l.id = c.lease_id ${leaseJoins}
        where ${mallIn("c.mall_id", mallIds)} and c.status = 'kapandi' and c.decision in ('dogrulandi', 'kismen_dogrulandi') and c.additional_rent > 0 ${leaseFilter}
        order by c.closed_at desc`,
  );

  const out: LegalCandidate[] = [];
  const group = <T extends { lease_id: number }>(list: T[]) => {
    const g = new Map<number, T[]>();
    for (const r of list) g.set(r.lease_id, [...(g.get(r.lease_id) ?? []), r]);
    return g;
  };

  // Açık ödeme dosyasındaki faturalar yeniden aday olmaz; dosyadan sonra vadesi geçenler yeni (ikinci) ihtara konu olabilir.
  const covered = new Set(open.filter((f) => f.kind === "odeme_ihtari").flatMap((f) => f.items.map((i) => `${f.lease_id}|${i.period}`)));
  for (const [lid, all] of group(unpaid)) {
    // Aday listesinde yalnız vadesi 30 günü geçmiş faturalar; sözleşmeden elle açılan dosyada vadesi geçen tüm faturalar.
    const list = all.filter((r) => !covered.has(`${lid}|${r.period_start}`) && (leaseId || diffDays(today, r.due_date) >= 30));
    if (!list.length) continue;
    const oldest = Math.max(...list.map((r) => diffDays(today, r.due_date)));
    const items: LegalItem[] = list.map((r) => ({ label: `${formatMonth(r.period_start)} kira faturası${r.invoice_no ? ` (${r.invoice_no})` : ""}`, period: r.period_start, due: r.due_date, amount: Math.round(r.open_amount * 100) / 100, kind: "kira" }));
    const amount = items.reduce((a, i) => a + i.amount, 0);
    const again = list.length < all.length ? "; önceki ihtar dışındaki faturalar (ikinci ihtar, TBK 352/2)" : "";
    out.push({ key: `odeme-${lid}`, kind: "odeme_ihtari", lease: list[0], caseId: null, items, amount, reason: `${list.length} fatura, en eskisi ${oldest} gündür ödenmedi${again}`, turnoverGap: null });
  }

  // Geç beyan cezası sözleşmedeki ceza maddesinden (yöntem, matrah, hoşgörü, üst sınır) hesaplanır; madde yoksa ceza istenmez.
  // ERP ile faturalanmış (onaylı/aktarılmış tahakkukta dondurulmuş) ceza yeniden istenmez: ödenmezse kira faturası olarak ödeme ihtarına girer.
  for (const [lid, list] of group(declarations)) {
    if (hasOpen(lid, "beyan_ihtari")) continue;
    const terms = termsOf(list[0]);
    const items: LegalItem[] = [];
    let missing = 0;
    let billed = 0;
    for (const r of list) {
      const daysLate = diffDays(r.submitted ?? today, r.due);
      const frozen = (r.acc_status === "onaylandi" || r.acc_status === "aktarildi") && (r.acc_penalty ?? 0) > 0;
      if (frozen) {
        billed++;
        continue;
      }
      const declared = !!r.submitted && r.acc_missing === false;
      const p = latePenalty(terms, {
        daysLate,
        minRent: r.min_rent ?? 0,
        turnoverRent: declared ? r.acc_turnover_rent : null,
        payableRent: declared ? r.acc_payable : null,
        netTurnover: declared ? r.acc_turnover : null,
      });
      const amount = p.amount ?? 0;
      // Verilmiş ama cezası olmayan (hoşgörü içinde ya da maddesiz) geç beyan ihtara girmez; verilmemiş beyan her zaman girer.
      if (r.submitted && amount <= 0) continue;
      if (!r.submitted) missing++;
      const state = r.submitted ? `${daysLate} gün geç verildi` : `verilmedi (${Math.max(0, daysLate)} gün)`;
      items.push({ label: `${formatMonth(r.month)} beyanı ${state} · ${p.amount == null ? "ceza matrahı beyan gelince hesaplanır" : penaltyText(terms, p.amount)}`, period: r.month, due: null, amount, kind: "ceza" });
    }
    if (!items.length) continue;
    const late = items.length - missing;
    if (!leaseId && missing === 0 && items.length < 2) continue;
    const amount = items.reduce((a, i) => a + i.amount, 0);
    out.push({
      key: `beyan-${lid}`,
      kind: "beyan_ihtari",
      lease: list[0],
      caseId: null,
      items,
      amount,
      reason: `${late} geç, ${missing} verilmemiş beyan (son 12 ay)${terms.method === "yok" ? " · sözleşmede ceza maddesi yok" : ""}${billed ? ` · ${billed} ayın cezası ERP'ye aktarıldı` : ""}`,
      turnoverGap: null,
    });
  }

  for (const c of verified) {
    if (usedCases.has(c.case_id)) continue;
    const period = `${formatMonth(c.month, true)}${c.month_to && c.month_to !== c.month ? `–${formatMonth(c.month_to, true)}` : ""}`;
    out.push({
      key: `vaka-${c.case_id}`,
      kind: "eksik_beyan",
      lease: c,
      caseId: c.case_id,
      items: [{ label: `Vaka #${c.case_id} kira farkı (${period})`, period: c.month, due: c.closed, amount: c.additional_rent, kind: "fark" }],
      amount: c.additional_rent,
      reason: `Vaka #${c.case_id} denetimde doğrulandı (${period})${c.invoiced ? " · fark faturalandı" : " · fark henüz faturalanmadı: ihtar ERP aktarımından sonra gönderilir"}`,
      turnoverGap: c.additional_turnover,
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

export type LegalFileRow = LeaseInfo & {
  id: number;
  case_id: number | null;
  kind: LegalKind;
  status: LegalStatus;
  title: string;
  items: LegalItem[];
  principal: number;
  penalty: number;
  interest_rate: number;
  notice_days: number;
  notice_text: string;
  notary: string | null;
  sent_at: string | null;
  served_at: string | null;
  deadline: string | null;
  closed_at: string | null;
  created_at: string;
  paid: number;
};

const fileCols = sql`f.id, f.case_id, f.kind::text, f.status::text, f.title, f.items, f.principal::float8, f.penalty::float8, f.interest_rate::float8, f.notice_days,
  f.notice_text, f.notary, f.sent_at::text, f.served_at::text, f.deadline::text, f.closed_at::text, f.created_at::text,
  coalesce((select sum(e.amount) from legal_events e where e.file_id = f.id and e.kind = 'tahsilat'), 0)::float8 as paid`;

const totalsOf = (f: LegalFileRow, today: string, payments: { amount: number; date: string }[]): ClaimTotals =>
  claimTotals({ items: f.items, interestRate: f.interest_rate, status: f.status, closedAt: f.closed_at }, payments, today);

/** Hukuki dosyalar ve takip adayları. */
export async function getLegalOverview(user: AuthUser, mallIds: number[], leaseId?: number) {
  const today = todayIstanbul();
  return withScope(user.scope, async (tx) => {
    const files = await rows<LegalFileRow>(
      tx,
      sql`select ${fileCols}, ${leaseCols} from legal_files f join leases l on l.id = f.lease_id ${leaseJoins}
          where ${mallIn("f.mall_id", mallIds)} ${leaseId ? sql`and f.lease_id = ${leaseId}` : sql``} order by f.created_at desc`,
    );
    const candidates = await legalCandidates(tx, mallIds, today, leaseId);
    const lease = leaseId ? await one<LeaseInfo>(tx, sql`select ${leaseCols} from leases l ${leaseJoins} where l.id = ${leaseId}`) : null;
    return {
      today,
      lease,
      candidates,
      files: files.map((f) => ({ ...f, totals: totalsOf(f, today, f.paid ? [{ amount: f.paid, date: today }] : []) })),
    };
  });
}

export type LegalEventRow = { id: number; kind: string; body: string; amount: number | null; event_date: string; created_at: string; user_name: string | null };

/** Tek dosya: alacak dökümü, olay geçmişi ve aynı sözleşmenin diğer dosyaları (TBK 352/2). */
export async function getLegalFile(user: AuthUser, id: number) {
  const today = todayIstanbul();
  return withScope(user.scope, async (tx) => {
    const f = await one<LegalFileRow>(tx, sql`select ${fileCols}, ${leaseCols} from legal_files f join leases l on l.id = f.lease_id ${leaseJoins} where f.id = ${id}`);
    if (!f) return null;
    const events = await rows<LegalEventRow>(
      tx,
      sql`select e.id, e.kind, e.body, e.amount::float8, e.event_date::text, e.created_at::text, u.name as user_name
          from legal_events e left join users u on u.id = e.created_by where e.file_id = ${id} order by e.event_date, e.id`,
    );
    const siblings = await rows<{ id: number; kind: LegalKind; status: LegalStatus; served_at: string | null; title: string }>(
      tx,
      sql`select id, kind::text, status::text, served_at::text, title from legal_files where lease_id = ${f.lease_id} order by created_at`,
    );
    const payments = events.filter((e) => e.kind === "tahsilat" && e.amount).map((e) => ({ amount: e.amount!, date: e.event_date }));
    const notices = justifiedNotices(
      f.start_date,
      siblings.map((s) => ({ kind: s.kind, servedAt: s.served_at })),
      f.served_at ?? today,
    );
    // Eksik beyan ihtarı, vakanın kira farkı faturalanmadan (ERP'ye aktarılmadan) gönderilmez.
    const invoiced = f.case_id
      ? Boolean((await one<{ ok: boolean }>(tx, sql`select exists (select 1 from accruals where case_id = ${f.case_id} and status = 'aktarildi') as ok`))?.ok)
      : true;
    return { file: f, events, siblings, totals: totalsOf(f, today, payments), notices, today, invoiced };
  });
}
