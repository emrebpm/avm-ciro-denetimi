import "server-only";
/**
 * Tahakkuk defteri: aylık ciro kirası, yıl sonu mutabakatı, denetim farkı ve beyan düzeltmesi aynı hizmetten yazılır.
 *
 * - Faturalanacak tutar her kayıtta `additional_rent` alanıdır (işaretli). Yıl sonu kaydında önceki faturalar bu alana
 *   zaten düşülmüştür; ERP dosyası ve ekran ayrıca düşmez (çifte düşüm hatası).
 * - Taslak kayıt yeniden hesaplanır. Onaylı ya da ERP'ye aktarılmış kayda dokunulmaz: fark, özgün kayda bağlı
 *   "düzeltme" kaydı olarak (artı ya da eksi) yazılır.
 * - Denetim farkı sözleşme-ay başına tek kayıttır: vaka kararı ve belge mutabakatı aynı ayı ikinci kez tahakkuk etmez;
 *   eşzamanlı iki işlem işlem kilidiyle sıraya girer.
 */
import { sql } from "drizzle-orm";
import type { Tx } from "@/db/scoped";
import type { RentTier, TurnoverDefinition } from "@/db/schema";
import { annualRent, calculateRent, contractTurnover, round2, type AnnualSegment } from "@/domain/rent";
import { eachMonth, monthEnd, monthStart, todayIstanbul } from "@/lib/dates";
import { rows, one } from "@/server/queries/common";
import type { recalculate } from "@/domain/reconciliation/recalc";

export class AccrualBasisError extends Error {}

export const AUDIT_CALCULATION_VERSION = 1;
type LeaseRow = {
  id: number;
  mall_id: number;
  tenant_id: number;
  unit_id: number;
  start_date: string;
  end_date: string;
  reconciliation: string;
  definition: TurnoverDefinition;
};

type TermRow = { valid_from: string; valid_to: string | null; min_rent: number; tiers: RentTier[] };

type AccrualRef = { id: number; status: string; kind: string; case_id: number | null; period_start: string; period_end: string; additional_rent: number; turnover: number; origin: string | null };

/** Faturalanacak (işaretli) tutar: ERP dosyası, finans ekranı ve parti toplamı bu tek tanımı kullanır. */
export function billable(a: { additional_rent: number }): number {
  return round2(a.additional_rent);
}

async function loadLease(tx: Tx, leaseId: number) {
  return one<LeaseRow>(
    tx,
    sql`select id, mall_id, tenant_id, unit_id, start_date::text, end_date::text, reconciliation, turnover_definition as definition from leases where id = ${leaseId}`,
  );
}

async function loadTerms(tx: Tx, leaseId: number) {
  return rows<TermRow>(tx, sql`select valid_from::text, valid_to::text, min_rent_monthly::float8 as min_rent, tiers from lease_terms where lease_id = ${leaseId} order by valid_from`);
}

/** Ayın son günü geçerli olan sözleşme koşulu (yoksa null). */
export function termFor(terms: TermRow[], month: string): TermRow | null {
  const end = monthEnd(month);
  return [...terms].reverse().find((t) => t.valid_from <= end && (!t.valid_to || t.valid_to >= month)) ?? null;
}

async function lockKey(tx: Tx, key: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
}

export function lockAccrualYear(tx: Tx, leaseId: number, year: string) {
  return lockKey(tx, `yil_sonu:${leaseId}:${year}`);
}

export type SyncResult = { action: "yok" | "olusturuldu" | "guncellendi" | "fark" | "degismedi"; id?: number; delta?: number };

/**
 * Bir sözleşme-ayın aylık tahakkukunu güncel beyandan yeniden kurar. Portal, Excel, API, veri aktarımı ve düzeltme onayı
 * çağırır. Beyan yoksa ve kayıt da yoksa (ay kapanmışsa) "beyan bekleniyor" satırı açılır.
 */
