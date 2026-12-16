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
import { calculateRent, contractTurnover, round2 } from "@/domain/rent";
import { addMonths, eachMonth, monthEnd, monthStart, todayIstanbul } from "@/lib/dates";
import { rows, one } from "@/server/queries/common";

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
 */
async function writeDifference(
  tx: Tx,
  lease: LeaseRow,
  original: AccrualRef,
  values: { turnover: number; minRent: number; turnoverRent: number; payableRent: number; additionalRent: number; month: string; periodEnd: string },
  origin: string,
): Promise<SyncResult> {
  const children = await rows<{ id: number; status: string; additional_rent: number }>(
    tx,
    sql`select id, status::text, additional_rent::float8 from accruals where ref_accrual_id = ${original.id} and kind = 'duzeltme' and status <> 'iptal' order by id`,
  );
  const billed = round2(original.additional_rent + children.filter((c) => c.status !== "taslak").reduce((s, c) => s + c.additional_rent, 0));
  const delta = round2(values.additionalRent - billed);
  const draft = children.find((c) => c.status === "taslak");
  const note = `${original.kind === "yil_sonu" ? "Yıl sonu" : "Aylık"} tahakkuk #${original.id} onaylıydı; yeniden hesaplanan ek kira ${values.additionalRent.toLocaleString("tr-TR")} TL, faturalanan ${billed.toLocaleString("tr-TR")} TL.`;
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
 * yılın asgari kiraları toplamı ve 12 ile ölçeklenen kademeler; önceki faturalar (onaylı aylık + düzeltme) düşülür.
 */
export async function syncYearEndAccrual(tx: Tx, leaseId: number, year: number, opts: { origin?: string } = {}): Promise<SyncResult & { missingMonths?: number }> {
  const today = todayIstanbul();
  const yStart = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  if (yEnd >= today) return { action: "yok" };
  const lease = await loadLease(tx, leaseId);
  if (!lease || lease.reconciliation !== "yillik" || lease.start_date > yEnd || lease.end_date < yStart) return { action: "yok" };
  const terms = await loadTerms(tx, leaseId);
  await lockKey(tx, `yil_sonu:${leaseId}:${year}`);
  const months = eachMonth(lease.start_date > yStart ? monthStart(lease.start_date) : yStart, lease.end_date < yEnd ? monthStart(lease.end_date) : `${year}-12-01`);
  const monthly = await rows<{ m: string; net: number; refunds: number; discounts: number }>(
    tx,
    sql`select period_start::text as m, net::float8, refunds::float8, discounts::float8 from declarations
        where lease_id = ${leaseId} and period_type = 'aylik' and is_current and period_start between ${yStart} and ${yEnd}`,
  );
  const yearly = await one<{ net: number; refunds: number; discounts: number }>(
    tx,
    sql`select net::float8, refunds::float8, discounts::float8 from declarations where lease_id = ${leaseId} and period_type = 'yillik' and is_current and period_start = ${yStart} limit 1`,
  );
  const byMonth = new Map(monthly.map((r) => [r.m, r]));
  const missingMonths = months.filter((m) => !byMonth.has(m)).length;
  const turnover = yearly ? contractTurnover(yearly, lease.definition) : monthly.reduce((s, r) => s + contractTurnover(r, lease.definition), 0);
  const minSum = months.reduce((s, m) => s + (termFor(terms, m)?.min_rent ?? 0), 0);
  const lastTerm = termFor(terms, months[months.length - 1] ?? `${year}-12-01`);
  if (!lastTerm || (!yearly && !monthly.length)) return { action: "yok" };
  const scale = months.length; // kademe sınırları aylıktır: yıl içindeki ay sayısıyla ölçeklenir
  const calc = calculateRent(turnover, minSum, lastTerm.tiers, scale);
  const invoiced = await one<{ v: number }>(
    tx,
    sql`select coalesce(sum(case when kind = 'aylik' then payable_rent else additional_rent end), 0)::float8 as v from accruals
        where lease_id = ${leaseId} and kind in ('aylik', 'duzeltme') and status in ('onaylandi', 'aktarildi') and period_start between ${yStart} and ${yEnd}
          and (kind = 'aylik' or ref_accrual_id in (select id from accruals where lease_id = ${leaseId} and kind = 'aylik'))`,
  );
  const already = round2(invoiced?.v ?? 0);
  const additional = round2(calc.payableRent - already);
  const existing = await one<AccrualRef>(
    tx,
    sql`select id, status::text, kind::text, case_id, period_start::text, period_end::text, additional_rent::float8, turnover::float8, origin
        from accruals where lease_id = ${leaseId} and kind = 'yil_sonu' and period_start = ${yStart} limit 1`,
  );
  if (!existing) {
    const [r] = await rows<{ id: number }>(
      tx,
      sql`insert into accruals (mall_id, tenant_id, lease_id, unit_id, kind, period_start, period_end, turnover, min_rent, turnover_rent, payable_rent,
                                additional_rent, already_invoiced, status, origin, note)
          values (${lease.mall_id}, ${lease.tenant_id}, ${leaseId}, ${lease.unit_id}, 'yil_sonu', ${yStart}, ${yEnd}, ${calc.turnover}, ${calc.minRent},
                  ${calc.turnoverRent}, ${calc.payableRent}, ${additional}, ${already}, 'taslak', ${opts.origin ?? "yil_sonu"},
                  ${missingMonths && !yearly ? `${missingMonths} ayın beyanı eksik; yıllık beyan gelince yeniden hesaplanır.` : null})
          returning id`,
    );
    return { action: "olusturuldu", id: r.id, missingMonths };
  }
  if (existing.status === "taslak") {
    await tx.execute(
      sql`update accruals set turnover = ${calc.turnover}, min_rent = ${calc.minRent}, turnover_rent = ${calc.turnoverRent}, payable_rent = ${calc.payableRent},
                 additional_rent = ${additional}, already_invoiced = ${already} where id = ${existing.id}`,
    );
    return { action: "guncellendi", id: existing.id, missingMonths };
  }
  if (existing.status === "iptal") return { action: "degismedi", id: existing.id };
  return writeDifference(
    tx,
    lease,
    existing,
    { turnover: calc.turnover, minRent: calc.minRent, turnoverRent: calc.turnoverRent, payableRent: calc.payableRent, additionalRent: additional, month: yStart, periodEnd: yEnd },
    opts.origin ?? "duzeltme",
  );
}

/** Beyan sonrası çağrı: aylık beyan o ayın, yıllık beyan (ya da yıllık mutabakatlı sözleşmenin aralık beyanı) yıl sonunun kaydını kurar. */
export async function syncAfterDeclaration(tx: Tx, leaseId: number, periodType: string, periodStart: string, origin = "beyan") {
  const out: SyncResult[] = [];
  if (periodType === "aylik") out.push(await syncMonthlyAccrual(tx, leaseId, periodStart, { origin }));
  const year = Number(periodStart.slice(0, 4));
  if (periodType === "yillik" || (periodType === "aylik" && periodStart.slice(5, 7) === "12")) {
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
          and start_date <= ${monthEnd(month)} and end_date >= ${month}`,
  );
  const tally = { olusturuldu: 0, guncellendi: 0, fark: 0, degismedi: 0, yok: 0, yilSonu: 0 };
  for (const l of leases) {
    const r = await syncMonthlyAccrual(tx, l.id, month, { origin: "yeniden_hesap", createMissing: true });
    tally[r.action]++;
  }
  // Aralık kapandıysa yıllık mutabakatlı sözleşmelerin yıl sonu kaydı da kurulur.
  const year = Number(month.slice(0, 4));
  if (month.slice(5, 7) === "12" || addMonths(month, 1).slice(0, 4) !== month.slice(0, 4)) {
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
  const existing = await rows<AccrualRef>(
    tx,
    sql`select id, status::text, kind::text, case_id, period_start::text, period_end::text, additional_rent::float8, turnover::float8, origin
        from accruals where lease_id = ${lease.leaseId} and kind = 'denetim_farki' and status <> 'iptal'
          and period_start <= ${monthEnd(month)} and period_end >= ${month} order by id`,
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
                              additional_rent, status, case_id, origin, ref_accrual_id, note)
        values (${lease.mallId}, ${lease.tenantId}, ${lease.leaseId}, ${lease.unitId}, 'denetim_farki', ${month}, ${monthEnd(month)}, ${round2(turnoverGap)}, 0,
                ${value}, ${value}, ${value}, 'taslak', ${opts.caseId}, ${opts.origin}, ${existing[0]?.id ?? null},
                ${existing.length ? `Aynı ay için #${existing.map((a) => a.id).join(", #")} kaydı ${covered.toLocaleString("tr-TR")} TL karşılıyor; yalnız aradaki fark eklendi.` : (opts.note ?? null)})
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
  const terms = await loadTerms(tx, leaseId);
  const months = eachMonth(monthStart(from), monthStart(to));
  const decl = await rows<{ m: string; net: number; refunds: number; discounts: number }>(
    tx,
    sql`select period_start::text as m, net::float8, refunds::float8, discounts::float8 from declarations
        where lease_id = ${leaseId} and period_type = 'aylik' and is_current and period_start between ${months[0]} and ${months[months.length - 1]}`,
  );
  const base = new Map(decl.map((d) => [d.m, contractTurnover(d, lease.definition)]));
  const total = months.reduce((s, m) => s + (base.get(m) ?? 0), 0);
  let left = round2(additionalTurnover);
  const out: { month: string; turnoverGap: number; rent: number; declaredBase: number }[] = [];
  months.forEach((m, i) => {
    const share = i === months.length - 1 ? left : round2(total > 0 ? additionalTurnover * ((base.get(m) ?? 0) / total) : additionalTurnover / months.length);
    left = round2(left - share);
    const t = termFor(terms, m);
    const b = base.get(m) ?? 0;
    let rent = 0;
    if (t && share > 0) {
      if (lease.reconciliation === "yillik") {
        // Yıllık mutabakat: yılın beyan edilen matrahı ve asgari kiralarıyla, kademeler 12 ile ölçeklenir.
        const yr = m.slice(0, 4);
        const yearMonths = eachMonth(`${yr}-01-01`, `${yr}-12-01`);
        const yBase = decl.filter((d) => d.m.startsWith(yr)).reduce((s, d) => s + contractTurnover(d, lease.definition), 0);
        const yMin = yearMonths.reduce((s, x) => s + (termFor(terms, x)?.min_rent ?? 0), 0);
        rent = calculateRent(yBase + share, yMin, t.tiers, 12).payableRent - calculateRent(yBase, yMin, t.tiers, 12).payableRent;
      } else {
        rent = calculateRent(b + share, t.min_rent, t.tiers).payableRent - calculateRent(b, t.min_rent, t.tiers).payableRent;
      }
    }
    out.push({ month: m, turnoverGap: share, rent: round2(Math.max(0, rent)), declaredBase: round2(b) });
  });
  return out;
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
