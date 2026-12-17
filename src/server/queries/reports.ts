import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, eachMonth, monthEnd, monthStart, periodFromKey, periodOf, shiftPeriod, todayIstanbul, type Granularity, type Period } from "@/lib/dates";
import { mallIn, rows } from "./common";

export type Breakdown = "magaza" | "kategori" | "avm" | "kat";
export const BREAKDOWN_LABELS: Record<Breakdown, string> = { magaza: "Mağaza", kategori: "Kategori", avm: "AVM", kat: "Kat" };

export type ReportRow = {
  key: string;
  label: string;
  sub?: string;
  unitId?: number;
  /** Dönemde hiç beyan yoksa null ("Beyan yok"); geçerli sıfır beyan 0'dır. */
  net: number | null;
  netLy: number | null;
  m2: number;
  receipts: number;
  change: number | null;
  realChange: number | null;
  perM2: number | null;
  share: number | null;
  /** Dönemde verilen ve beklenen aylık beyan sayısı (sözleşme ayları). */
  declared: number;
  expected: number;
  status: "tam" | "eksik" | "beyan_yok";
  /** Kapanmış vakalarda doğrulanan ek ciro (dönemle kesişen vakalar). */
  verified: number;
};

/** Rapor dönemleri aylık beyandan türetildiği için yalnız ay, çeyrek ve yıl. */
export const REPORT_GRANULARITIES: Granularity[] = ["ay", "ceyrek", "yil"];

function defaultKey(g: Granularity, today: string): string {
  const lastMonth = addMonths(monthStart(today), -1);
  if (g === "ceyrek") return periodOf("ceyrek", addMonths(monthStart(today), -3)).key;
  return periodOf(g === "yil" ? "yil" : "ay", lastMonth).key;
}

/** Geçen yılın aynı takvim dönemi. */
const lastYear = (from: string, to: string) => ({ from: addMonths(from, -12), to: monthEnd(addMonths(to, -12)) });