export async function syncMonthlyAccrual(tx: Tx, leaseId: number, month: string, opts: { origin?: string; userId?: number | null; createMissing?: boolean } = {}): Promise<SyncResult> {
  month = monthStart(month);
  const today = todayIstanbul();
  if (monthEnd(month) >= today) return { action: "yok" };
  const lease = await loadLease(tx, leaseId);
  if (!lease || lease.start_date > monthEnd(month) || lease.end_date < month) return { action: "yok" };
  const term = termFor(await loadTerms(tx, leaseId), month);
  if (!term) return { action: "yok" };
  if (lease.reconciliation === "yillik") await lockAccrualYear(tx, leaseId, month.slice(0, 4));
  await lockKey(tx, `aylik:${leaseId}:${month}`);

  const decl = await one<{ net: number; refunds: number; discounts: number }>(
    tx,
    sql`select net::float8, refunds::float8, discounts::float8 from declarations where lease_id = ${leaseId} and period_type = 'aylik' and period_start = ${month} and is_current limit 1`,
  );
  const existing = await one<AccrualRef>(
    tx,
    sql`select id, status::text, kind::text, case_id, period_start::text, period_end::text, additional_rent::float8, turnover::float8, origin
        from accruals where lease_id = ${leaseId} and kind = 'aylik' and period_start = ${month} limit 1`,
  );
  const minRent = term.min_rent;
  let values: { turnover: number; minRent: number; turnoverRent: number; payableRent: number; additionalRent: number; declarationMissing: boolean };
  if (!decl) {
    if (existing || !opts.createMissing) return { action: existing ? "degismedi" : "yok", id: existing?.id };
    values = { turnover: 0, minRent, turnoverRent: 0, payableRent: minRent, additionalRent: 0, declarationMissing: true };
  } else {
    const turnover = contractTurnover(decl, lease.definition);
    const calc = calculateRent(turnover, minRent, term.tiers);
    // Yıllık mutabakatlı sözleşmede ay içinde asgari kira faturalanır; ciro kirası yıl sonunda hesaplanır.
    const yearly = lease.reconciliation === "yillik";
    values = {
      turnover: calc.turnover,
      minRent: calc.minRent,
      turnoverRent: calc.turnoverRent,
      payableRent: yearly ? calc.minRent : calc.payableRent,
      additionalRent: yearly ? 0 : calc.additionalRent,
      declarationMissing: false,
    };
    if (!yearly) {
      // Aynı ayın denetim farkı ayrıca faturalanıyor (F2): beyan düzeltmesi o farkı ikinci kez yazmaz. Ayın ek kirası en az
      // denetim anındaki beyana göre ek kiradır; düzeltme ancak denetim farkını aşan kısmı ekler.
      const audits = await effectiveAudits(tx, leaseId, month, monthEnd(month));
      const auditRent = round2(audits.reduce((s, a) => s + shareOf(a, month), 0));
      if (Math.abs(auditRent) >= 0.01) {
        const atAudit = await one<{ net: number; refunds: number; discounts: number }>(
          tx,
          sql`select net::float8, refunds::float8, discounts::float8 from declarations where lease_id = ${leaseId} and period_type = 'aylik' and period_start = ${month}
                and submitted_at <= ${audits[0].created_at}::timestamptz order by version desc limit 1`,
        );
        const base = calculateRent(contractTurnover(atAudit ?? decl, lease.definition), minRent, term.tiers).additionalRent;
        const additional = round2(Math.max(calc.additionalRent - auditRent, base));
        values.additionalRent = additional;
        values.payableRent = round2(calc.minRent + additional);
      }
    }
  }

  if (!existing) {
    const [r] = await rows<{ id: number }>(
      tx,
      sql`insert into accruals (mall_id, tenant_id, lease_id, unit_id, kind, period_start, period_end, turnover, min_rent, turnover_rent, payable_rent,
                                additional_rent, declaration_missing, status, origin)
          values (${lease.mall_id}, ${lease.tenant_id}, ${leaseId}, ${lease.unit_id}, 'aylik', ${month}, ${monthEnd(month)}, ${values.turnover}, ${values.minRent},
                  ${values.turnoverRent}, ${values.payableRent}, ${values.additionalRent}, ${values.declarationMissing}, 'taslak', ${opts.origin ?? "beyan"})
          returning id`,
    );
    return { action: "olusturuldu", id: r.id };
  }
  if (existing.status === "taslak") {
    await tx.execute(
      sql`update accruals set turnover = ${values.turnover}, min_rent = ${values.minRent}, turnover_rent = ${values.turnoverRent}, payable_rent = ${values.payableRent},
                 additional_rent = ${values.additionalRent}, declaration_missing = ${values.declarationMissing}, origin = coalesce(origin, ${opts.origin ?? "yeniden_hesap"})
          where id = ${existing.id}`,
    );
    return { action: "guncellendi", id: existing.id };
  }
  if (existing.status === "iptal") return { action: "degismedi", id: existing.id };
  // Onaylı / aktarılmış: fark, özgün kayda bağlı düzeltme kaydı olur.
  return writeDifference(tx, lease, existing, { ...values, month, periodEnd: monthEnd(month) }, opts.origin ?? "duzeltme");
}

/**
 * Onaylı kayıt ile yeniden hesaplanan tutar arasındaki farkı düzeltme kaydına yazar. Aynı özgün kayda bağlı taslak düzeltme
 * varsa o güncellenir (fark yeniden hesaplanır); onaylı düzeltmeler faturalanmış sayılır.
 *
 * Ters kayıt ayrı bir satırdır ve tutarı sabittir (B01): burada asla güncellenmez, taslak düzeltme olarak seçilmez.
 * İptal edilmemiş ters kaydı olan kayıt (özgün ya da düzeltme) artık faturalanmış sayılmaz; yeni fark onun yerine geçer.
 */
