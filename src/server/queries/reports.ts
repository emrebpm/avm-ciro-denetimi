import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addDays, addMonths, eachMonth, lastYearAligned, periodFromKey, periodOf, shiftPeriod, todayIstanbul, type Granularity, type Period } from "@/lib/dates";
import { mallIn, rows } from "./common";

export type Breakdown = "magaza" | "kategori" | "avm" | "kat";
export const BREAKDOWN_LABELS: Record<Breakdown, string> = { magaza: "Mağaza", kategori: "Kategori", avm: "AVM", kat: "Kat" };

export type ReportRow = {
  key: string;
  label: string;
  sub?: string;
  unitId?: number;
  net: number;
  netLy: number;
  m2: number;
  receipts: number;
  change: number | null;
  realChange: number | null;
  perM2: number | null;
  share: number;
};

function defaultKey(g: Granularity, today: string): string {
  const yesterday = addDays(today, -1);
  if (g === "ay") return periodOf("ay", addMonths(today, -1)).key;
  return periodOf(g, yesterday).key;
}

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
 * Dönem raporu: günlük beyandan türetilir. Geçen yıl kıyası gün hizalıdır (364 gün);
 * reel değişim kategori TÜFE'si ile hesaplanır. Devam eden dönem dünün tarihinde kesilir.
 */