/** CPI ortalaması (ay listesi için; yayımlanmamış aylarda son değer kullanılır). */
function cpiAvg(series: Map<string, number>, months: string[]): number | null {
  const keys = [...series.keys()].sort();
  if (!keys.length) return null;
  const vals = months.map((m) => {
    if (series.has(m)) return series.get(m)!;
    const prev = keys.filter((k) => k <= m).at(-1) ?? keys[0];
    return series.get(prev)!;
  });
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

/**
 * Dönem raporu: aylık beyanlardan türetilir (çeyrek ve yıl, ayların toplamıdır). Geçen yıl kıyası
 * takvim ayıyla ve yalnız iki dönemin tüm aylarını beyan etmiş mağazalarla yapılır; reel değişim satırda
 * ve toplamda kategori TÜFE'si ile hesaplanır. Beyanı olmayan sözleşme "Beyan yok" satırı olarak listelenir.
 * Devam eden dönem son beyan edilen ayda kesilir.
 */
export async function getPeriodReport(user: AuthUser, mallIds: number[], gParam: Granularity, keyParam: string | undefined, by: Breakdown) {
  const g: Granularity = REPORT_GRANULARITIES.includes(gParam) ? gParam : "ay";
  const today = todayIstanbul();
  const lastDeclared = monthEnd(addMonths(monthStart(today), -1));
  let period: Period;
  try {
    period = periodFromKey(g, keyParam ?? defaultKey(g, today));
    if (!period.from || Number.isNaN(Date.parse(period.from))) throw new Error();
  } catch {
    period = periodFromKey(g, defaultKey(g, today));
  }
  const ongoing = period.to > lastDeclared;
  const to = ongoing ? lastDeclared : period.to;
  const from = period.from;
  const ly = lastYear(from, to);
  const toEnd = monthEnd(monthStart(to));

  return withScope(user.scope, async (tx) => {
    const groupExpr =
      by === "magaza" ? sql`u.id::text` : by === "kategori" ? sql`c.code` : by === "avm" ? sql`m.id::text` : sql`m.id::text || ':' || u.floor::text`;
    const labelExpr =
      by === "magaza" ? sql`min(b.name)` : by === "kategori" ? sql`min(c.name)` : by === "avm" ? sql`min(m.name)` : sql`min(m.name) || ' · ' || case when min(u.floor) = 0 then 'Zemin kat' when min(u.floor) < 0 then (-min(u.floor))::text || '. bodrum' else min(u.floor)::text || '. kat' end`;
    const subExpr = by === "magaza" ? sql`min(m.name) || ' · ' || min(u.code) || ' · ' || min(c.name)` : sql`null`;
    const M = eachMonth(from, to).length;
    const data = await rows<{
      key: string; label: string; sub: string | null; unit_id: number | null; cpi: string;
      net: number | null; net_ly: number | null; receipts: number; m2: number; declared: number; expected: number;
      lfl_net: number; lfl_ly: number; lfl_units: number; verified: number; lfl_parts: { cpi: string; net: number; ly: number }[];
    }>(
      tx,
      sql`with mo as (select generate_series(${from}::date, ${to}::date, interval '1 month')::date as m),
          ex as (
            select l.unit_id, l.id as lease_id, count(*)::int as expected
            from leases l join mo on mo.m between date_trunc('month', l.start_date)::date and l.end_date
            where ${mallIn("l.mall_id", mallIds)} group by 1, 2
          ),
          s as (
            select d.unit_id, d.lease_id,
                   sum(d.net) filter (where d.period_start between ${from} and ${to}) as net,
                   sum(d.net) filter (where d.period_start between ${ly.from} and ${ly.to}) as net_ly,
                   sum(d.receipt_count) filter (where d.period_start between ${from} and ${to}) as receipts,
                   count(*) filter (where d.period_start between ${from} and ${to})::int as n_cur,
                   count(*) filter (where d.period_start between ${ly.from} and ${ly.to})::int as n_ly
            from declarations d
            where d.is_current and d.period_type = 'aylik' and (d.period_start between ${from} and ${to} or d.period_start between ${ly.from} and ${ly.to}) and ${mallIn("d.mall_id", mallIds)}
            group by d.unit_id, d.lease_id
          ),
          -- Doğrulanan ek ciro sözleşmeye ve aya dağıtılır (B11): çok aylı vakanın yalnız seçili döneme düşen ayları sayılır
          -- (aylara eşit pay), birden çok sözleşmesi olan birimde her sözleşme yalnız kendi vakasını taşır.
          v as (
            select c.lease_id, sum(c.additional_turnover * (
                     select count(*) from generate_series(greatest(c.month, ${from}::date), least(coalesce(c.month_to, c.month), ${to}::date), interval '1 month')
                   )::numeric / ((extract(year from age(coalesce(c.month_to, c.month), c.month)) * 12 + extract(month from age(coalesce(c.month_to, c.month), c.month)) + 1)))::float8 as verified
            from cases c
            where c.status = 'kapandi' and c.decision in ('dogrulandi', 'kismen_dogrulandi') and c.month <= ${to} and coalesce(c.month_to, c.month) >= ${from} and ${mallIn("c.mall_id", mallIds)}
            group by c.lease_id
          ),
          base as (
            select coalesce(s.unit_id, ex.unit_id) as unit_id, coalesce(s.lease_id, ex.lease_id) as lease_id, s.net, s.net_ly, s.receipts,
                   coalesce(s.n_cur, 0) as n_cur, coalesce(s.n_ly, 0) as n_ly, coalesce(ex.expected, 0) as expected
            from s full join ex on ex.unit_id = s.unit_id and ex.lease_id = s.lease_id
            where coalesce(s.n_cur, 0) > 0 or coalesce(ex.expected, 0) > 0
          )
          select ${groupExpr} as key, ${labelExpr} as label, ${subExpr} as sub, ${by === "magaza" ? sql`min(u.id)` : sql`null`} as unit_id,
                 ${by === "kategori" || by === "magaza" ? sql`min(coalesce(c.cpi_code,'tufe_genel'))` : sql`'tufe_genel'`} as cpi,
                 sum(base.net)::float8 as net, sum(base.net_ly)::float8 as net_ly, coalesce(sum(base.receipts),0)::float8 as receipts,
                 -- Alan sözleşmenin dönemdeki gün payıyla (K11): devir olan birim iki kez sayılmaz.
                 coalesce(sum(u.net_m2 * greatest(0, least(l.end_date, ${toEnd}::date) - greatest(l.start_date, ${from}::date) + 1)::float8 / (${toEnd}::date - ${from}::date + 1))
                   filter (where base.n_cur > 0),0)::float8 as m2,
                 sum(base.n_cur)::int as declared, sum(base.expected)::int as expected,
                 coalesce(sum(base.net) filter (where base.n_cur = ${M} and base.n_ly = ${M}),0)::float8 as lfl_net,
                 coalesce(sum(base.net_ly) filter (where base.n_cur = ${M} and base.n_ly = ${M}),0)::float8 as lfl_ly,
                 count(*) filter (where base.n_cur = ${M} and base.n_ly = ${M})::int as lfl_units,
                 coalesce(json_agg(json_build_object('cpi', coalesce(c.cpi_code, 'tufe_genel'), 'net', base.net, 'ly', base.net_ly))
                   filter (where base.n_cur = ${M} and base.n_ly = ${M}), '[]'::json) as lfl_parts,
                 coalesce(sum(v.verified),0)::float8 as verified
          from base join units u on u.id = base.unit_id join malls m on m.id = u.mall_id
          join leases l on l.id = base.lease_id join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
          left join v on v.lease_id = base.lease_id
          group by 1 order by sum(base.net) desc nulls last`,
    );

    const cpiRows = await rows<{ code: string; period: string; value: number }>(tx, sql`select code, period::text, value from external_series where code like 'tufe_%'`);
    const cpi = new Map<string, Map<string, number>>();
    for (const r of cpiRows) {
      if (!cpi.has(r.code)) cpi.set(r.code, new Map());
      cpi.get(r.code)!.set(r.period, r.value);
    }
    const monthsCur = eachMonth(from, to);
    const monthsLy = eachMonth(ly.from, ly.to);
    const deflator = (code: string) => {
      const s = cpi.get(code) ?? cpi.get("tufe_genel");
      if (!s) return null;
      const a = cpiAvg(s, monthsCur);
      const b = cpiAvg(s, monthsLy);
      return a && b ? a / b : null;
    };
    // m² verimliliği aylık karşılığa çevrilir (dönemdeki ay sayısı)
    const months = Math.max(1, monthsCur.length);
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    const total = data.reduce((s, r) => s + (r.net ?? 0), 0);
    // Değişim yalnız iki dönemin tüm aylarını beyan etmiş mağazalarla (karşılaştırılabilir kapsam) hesaplanır.
    // Reel değişim her kırılımda aynı yöntemle (B06): her mağaza kendi kategori TÜFE'siyle arındırılır, satır ve portföy
    // toplamı bu arındırılmış değerlerin toplamıdır. Böylece portföy reel değişimi kategori, AVM ya da kat kırılımında aynıdır.
    // Nominal değişim TÜFE verisinin bulunmasından bağımsızdır.
    let lflNet = 0, lflLy = 0, lflReal = 0, lflRealLy = 0, lflUnits = 0;
    const list: ReportRow[] = data.map((r) => {
      const change = r.lfl_ly > 0 ? r.lfl_net / r.lfl_ly - 1 : null;
      let real = 0, realLy = 0, realOk = r.lfl_parts.length > 0;
      for (const p of r.lfl_parts) {
        const d = deflator(p.cpi);
        if (!d) realOk = false;
        else {
          real += (p.net ?? 0) / d;
          realLy += p.ly ?? 0;
        }
      }
      if (r.lfl_ly > 0) {
        lflNet += r.lfl_net;
        lflLy += r.lfl_ly;
        lflUnits += r.lfl_units;
        if (realOk) {
          lflReal += real;
          lflRealLy += realLy;
        }
      }
      const status: ReportRow["status"] = r.declared === 0 ? "beyan_yok" : r.declared < r.expected ? "eksik" : "tam";
      return {
        key: r.key,
        label: r.label,
        sub: r.sub ?? undefined,
        unitId: r.unit_id ?? undefined,
        net: r.declared > 0 ? (r.net ?? 0) : null,
        netLy: r.net_ly,
        m2: r.m2,
        receipts: r.receipts,
        change,
        realChange: change != null && realOk && realLy > 0 ? real / realLy - 1 : null,
        perM2: r.declared > 0 && r.m2 > 0 ? (r.net ?? 0) / r.m2 / months : null,
        share: r.declared > 0 && total > 0 ? (r.net ?? 0) / total : null,
        declared: r.declared,
        expected: r.expected,
        status,
        verified: r.verified,
      };
    });
    const totNet = total;
    const totLy = data.reduce((s, r) => s + (r.net_ly ?? 0), 0);
    const totM2 = data.reduce((s, r) => s + r.m2, 0);
    const totReceipts = data.reduce((s, r) => s + r.receipts, 0);
    const totDef = deflator("tufe_genel");
    const totalsChange = lflLy > 0 ? lflNet / lflLy - 1 : null;
    const coverage = {
      declared: data.reduce((s, r) => s + r.declared, 0),
      expected: data.reduce((s, r) => s + r.expected, 0),
      missingRows: list.filter((r) => r.status !== "tam").length,
      lflUnits,
      verified: data.reduce((s, r) => s + r.verified, 0),
    };

    // Eğilim: son N dönem (bu yıl / geçen yıl)
    const n = g === "ay" ? 12 : g === "ceyrek" ? 8 : 3;
    const periods: Period[] = [];
    for (let i = n - 1; i >= 0; i--) periods.push(shiftPeriod(period, -i));
    const trendFrom = addMonths(periods[0].from, -12);
    const monthly = await rows<{ m: string; net: number }>(
      tx,
      sql`select period_start::text as m, sum(net)::float8 as net from declarations
          where is_current and period_type = 'aylik' and period_start between ${trendFrom} and ${to} and ${mallIn("mall_id", mallIds)} group by 1`,
    );
    const byMonth = new Map(monthly.map((r) => [r.m, r.net]));
    // Dönemin tüm ayları beyanla kaplı değilse (ör. veri başlangıcından önceki geçen yıl) değer gösterilmez.
    const sumRange = (a: string, b: string) => {
      const ms = eachMonth(a, b);
      if (!ms.length || ms.some((m) => !byMonth.has(m))) return null;
      return ms.reduce((acc, m) => acc + byMonth.get(m)!, 0);
    };
    const trend = periods.map((p) => {
      const pTo = p.to > lastDeclared ? lastDeclared : p.to;
      const lyp = lastYear(p.from, pTo);
      return { x: shortLabel(p), xLabel: p.label + (p.to > lastDeclared ? " (devam ediyor)" : ""), current: pTo >= p.from ? sumRange(p.from, pTo) : null, previous: sumRange(lyp.from, lyp.to) };
    });

    return {
      period,
      from,
      to,
      ly,
      ongoing,
      days,
      list,
      totals: {
        net: totNet,
        netLy: totLy,
        change: totalsChange,
        realChange: lflRealLy > 0 ? lflReal / lflRealLy - 1 : null,
        perM2: totM2 > 0 ? totNet / totM2 / months : null,
        receipts: totReceipts,
        basket: totReceipts > 0 ? totNet / totReceipts : null,
        cpiChange: totDef ? totDef - 1 : null,
      },
      trend,
      coverage,
    };
  });
}

function shortLabel(p: Period): string {
  const ms = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  switch (p.granularity) {
    case "gun":
      return `${p.from.slice(8, 10)}.${p.from.slice(5, 7)}`;
    case "hafta":
      return p.key.split("-")[1];
    case "ay":
      return `${ms[Number(p.from.slice(5, 7)) - 1]} ${p.from.slice(2, 4)}`;
    case "ceyrek":
      return `${p.key.split("-")[1].replace("C", "Ç")} ${p.from.slice(2, 4)}`;
    case "yil":
      return p.key;
  }
}

/** Dönem seçici için seçenekler (son 23 ay, 8 çeyrek, 2 yıl). */
export function periodOptions(gParam: Granularity): { value: string; label: string }[] {
  const g: Granularity = REPORT_GRANULARITIES.includes(gParam) ? gParam : "ay";
  const today = todayIstanbul();
  const lastMonth = addMonths(monthStart(today), -1);
  const start = periodOf(g, lastMonth);
  const n = g === "ay" ? 23 : g === "ceyrek" ? 8 : 2;
  const out: { value: string; label: string }[] = [];
  for (let i = 0; i < n; i++) {
    const p = shiftPeriod(start, -i);
    if (p.from < "2025-01-01") break;
    out.push({ value: p.key, label: p.label + (p.to > monthEnd(lastMonth) ? " (devam ediyor)" : "") });
  }
  return out;
}