async function writeDifference(
  tx: Tx,
  lease: LeaseRow,
  original: AccrualRef,
  values: { turnover: number; minRent: number; turnoverRent: number; payableRent: number; additionalRent: number; month: string; periodEnd: string },
  origin: string,
): Promise<SyncResult> {
  const children = await rows<{ id: number; status: string; additional_rent: number; origin: string | null; reversed: boolean }>(
    tx,
    sql`select a.id, a.status::text, a.additional_rent::float8, a.origin, not ${NOT_REVERSED} as reversed
        from accruals a where a.ref_accrual_id = ${original.id} and a.kind = 'duzeltme' and a.status <> 'iptal' order by a.id`,
  );
  const originalReversed = children.some((c) => c.origin === "ters_kayit");
  const adjustments = children.filter((c) => c.origin !== "ters_kayit");
  const billed = round2(
    (originalReversed ? 0 : original.additional_rent) + adjustments.filter((c) => c.status !== "taslak" && !c.reversed).reduce((s, c) => s + c.additional_rent, 0),
  );
  const delta = round2(values.additionalRent - billed);
  const draft = adjustments.find((c) => c.status === "taslak");
  const note = `${original.kind === "yil_sonu" ? "Yıl sonu" : "Aylık"} tahakkuk #${original.id} onaylıydı; yeniden hesaplanan ek kira ${values.additionalRent.toLocaleString("tr-TR")}\u00a0₺, faturalanan ${billed.toLocaleString("tr-TR")}\u00a0₺.`;
  if (Math.abs(delta) < 0.01) {
    if (draft) await tx.execute(sql`update accruals set status = 'iptal', cancelled_at = now(), note = ${"Fark kalmadı; " + note} where id = ${draft.id}`);
    return { action: "degismedi", id: original.id };
  }
  if (draft) {
    await tx.execute(
      sql`update accruals set turnover = ${values.turnover}, min_rent = ${values.minRent}, turnover_rent = ${values.turnoverRent}, payable_rent = ${delta},
                 additional_rent = ${delta}, note = ${note} where id = ${draft.id}`,
    );
    return { action: "fark", id: draft.id, delta };
  }
  const [r] = await rows<{ id: number }>(
    tx,
    sql`insert into accruals (mall_id, tenant_id, lease_id, unit_id, kind, period_start, period_end, turnover, min_rent, turnover_rent, payable_rent,
                              additional_rent, status, origin, ref_accrual_id, note)
        values (${lease.mall_id}, ${lease.tenant_id}, ${lease.id}, ${lease.unit_id}, 'duzeltme', ${values.month}, ${values.periodEnd}, ${values.turnover},
                ${values.minRent}, ${values.turnoverRent}, ${delta}, ${delta}, 'taslak', ${origin}, ${original.id}, ${note})
        returning id`,
  );
  return { action: "fark", id: r.id, delta };
}

/**
 * Yıllık mutabakatlı sözleşmenin yıl sonu tahakkuku: yıllık beyan (yoksa aylık beyanların sözleşme matrahı toplamı),
 * yılın asgari kiraları toplamı ve 12 ile ölçeklenen kademeler. Yıl sonu kaydında yılın asgari kirası (ERP'nin sözleşme
 * faturası) ve bu sistemden faturalanmış ek kira düşülür (syncYearEndAccrual).
 */
async function loadAnnualBasis(tx: Tx, lease: LeaseRow, terms: TermRow[], year: number, asOf?: string) {
  const yStart = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  const months = eachMonth(lease.start_date > yStart ? monthStart(lease.start_date) : yStart, lease.end_date < yEnd ? monthStart(lease.end_date) : `${year}-12-01`);
  const last = months.at(-1);
  if (!last) return null;
  // asOf verilirse beyanların o andaki sürümü okunur (denetim farkının hangi beyana göre hesaplandığını bulmak için).
  const version = asOf ? sql`submitted_at <= ${asOf}::timestamptz` : sql`is_current`;
  const monthly = await rows<{ m: string; net: number; refunds: number; discounts: number }>(
    tx,
    sql`select distinct on (period_start) period_start::text as m, net::float8, refunds::float8, discounts::float8 from declarations
        where lease_id = ${lease.id} and period_type = 'aylik' and ${version} and period_start between ${months[0]} and ${last}
        order by period_start, version desc`,
  );
  const yearly = await one<{ net: number; refunds: number; discounts: number }>(
    tx,
    sql`select net::float8, refunds::float8, discounts::float8 from declarations where lease_id = ${lease.id} and period_type = 'yillik' and ${version} and period_start = ${yStart}
        order by version desc limit 1`,
  );
  const byMonth = new Map(monthly.map((r) => [r.m, r]));
  const missingMonths = months.filter((m) => !byMonth.has(m)).length;
  const turnover = yearly ? contractTurnover(yearly, lease.definition) : monthly.reduce((s, r) => s + contractTurnover(r, lease.definition), 0);
  const monthlyTerms = months.map((month) => termFor(terms, month));
  if (monthlyTerms.some((t) => !t)) return null;
  const minRent = monthlyTerms.reduce((sum, t) => sum + (t?.min_rent ?? 0), 0);
  // Kira koşulu yıl içinde değiştiyse her koşul kendi aylarının eşiğini taşır (F5); ağırlık o ayların beyanı.
  const segments: AnnualSegment[] = [];
  monthlyTerms.forEach((t, i) => {
    const last = segments.at(-1) as (AnnualSegment & { term?: TermRow }) | undefined;
    const w = byMonth.has(months[i]) ? contractTurnover(byMonth.get(months[i])!, lease.definition) : 0;
    if (last && last.term === t) {
      last.months++;
      last.weight += w;
    } else segments.push({ months: 1, tiers: t!.tiers, weight: w, term: t! } as AnnualSegment & { term: TermRow });
  });
  // Ayın hangi koşul dönemine düştüğü: ayı bilinen ek ciro (denetim farkı) o dönemin matrahına eklenir (B03).
  const monthSegment = new Map<string, number>();
  let k = -1;
  monthlyTerms.forEach((t, i) => {
    if (i === 0 || monthlyTerms[i - 1] !== t) k++;
    monthSegment.set(months[i], k);
  });
  return {
    turnover, missingMonths, declarationMissing: !yearly && missingMonths > 0, minRent, monthSegment,
    segments: segments.map(({ months: m, tiers, weight }) => ({ months: m, tiers, weight })),
  };
}

