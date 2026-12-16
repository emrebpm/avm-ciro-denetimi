import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, eachMonth, monthStart, todayIstanbul } from "@/lib/dates";
import { latestRun, mallIn, one, rows, searchAny } from "@/server/queries/common";
import { resolvePeriod, type PeriodRange, type QueryPlan } from "@/domain/assistant/plan";

/*
 * Sorgu planını çalıştırır. Plan yalnız izinli seçenekler içerir (gösterge, kırılım, dönem, sıralama);
 * SQL burada sabittir, kullanıcının yazdığı metin yalnız parametre olarak (ad araması) girer.
 * Veri, kullanıcının yetkili olduğu ve ekranda seçili AVM'lerle sınırlıdır (RLS + mallIn).
 */

export type AnswerRow = {
  key: string;
  label: string;
  sub: string | null;
  value: number | null;
  cmp: number | null;
  delta: number | null;
  deltaPct: number | null;
  /** Değerin dayandığı ay sayısı (kıyasta iki dönemde ortak aylar). */
  months: number;
};

export type Answer = {
  range: PeriodRange;
  rows: AnswerRow[];
  /** Kıyas yapılamadığı için dışarıda kalan satır sayısı (ör. geçen yıl verisi olmayan mağaza). */
  excluded: number;
  /** Filtreye uyan toplam satır (limit öncesi). */
  total: number;
};

/** Satır × ay: pay ve payda (toplam göstergelerde payda 1, oranlarda m² veya ciro). */
type Raw = { key: string; label: string; sub: string | null; month: string; num: number | null; den: number | null };

export async function lastClosedMonth(user: AuthUser, mallIds: number[]): Promise<string | null> {
  const cap = monthStart(addMonths(todayIstanbul(), -1));
  const r = await withScope(user.scope, (tx) =>
    one<{ m: string | null }>(tx, sql`select max(period_start)::text as m from declarations where period_type = 'aylik' and is_current and ${mallIn("mall_id", mallIds)} and period_start <= ${cap}`),
  );
  return r?.m ?? null;
}

export async function executePlan(user: AuthUser, mallIds: number[], plan: QueryPlan, lastMonth: string): Promise<Answer> {
  const range = resolvePeriod(plan, lastMonth);
  const lo = range.cmpFrom && range.cmpFrom < range.from ? range.cmpFrom : range.from;
  const hi = range.to;

  const filters: SQL[] = [];
  if (plan.category) filters.push(searchAny(["c.name"], plan.category));
  if (plan.mall) filters.push(searchAny(["m.name"], plan.mall));
  if (plan.brand) filters.push(searchAny(["b.name"], plan.brand));
  const where = filters.length ? sql` and ${sql.join(filters, sql` and `)}` : sql``;


  const raw = await withScope(user.scope, async (tx) => {
    if (plan.metric === "risk" || plan.metric === "kira_etkisi") {
      const run = await latestRun(tx, user.orgId);
      if (!run) return [] as Raw[];
      const g = grainSql(plan.grain);
      const num = plan.metric === "risk" ? sql`sum(rs.probability)` : sql`sum(rs.est_rent_loss)`;
      const den = plan.metric === "risk" ? sql`count(*)` : sql`1`;
      return rows<Raw>(
        tx,
        sql`select ${g.key} as key, ${g.label} as label, ${g.sub} as sub, rs.month::text as month, (${num})::float8 as num, (${den})::float8 as den
            from risk_scores rs join leases l on l.id = rs.lease_id join units u on u.id = rs.unit_id join brands b on b.id = l.brand_id
                 join categories c on c.id = b.category_id join malls m on m.id = rs.mall_id
            where rs.run_id = ${run.id} and ${mallIn("rs.mall_id", mallIds)} and rs.month between ${lo} and ${hi}${where}
            group by ${g.group}, rs.month`,
      );
    }
    const g = grainSql(plan.grain);
    const [num, den] =
      plan.metric === "ciro_m2"
        ? [sql`sum(d.net)`, sql`sum(u.net_m2)`]
        : plan.metric === "gec_beyan"
          ? [sql`count(*) filter (where d.is_late)`, sql`1`]
          : plan.metric === "kira_ciro_orani"
            ? [sql`sum(a.payable_rent)`, sql`sum(d.net) filter (where a.payable_rent is not null)`]
            : [sql`sum(d.net)`, sql`1`];
    const join = plan.metric === "kira_ciro_orani" ? sql`left join accruals a on a.lease_id = d.lease_id and a.kind = 'aylik' and a.period_start = d.period_start` : sql``;
    return rows<Raw>(
      tx,
      sql`select ${g.key} as key, ${g.label} as label, ${g.sub} as sub, d.period_start::text as month, (${num})::float8 as num, (${den})::float8 as den
          from declarations d join leases l on l.id = d.lease_id join units u on u.id = d.unit_id join brands b on b.id = l.brand_id
               join categories c on c.id = b.category_id join malls m on m.id = d.mall_id ${join}
          where d.period_type = 'aylik' and d.is_current and ${mallIn("d.mall_id", mallIds)} and d.period_start between ${lo} and ${hi}${where}
          group by ${g.group}, d.period_start`,
    );
  });

  return plan.grain === "ay" ? shapeMonthly(plan, range, raw) : shapeRanked(plan, range, raw);
}