export async function getPeriodReport(user: AuthUser, mallIds: number[], g: Granularity, keyParam: string | undefined, by: Breakdown) {
  const today = todayIstanbul();
  const yesterday = addDays(today, -1);
  let period: Period;
  try {
    period = periodFromKey(g, keyParam ?? defaultKey(g, today));
    if (!period.from || Number.isNaN(Date.parse(period.from))) throw new Error();
  } catch {
    period = periodFromKey(g, defaultKey(g, today));
  }
  const ongoing = period.to > yesterday;
  const to = ongoing ? yesterday : period.to;
  const from = period.from;
  const ly = lastYearAligned(from, to);

  return withScope(user.scope, async (tx) => {
    const groupExpr =
      by === "magaza" ? sql`u.id::text` : by === "kategori" ? sql`c.code` : by === "avm" ? sql`m.id::text` : sql`m.id::text || ':' || u.floor::text`;
    const labelExpr =
      by === "magaza" ? sql`min(b.name)` : by === "kategori" ? sql`min(c.name)` : by === "avm" ? sql`min(m.name)` : sql`min(m.name) || ' · ' || case when min(u.floor) = 0 then 'Zemin kat' when min(u.floor) < 0 then (-min(u.floor))::text || '. bodrum' else min(u.floor)::text || '. kat' end`;
    const subExpr = by === "magaza" ? sql`min(m.name) || ' · ' || min(u.code) || ' · ' || min(c.name)` : sql`null`;
    const data = await rows<{ key: string; label: string; sub: string | null; unit_id: number | null; cpi: string; net: number; net_ly: number; receipts: number; m2: number }>(
      tx,
      sql`with s as (
            select d.unit_id, d.lease_id,
                   sum(d.net) filter (where d.business_date between ${from} and ${to}) as net,
                   sum(d.net) filter (where d.business_date between ${ly.from} and ${ly.to}) as net_ly,
                   sum(d.receipt_count) filter (where d.business_date between ${from} and ${to}) as receipts
            from daily_sales d
            where d.is_current and (d.business_date between ${from} and ${to} or d.business_date between ${ly.from} and ${ly.to}) and ${mallIn("d.mall_id", mallIds)}
            group by d.unit_id, d.lease_id
          )
          select ${groupExpr} as key, ${labelExpr} as label, ${subExpr} as sub, ${by === "magaza" ? sql`min(u.id)` : sql`null`} as unit_id,
                 ${by === "kategori" || by === "magaza" ? sql`min(coalesce(c.cpi_code,'tufe_genel'))` : sql`'tufe_genel'`} as cpi,
                 coalesce(sum(s.net),0)::float8 as net, coalesce(sum(s.net_ly),0)::float8 as net_ly, coalesce(sum(s.receipts),0)::float8 as receipts,
                 coalesce(sum(u.net_m2) filter (where s.net is not null),0)::float8 as m2
          from s join units u on u.id = s.unit_id join malls m on m.id = u.mall_id
          join leases l on l.id = s.lease_id join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
          group by 1 order by net desc`,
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
    // m² verimliliği aylık karşılığa çevrilir (dönem gün sayısı / 30,4)
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
    const total = data.reduce((s, r) => s + r.net, 0);
    const list: ReportRow[] = data.map((r) => {
      const change = r.net_ly > 0 ? r.net / r.net_ly - 1 : null;
      const def = deflator(r.cpi);
      return {
        key: r.key,
        label: r.label,
        sub: r.sub ?? undefined,
        unitId: r.unit_id ?? undefined,
        net: r.net,
        netLy: r.net_ly,
        m2: r.m2,
        receipts: r.receipts,
        change,
        realChange: change != null && def ? (1 + change) / def - 1 : null,
        perM2: r.m2 > 0 ? (r.net / r.m2) * (30.4 / days) : null,
        share: total > 0 ? r.net / total : 0,
      };
    });
    const totNet = total;
    const totLy = data.reduce((s, r) => s + r.net_ly, 0);
    const totM2 = data.reduce((s, r) => s + r.m2, 0);
    const totReceipts = data.reduce((s, r) => s + r.receipts, 0);
    const totDef = deflator("tufe_genel");
    const totalsChange = totLy > 0 ? totNet / totLy - 1 : null;

    // Eğilim: son N dönem (bu yıl / geçen yıl)
    const n = g === "gun" ? 30 : g === "hafta" ? 13 : g === "ay" ? 12 : g === "ceyrek" ? 8 : 3;
    const periods: Period[] = [];
    for (let i = n - 1; i >= 0; i--) periods.push(shiftPeriod(period, -i));
    const trendFrom = lastYearAligned(periods[0].from, periods[0].to).from;
    const daily = await rows<{ d: string; net: number }>(
      tx,
      sql`select business_date::text as d, sum(net)::float8 as net from daily_sales where is_current and business_date between ${trendFrom} and ${to} and ${mallIn("mall_id", mallIds)} group by 1`,
    );
    const byDay = new Map(daily.map((r) => [r.d, r.net]));
    // Dönemin en az %80'i veriyle kaplı değilse (ör. veri başlangıcından önceki geçen yıl) değer gösterilmez.
    const sumRange = (a: string, b: string) => {
      let s = 0;
      let n = 0;
      let total = 0;
      for (let d = a; d <= b; d = addDays(d, 1)) {
        total++;
        const v = byDay.get(d);
        if (v != null) {
          s += v;
          n++;
        }
      }
      return n && n >= total * 0.8 ? s : null;
    };
    const trend = periods.map((p) => {
      const pTo = p.to > yesterday ? yesterday : p.to;
      const lyp = lastYearAligned(p.from, pTo);
      return { x: shortLabel(p), xLabel: p.label + (p.to > yesterday ? " (devam ediyor)" : ""), current: pTo >= p.from ? sumRange(p.from, pTo) : null, previous: sumRange(lyp.from, lyp.to) };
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
        realChange: totalsChange != null && totDef ? (1 + totalsChange) / totDef - 1 : null,
        perM2: totM2 > 0 ? (totNet / totM2) * (30.4 / days) : null,
        receipts: totReceipts,
        basket: totReceipts > 0 ? totNet / totReceipts : null,
        cpiChange: totDef ? totDef - 1 : null,
      },
      trend,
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

/** Dönem seçici için seçenekler (son 24 ay, 8 çeyrek, 3 yıl, 26 hafta, 45 gün). */
export function periodOptions(g: Granularity): { value: string; label: string }[] {
  const today = todayIstanbul();
  const start = periodOf(g, addDays(today, -1));
  const n = g === "gun" ? 45 : g === "hafta" ? 26 : g === "ay" ? 23 : g === "ceyrek" ? 8 : 2;
  const out: { value: string; label: string }[] = [];
  for (let i = 0; i < n; i++) {
    const p = shiftPeriod(start, -i);
    if (p.from < "2025-01-01") break;
    out.push({ value: p.key, label: p.label + (p.to >= today ? " (devam ediyor)" : "") });
  }
  return out;
}