/** Ters kaydı (iptal edilmemiş) olan tahakkuk artık geçerli sayılmaz. */
const NOT_REVERSED = sql`not exists (select 1 from accruals r where r.ref_accrual_id = a.id and r.origin = 'ters_kayit' and r.status <> 'iptal')`;

/** Dönemin geçerli denetim farkları: iptal edilmemiş, ters kayıtla kapatılmamış (taslaklar dahil, temkinli). */
async function effectiveAudits(tx: Tx, leaseId: number, from: string, to: string) {
  return rows<AccrualRef & { created_at: string }>(
    tx,
    sql`select a.id, a.status::text, a.kind::text, a.case_id, a.period_start::text, a.period_end::text, a.additional_rent::float8, a.turnover::float8, a.origin,
               a.created_at::text
        from accruals a where a.lease_id = ${leaseId} and a.kind = 'denetim_farki' and a.status <> 'iptal'
          and a.period_start <= ${to} and a.period_end >= ${from} and ${NOT_REVERSED} order by a.created_at, a.id`,
  );
}

export async function syncYearEndAccrual(tx: Tx, leaseId: number, year: number, opts: { origin?: string } = {}): Promise<SyncResult & { missingMonths?: number; approvalBlocked?: boolean }> {
  const yStart = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  if (yEnd >= todayIstanbul()) return { action: "yok" };
  const lease = await loadLease(tx, leaseId);
  if (!lease || lease.reconciliation !== "yillik" || lease.start_date > yEnd || lease.end_date < yStart) return { action: "yok" };
  await lockAccrualYear(tx, leaseId, String(year));
  const basis = await loadAnnualBasis(tx, lease, await loadTerms(tx, leaseId), year);
  if (!basis) return { action: "yok" };
  const { missingMonths, declarationMissing } = basis;
  const calc = annualRent(basis.turnover, basis.minRent, basis.segments);
  // Asgari kira bu sistemden faturalanmaz: ERP dosyası yalnız ek kirayı (additional_rent) taşır, asgari kirayı ERP'nin
  // sözleşme faturası keser (B12). Bu yüzden yıl sonu, sözleşmenin yıllık asgari kirasını aylık kayıtların onay
  // durumundan bağımsız olarak düşer; ayrıca bu sistemden o yıl faturalanmış ek kira (onaylı aylık ve düzeltmeler) düşülür.
  const invoiced = await one<{ v: number; pending: number }>(
    tx,
    sql`select coalesce(sum(additional_rent) filter (where status in ('onaylandi', 'aktarildi')), 0)::float8 as v,
          count(*) filter (where status = 'taslak' and not declaration_missing and additional_rent <> 0)::int as pending
        from accruals
        where lease_id = ${leaseId} and kind in ('aylik', 'duzeltme') and status <> 'iptal' and period_start between ${yStart} and ${yEnd}
          and (kind = 'aylik' or ref_accrual_id in (select id from accruals where lease_id = ${leaseId} and kind = 'aylik'))`,
  );
  const already = round2(basis.minRent + (invoiced?.v ?? 0));
  const pendingMonthly = invoiced?.pending ?? 0;
  const note = declarationMissing ? `${missingMonths} ayın beyanı eksik. Yıllık beyan veya tüm aylık beyanlar tamamlanmalı.`
    : pendingMonthly ? `${pendingMonthly} ek kira kaydı henüz onaylanmadı. Mahsup bu kayıtlar onaylanınca güncellenir.` : null;
  const blocked = declarationMissing || pendingMonthly > 0;
  // Aynı yılın denetim farkları yıl sonunda yeniden faturalanmaz (F2): kiracı beyanını farka göre düzelttiyse yıllık kira
  // en az "denetim anındaki beyana göre kira + denetim farkı" olur, yıl sonu kaydı yalnız bunun üstünü yazar.
  const audits = await effectiveAudits(tx, leaseId, yStart, yEnd);
  const auditRent = round2(audits.reduce((s, a) => s + eachMonth(monthStart(a.period_start), monthStart(a.period_end)).filter((m) => m.startsWith(`${year}-`)).reduce((x, m) => x + shareOf(a, m), 0), 0));
  let due = calc.payableRent;
  if (Math.abs(auditRent) >= 0.01) {
    const atAudit = await loadAnnualBasis(tx, lease, await loadTerms(tx, leaseId), year, audits[0].created_at);
    const basePayable = atAudit && !atAudit.declarationMissing ? annualRent(atAudit.turnover, atAudit.minRent, atAudit.segments).payableRent : calc.payableRent;
    due = Math.max(calc.payableRent, round2(basePayable + auditRent));
  }
  const additional = round2(due - already - auditRent);
  const existing = await one<AccrualRef>(
    tx,
    sql`select id, status::text, kind::text, case_id, period_start::text, period_end::text, additional_rent::float8, turnover::float8, origin
        from accruals where lease_id = ${leaseId} and kind = 'yil_sonu' and period_start = ${yStart} limit 1`,
  );
  if (!existing) {
    const [r] = await rows<{ id: number }>(
      tx,
      sql`insert into accruals (mall_id, tenant_id, lease_id, unit_id, kind, period_start, period_end, turnover, min_rent, turnover_rent, payable_rent,
                                additional_rent, already_invoiced, status, origin, note, declaration_missing)
          values (${lease.mall_id}, ${lease.tenant_id}, ${leaseId}, ${lease.unit_id}, 'yil_sonu', ${yStart}, ${yEnd}, ${calc.turnover}, ${calc.minRent},
                  ${calc.turnoverRent}, ${calc.payableRent}, ${additional}, ${already}, 'taslak', ${opts.origin ?? "yil_sonu"},
                  ${note}, ${declarationMissing})
          returning id`,
    );
    return { action: "olusturuldu", id: r.id, missingMonths, approvalBlocked: blocked };
  }
  if (existing.status === "taslak") {
    await tx.execute(
      sql`update accruals set turnover = ${calc.turnover}, min_rent = ${calc.minRent}, turnover_rent = ${calc.turnoverRent}, payable_rent = ${calc.payableRent},
                 additional_rent = ${additional}, already_invoiced = ${already}, note = ${note}, declaration_missing = ${declarationMissing}
          where id = ${existing.id} and status = 'taslak'`,
    );
    return { action: "guncellendi", id: existing.id, missingMonths, approvalBlocked: blocked };
  }
  if (existing.status === "iptal" || blocked) return { action: "degismedi", id: existing.id, missingMonths, approvalBlocked: true };
  return writeDifference(
    tx,
    lease,
    existing,
    { turnover: calc.turnover, minRent: calc.minRent, turnoverRent: calc.turnoverRent, payableRent: calc.payableRent, additionalRent: additional, month: yStart, periodEnd: yEnd },
    opts.origin ?? "duzeltme",
  );
}