function grainSql(grain: QueryPlan["grain"]) {
  switch (grain) {
    case "kategori":
      return { key: sql`c.code`, label: sql`c.name`, sub: sql`null::text`, group: sql`c.code, c.name` };
    case "avm":
      return { key: sql`m.id::text`, label: sql`m.name`, sub: sql`null::text`, group: sql`m.id, m.name` };
    case "ay":
      return { key: sql`'ay'`, label: sql`'ay'`, sub: sql`null::text`, group: sql`1` };
    default:
      return { key: sql`u.id::text || '-' || b.id::text`, label: sql`b.name || ' · ' || u.code`, sub: sql`m.name || ' · ' || c.name`, group: sql`u.id, b.id, b.name, u.code, m.name, c.name` };
  }
}

const pct = (v: number | null, c: number | null) => (v != null && c != null && c !== 0 ? v / c - 1 : null);

/** Ay listesinden göstergenin değeri: toplam göstergelerde toplam, oran ve ortalamalarda pay/payda. */
function agg(list: Raw[]): number | null {
  if (!list.length) return null;
  let n = 0;
  let d = 0;
  for (const r of list) {
    n += r.num ?? 0;
    d += r.den ?? 0;
  }
  return d ? n / d : null;
}

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

/**
 * Kiracı/kategori/AVM sıralaması. Kıyas varsa benzer dönem kuralı: yalnız iki dönemde de verisi olan aylar
 * karşılaştırılır (yeni açılan, kapanan ya da beyanı eksik mağaza yanıltmasın). Hiç ortak ayı olmayan satır
 * değişime göre sıralamada dışarıda kalır.
 */
function shapeRanked(plan: QueryPlan, range: PeriodRange, raw: Raw[]): Answer {
  const shift = range.cmpFrom ? monthsBetween(range.cmpFrom, range.from) : 0;
  const groups = new Map<string, Raw[]>();
  for (const r of raw) groups.set(r.key, [...(groups.get(r.key) ?? []), r]);
  let excluded = 0;
  const list: AnswerRow[] = [];
  for (const [key, rs] of groups) {
    const inP = rs.filter((r) => r.month >= range.from && r.month <= range.to);
    if (!inP.length) continue;
    const head = inP[0];
    if (!shift) {
      list.push({ key, label: head.label, sub: head.sub, value: agg(inP), cmp: null, delta: null, deltaPct: null, months: inP.length });
      continue;
    }
    const cmpBy = new Map(rs.filter((r) => r.month >= range.cmpFrom! && r.month <= range.cmpTo!).map((r) => [r.month, r]));
    const pairedP = inP.filter((r) => cmpBy.has(addMonths(r.month, -shift)));
    if (!pairedP.length) {
      if (plan.rank_by !== "deger") {
        excluded++;
        continue;
      }
      list.push({ key, label: head.label, sub: head.sub, value: agg(inP), cmp: null, delta: null, deltaPct: null, months: inP.length });
      continue;
    }
    const v = agg(pairedP);
    const c = agg(pairedP.map((r) => cmpBy.get(addMonths(r.month, -shift))!));
    list.push({ key, label: head.label, sub: head.sub, value: v, cmp: c, delta: v != null && c != null ? v - c : null, deltaPct: pct(v, c), months: pairedP.length });
  }
  const by = (r: AnswerRow) => (plan.rank_by === "degisim" ? r.delta : plan.rank_by === "degisim_yuzde" ? r.deltaPct : r.value);
  const val = (r: AnswerRow) => by(r) ?? (plan.sort === "artan" ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);
  list.sort((a, b) => (plan.sort === "artan" ? val(a) - val(b) : val(b) - val(a)));
  return { range, rows: list.slice(0, plan.limit), excluded, total: list.length };
}

function shapeMonthly(plan: QueryPlan, range: PeriodRange, raw: Raw[]): Answer {
  const shift = range.cmpFrom ? monthsBetween(range.cmpFrom, range.from) : 0;
  const byMonth = new Map(raw.map((r) => [r.month, r]));
  const months = eachMonth(range.from, range.to).slice(-36);
  const list = months.map((m) => {
    const cur = byMonth.get(m);
    const prev = shift ? byMonth.get(addMonths(m, -shift)) : undefined;
    const v = cur ? agg([cur]) : null;
    const c = prev ? agg([prev]) : null;
    return { key: m, label: m, sub: null, value: v, cmp: c, delta: v != null && c != null ? v - c : null, deltaPct: pct(v, c), months: 1 };
  });
  return { range, rows: list, excluded: 0, total: list.length };
}