/** Kapanmış yılın taslağı, o yılın herhangi bir aylık veya yıllık beyanı değiştiğinde güncellenir. */
export async function syncAfterDeclaration(tx: Tx, leaseId: number, periodType: string, periodStart: string, origin = "beyan") {
  const out: SyncResult[] = [];
  if (periodType === "aylik") out.push(await syncMonthlyAccrual(tx, leaseId, periodStart, { origin }));
  const year = Number(periodStart.slice(0, 4));
  if ((periodType === "yillik" || periodType === "aylik") && `${year}-12-31` < todayIstanbul()) {
    const lease = await one<{ reconciliation: string }>(tx, sql`select reconciliation from leases where id = ${leaseId}`);
    if (lease?.reconciliation === "yillik") out.push(await syncYearEndAccrual(tx, leaseId, year, { origin }));
  }
  return out;
}

/**
 * Kapanmış bir ayı (ve aralıksa yılı) finans ekranından yeniden hesaplar: beyanı gelen taslaklar güncellenir, eksikler
 * "beyan bekleniyor" olarak açılır, onaylı kayıtlarda fark düzeltme kaydına yazılır.
 */
export async function recalcPeriod(tx: Tx, mallIds: number[], month: string) {
  const leases = await rows<{ id: number; reconciliation: string }>(
    tx,
    sql`select id, reconciliation from leases where mall_id = any(${sql.raw(`array[${mallIds.map(Number).join(",") || 0}]::int[]`)})
          and start_date <= ${monthEnd(month)} and end_date >= ${month} order by id`,
  );
  const tally = { olusturuldu: 0, guncellendi: 0, fark: 0, degismedi: 0, yok: 0, yilSonu: 0 };
  for (const l of leases) {
    const r = await syncMonthlyAccrual(tx, l.id, month, { origin: "yeniden_hesap", createMissing: true });
    tally[r.action]++;
  }
  // Aralık kapandıysa yıllık mutabakatlı sözleşmelerin yıl sonu kaydı da kurulur.
  const year = Number(month.slice(0, 4));
  if (`${year}-12-31` < todayIstanbul()) {
    for (const l of leases.filter((x) => x.reconciliation === "yillik")) {
      const r = await syncYearEndAccrual(tx, l.id, year, { origin: "yeniden_hesap" });
      if (r.action !== "yok") tally.yilSonu++;
    }
  }
  return tally;
}

/* ------------------------------------------------------------------ */
/* Denetim farkı: tek kayıt                                            */
/* ------------------------------------------------------------------ */

export type DiffWrite = {
  month: string;
  amount: number;
  turnoverGap: number;
  action: "olusturuldu" | "guncellendi" | "kapsandi" | "ek_fark";
  id: number | null;
  coveredBy: number[];
};

/**
 * Sözleşme-ay için denetim farkı tahakkuku yazar. Aynı ay için:
 * - vakasız (mutabakattan) ya da aynı vakanın taslağı varsa o güncellenir ve vakaya bağlanır;
 * - başka kayıt (onaylı ya da başka vakanın) farkı zaten karşılıyorsa yeni kayıt açılmaz;
 * - yeni tutar mevcut kayıtlardan büyükse yalnız aradaki fark, ilk kayda bağlı olarak eklenir.
 */
export async function writeAuditDifference(
  tx: Tx,
  lease: { leaseId: number; mallId: number; tenantId: number; unitId: number },
  month: string,
  amount: number,
  turnoverGap: number,
  opts: { caseId: number | null; origin: "vaka" | "mutabakat"; note?: string | null },
): Promise<DiffWrite> {
  month = monthStart(month);
  amount = round2(amount);
  await lockKey(tx, `denetim_farki:${lease.leaseId}:${month}`);
  if (opts.caseId == null) {
    // Ay için karara bağlanmış vaka varsa (doğrulandı, kısmen ya da doğrulanmadı) mutabakat o kararı geçersiz kılamaz (F4).
    const decided = await one<{ id: number }>(
      tx,
      sql`select id from cases where lease_id = ${lease.leaseId} and status = 'kapandi' and month <= ${month} and coalesce(month_to, month) >= ${month} order by id desc limit 1`,
    );
    if (decided) return { month, amount: 0, turnoverGap, action: "kapsandi", id: null, coveredBy: [] };
  }
  // Ters kaydı olan (vaka yeniden açılınca sıfırlanan) kayıt farkı artık karşılamaz (F3).
  const existing = await rows<AccrualRef>(
    tx,
    sql`select a.id, a.status::text, a.kind::text, a.case_id, a.period_start::text, a.period_end::text, a.additional_rent::float8, a.turnover::float8, a.origin
        from accruals a where a.lease_id = ${lease.leaseId} and a.kind = 'denetim_farki' and a.status <> 'iptal'
          and a.period_start <= ${monthEnd(month)} and a.period_end >= ${month} and ${NOT_REVERSED} order by a.id`,
  );
  const single = (a: AccrualRef) => a.period_start === month && a.period_end === monthEnd(month);
  const mine = existing.find((a) => a.status === "taslak" && single(a) && (a.case_id == null || a.case_id === opts.caseId));
  if (mine) {
    // Vaka kararı daha sonraki ve gerekçeli karardır: mutabakat taslağını üstlenir.
    const others = existing.filter((a) => a.id !== mine.id);
    const coveredByOthers = others.reduce((s, a) => s + shareOf(a, month), 0);
    const value = round2(Math.max(0, amount - coveredByOthers));
    await tx.execute(
      sql`update accruals set turnover = ${round2(turnoverGap)}, turnover_rent = ${value}, payable_rent = ${value}, additional_rent = ${value},
                 audit_calculation_version = ${AUDIT_CALCULATION_VERSION},
                 case_id = coalesce(${opts.caseId}, case_id), origin = ${opts.caseId ? "vaka" : (mine.origin ?? opts.origin)}, note = coalesce(${opts.note ?? null}, note)
          where id = ${mine.id}`,
    );
    return { month, amount: value, turnoverGap, action: "guncellendi", id: mine.id, coveredBy: others.map((o) => o.id) };
  }
  // Aynı vakanın iptal edilmiş taslağı (vaka yeniden açıldıysa) yeniden kullanılır.
  const covered = round2(existing.reduce((s, a) => s + shareOf(a, month), 0));
  const value = round2(amount - covered);
  if (existing.length && value < 0.01) return { month, amount: 0, turnoverGap, action: "kapsandi", id: null, coveredBy: existing.map((a) => a.id) };
  const [r] = await rows<{ id: number }>(
    tx,
    sql`insert into accruals (mall_id, tenant_id, lease_id, unit_id, kind, period_start, period_end, turnover, min_rent, turnover_rent, payable_rent,
                              additional_rent, status, case_id, origin, ref_accrual_id, note, audit_calculation_version)
        values (${lease.mallId}, ${lease.tenantId}, ${lease.leaseId}, ${lease.unitId}, 'denetim_farki', ${month}, ${monthEnd(month)}, ${round2(turnoverGap)}, 0,
                ${value}, ${value}, ${value}, 'taslak', ${opts.caseId}, ${opts.origin}, ${existing[0]?.id ?? null},
                ${existing.length ? `Aynı ay için #${existing.map((a) => a.id).join(", #")} kaydı ${covered.toLocaleString("tr-TR")}\u00a0₺ karşılıyor; yalnız aradaki fark eklendi.` : (opts.note ?? null)}, ${AUDIT_CALCULATION_VERSION})
        returning id`,
  );
  return { month, amount: value, turnoverGap, action: existing.length ? "ek_fark" : "olusturuldu", id: r.id, coveredBy: existing.map((a) => a.id) };
}

/** Çok aylı eski kaydın bir aya düşen payı (eşit dağıtım). */
function shareOf(a: AccrualRef, month: string) {
  if (a.period_start === month && a.period_end === monthEnd(month)) return a.additional_rent;
  const n = eachMonth(monthStart(a.period_start), monthStart(a.period_end)).length || 1;
  return eachMonth(monthStart(a.period_start), monthStart(a.period_end)).includes(month) ? a.additional_rent / n : 0;
}

/**
 * Doğrulanan ek cironun kira etkisi, sözleşme matrahı üzerinden (iade/indirim tanımı dahil). Çok aylı vakada ek ciro aylara
 * sözleşme matrahı oranında dağıtılır, kuruş farkı son aya yazılır. Yıllık mutabakatlı sözleşmede etki yıllık hesapla bulunur.
 */
export async function auditDifferenceByMonth(tx: Tx, leaseId: number, from: string, to: string, additionalTurnover: number) {
  const lease = await loadLease(tx, leaseId);
  if (!lease) return [];
  const months = eachMonth(monthStart(from), monthStart(to));
  if (!months.length || months.some((month) => lease.start_date > monthEnd(month) || lease.end_date < month)) {
    throw new AccrualBasisError("Vaka dönemi sözleşme dışında. Dönemi sözleşme bazında ayırın.");
  }
  const decl = await rows<{ m: string; net: number; refunds: number; discounts: number }>(
    tx,
    sql`select period_start::text as m, net::float8, refunds::float8, discounts::float8 from declarations
        where lease_id = ${leaseId} and period_type = 'aylik' and is_current and period_start between ${months[0]} and ${months[months.length - 1]}`,
  );
  const base = new Map(decl.map((d) => [d.m, contractTurnover(d, lease.definition)]));
  const total = months.reduce((s, m) => s + (base.get(m) ?? 0), 0);
  let weighted = 0;
  let allocated = 0;
  const gaps = months.map((month, i) => {
    weighted += total > 0 ? (base.get(month) ?? 0) : 1;
    const running = i === months.length - 1 ? round2(additionalTurnover) : round2(additionalTurnover * weighted / (total > 0 ? total : months.length));
    const turnoverGap = round2(running - allocated);
    allocated = running;
    return { month, turnoverGap, declaredBase: base.get(month) ?? 0 };
  });
  if (lease.reconciliation === "yillik") {
    for (const year of new Set(months.map((month) => month.slice(0, 4)))) await lockAccrualYear(tx, leaseId, year);
  }
  return auditRentForGaps(tx, lease, gaps);
}

export async function priceReconciliation(tx: Tx, leaseId: number, result: ReturnType<typeof recalculate>) {
  const gaps = result.months.filter((m) => m.additionalTurnover > 0 && m.declaredTurnover != null)
    .map((m) => ({ month: m.month, turnoverGap: m.additionalTurnover, declaredBase: m.declaredTurnover! }));
  const priced = await auditRentForGaps(tx, leaseId, gaps);
  const rents = new Map(priced.map((m) => [m.month, m.rent]));
  const months = result.months.map((m) => ({ ...m, additionalRent: rents.get(m.month) ?? 0 }));
  return { months, totals: { ...result.totals, additionalRent: round2(priced.reduce((sum, m) => sum + m.rent, 0)) } };
}

/** Her yıllık matraha, o yılın doğrulanan farkları kümülatif olarak uygulanır. */
export async function auditRentForGaps(
  tx: Tx,
  leaseOrId: LeaseRow | number,
  gaps: { month: string; turnoverGap: number; declaredBase: number }[],
) {
  const lease = typeof leaseOrId === "number" ? await loadLease(tx, leaseOrId) : leaseOrId;
  if (!lease || !gaps.length) return [];
  const terms = await loadTerms(tx, lease.id);
  const annual = new Map<string, { basis: AnnualBasis; extras: Map<string, number>; recorded: number; priced: number[] }>();
  const out: (typeof gaps[number] & { rent: number })[] = [];
  for (const gap of [...gaps].sort((a, b) => a.month.localeCompare(b.month))) {
    const { month, turnoverGap, declaredBase } = gap;
    if (lease.start_date > monthEnd(month) || lease.end_date < month) throw new AccrualBasisError("Fark dönemi sözleşme dışında.");
    let rent = 0;
    if (lease.reconciliation === "yillik" && turnoverGap > 0) {
      const year = month.slice(0, 4);
      if (!annual.has(year)) {
        const basis = await loadAnnualBasis(tx, lease, terms, Number(year));
        if (!basis || basis.declarationMissing) throw new AccrualBasisError(`${year} yılı kira farkı için sözleşme koşulları ve yıllık beyan veya tüm aylık beyanlar tamamlanmalı.`);
        // Aynı yılın başka aylarında daha önce doğrulanan farklar yıllık matraha birikimli eklenir (F7); şimdi fiyatlanan
        // ayların eski kayıtları sayılmaz, onları yeni karar karşılar ya da üstlenir.
        const priced = new Set(gaps.map((g) => g.month));
        const prior = (await effectiveAudits(tx, lease.id, `${year}-01-01`, `${year}-12-31`)).filter((a) => !priced.has(monthStart(a.period_start)) && a.period_start.startsWith(`${year}-`));
        // Aynı ayın kayıtlarından en büyüğü (ek fark kaydı kararın tüm ek cirosunu taşır); çok aylı eski kayıt aylarına eşit bölünür.
        const byMonth = new Map<string, number>();
        // Öteki ayların deftere yazılmış kirası (taslak dahil): yılın toplamı bunlarla birlikte hedefe bağlanır (K01).
        let recorded = 0;
        for (const a of prior) {
          const ms = eachMonth(monthStart(a.period_start), monthStart(a.period_end));
          for (const m of ms.filter((x) => x.startsWith(`${year}-`))) {
            byMonth.set(m, Math.max(byMonth.get(m) ?? 0, Math.max(0, a.turnover) / ms.length));
            recorded += shareOf(a, m);
          }
        }
        annual.set(year, { basis, extras: byMonth, recorded: round2(recorded), priced: [] });
      }
      const entry = annual.get(year)!;
      const next = new Map(entry.extras);
      next.set(month, round2((next.get(month) ?? 0) + turnoverGap));
      rent = annualPayable(entry.basis, next) - annualPayable(entry.basis, entry.extras);
      entry.extras = next;
      entry.priced.push(out.length);
    } else if (turnoverGap > 0) {
      const term = termFor(terms, month);
      if (!term) throw new AccrualBasisError(`${month} için kira koşulu bulunamadı.`);
      rent = calculateRent(declaredBase + turnoverGap, term.min_rent, term.tiers).payableRent
        - calculateRent(declaredBase, term.min_rent, term.tiers).payableRent;
    }
    out.push({ ...gap, rent: round2(Math.max(0, rent)) });
  }
  // K01: yıllık sözleşmede kira farkı ay ay marjinal bulunur; sıra ya da bir ayın yeniden hesaplanması toplamı
  // değiştirmemelidir. Yılın hedef farkı = tüm doğrulanmış ek ciroyla yıllık kira − beyanla yıllık kira. Bu hesapta
  // fiyatlanan aylar, öteki ayların deftere yazılmış kirasından kalanı taşır (fazlası sondan başa doğru sıfıra kadar düşülür).
  for (const { basis, extras, recorded, priced } of annual.values()) {
    if (!priced.length) continue;
    const target = round2(Math.max(0, annualPayable(basis, extras) - annualPayable(basis, new Map()) - recorded));
    let delta = round2(target - priced.reduce((s, i) => s + out[i].rent, 0));
    if (delta > 0) out[priced[priced.length - 1]].rent = round2(out[priced[priced.length - 1]].rent + delta);
    for (let j = priced.length - 1; j >= 0 && delta < 0; j--) {
      const cut = Math.min(out[priced[j]].rent, -delta);
      out[priced[j]].rent = round2(out[priced[j]].rent - cut);
      delta = round2(delta + cut);
    }
  }
  return out;
}

type AnnualBasis = NonNullable<Awaited<ReturnType<typeof loadAnnualBasis>>>;

/** Yıllık ödenecek kira; ayı bilinen ek ciro kendi koşul döneminin matrahına eklenir (Temmuz farkı Temmuz'un oranıyla, B03). */
function annualPayable(basis: AnnualBasis, byMonth: Map<string, number>) {
  const perSegment = basis.segments.map(() => 0);
  let sum = 0;
  for (const [m, v] of byMonth) {
    const k = basis.monthSegment.get(m);
    if (k == null) continue;
    perSegment[k] += v;
    sum += v;
  }
  return annualRent(basis.turnover + sum, basis.minRent, basis.segments.map((sg, k) => ({ ...sg, extra: perSegment[k] }))).payableRent;
}

/** Onaylı / aktarılmış kaydın ters kaydı (eksi tutarlı düzeltme, taslak). Aynı kayda ikinci ters kayıt açılmaz. */
export async function reverseAccrual(tx: Tx, id: number, reason: string): Promise<{ id: number } | { error: string }> {
  const a = await one<AccrualRef & { lease_id: number; mall_id: number; tenant_id: number; unit_id: number; min_rent: number; turnover_rent: number; payable_rent: number }>(
    tx,
    sql`select id, status::text, kind::text, case_id, period_start::text, period_end::text, additional_rent::float8, turnover::float8, origin,
               lease_id, mall_id, tenant_id, unit_id, min_rent::float8, turnover_rent::float8, payable_rent::float8
        from accruals where id = ${id}`,
  );
  if (!a) return { error: "Tahakkuk bulunamadı" };
  if (a.status !== "onaylandi" && a.status !== "aktarildi") return { error: "Yalnız onaylı ya da ERP'ye aktarılmış kayıt ters kayıtla kapatılır; taslağı reddedin." };
  await lockKey(tx, `ters:${id}`);
  const [dup] = await rows<{ id: number }>(tx, sql`select id from accruals where ref_accrual_id = ${id} and origin = 'ters_kayit' and status <> 'iptal' limit 1`);
  if (dup) return { error: `Bu kaydın ters kaydı zaten var (#${dup.id}).` };
  const [r] = await rows<{ id: number }>(
    tx,
    sql`insert into accruals (mall_id, tenant_id, lease_id, unit_id, kind, period_start, period_end, turnover, min_rent, turnover_rent, payable_rent,
                              additional_rent, status, case_id, origin, ref_accrual_id, note)
        values (${a.mall_id}, ${a.tenant_id}, ${a.lease_id}, ${a.unit_id}, 'duzeltme', ${a.period_start}, ${a.period_end}, ${-a.turnover}, 0,
                ${-a.turnover_rent}, ${-a.additional_rent}, ${-a.additional_rent}, 'taslak', ${a.case_id}, 'ters_kayit', ${id}, ${`Ters kayıt: ${reason}`})
        returning id`,
  );
  return { id: r.id };
}
