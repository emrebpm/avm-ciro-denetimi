import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addDays, addMonths, eachMonth, monthEnd, todayIstanbul } from "@/lib/dates";
import { periodDueDate } from "@/domain/periods";
import { latestRun, mallIn, one, rows } from "./common";

export async function getDashboard(user: AuthUser, mallIds: number[]) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    const today = todayIstanbul();
    const lastDay = addDays(today, -1);
    const month = run?.toMonth ?? addMonths(today, -1);
    const mEnd = monthEnd(month);
    const lyMonth = addMonths(month, -12);

    // Kiracı beyanı aylıktır: ay toplamları aylık beyanlardan, yıllık kıyas takvim ayıyla yapılır.
    const sumNet = (m: string) =>
      one<{ net: number }>(tx, sql`select coalesce(sum(net),0)::float8 as net from declarations where is_current and period_type = 'aylik' and period_start = ${m} and ${mallIn("mall_id", mallIds)}`);

    const [cur, prev] = await Promise.all([sumNet(month), sumNet(lyMonth)]);

    const evidence = await one<{ matched: number; total: number; ontime: number; cnt: number; expected: number }>(
      tx,
      sql`select
            coalesce(sum(d.net) filter (where exists (select 1 from evidence e where e.unit_id = d.unit_id and e.business_date between ${month} and ${mEnd} and e.kind in ('z_raporu', 'pos_gun_sonu'))),0)::float8 as matched,
            coalesce(sum(d.net),0)::float8 as total,
            count(*) filter (where not d.is_late)::int as ontime,
            count(*)::int as cnt,
            (select count(*)::int from leases l where l.start_date <= ${mEnd} and l.end_date >= ${month} and ${mallIn("l.mall_id", mallIds)}) as expected
          from declarations d
          where d.is_current and d.period_type = 'aylik' and d.period_start = ${month} and ${mallIn("d.mall_id", mallIds)}`,
    );

    const casesOpen = await one<{ n: number }>(tx, sql`select count(*)::int as n from cases where status <> 'kapandi' and ${mallIn("mall_id", mallIds)}`);

    const riskAgg = run
      ? await one<{ loss: number; flagged: number; certain: number }>(
          tx,
          sql`select coalesce(sum(est_rent_loss),0)::float8 as loss, count(*) filter (where probability >= 30)::int as flagged, count(*) filter (where has_certain)::int as certain
              from risk_scores where run_id = ${run.id} and month = ${month} and ${mallIn("mall_id", mallIds)}`,
        )
      : null;

    const distribution = run
      ? await rows<{ level: string; n: number }>(
          tx,
          sql`select case when probability >= 90 then 'kritik' when probability >= 60 then 'yuksek' when probability >= 30 then 'orta' else 'dusuk' end as level, count(*)::int as n
              from risk_scores where run_id = ${run.id} and month = ${month} and ${mallIn("mall_id", mallIds)} group by 1`,
        )
      : [];

    const topRisks = run
      ? await rows<{ unit_id: number; brand: string; unit_code: string; mall: string; category: string; probability: number; est_rent_loss: number; est_turnover_gap: number; priority: number; in_random_sample: boolean; rules: string }>(
          tx,
          sql`select r.unit_id, b.name as brand, u.code as unit_code, m.name as mall, c.name as category, r.probability, r.est_rent_loss::float8, r.est_turnover_gap::float8, r.priority, r.in_random_sample,
                (select string_agg(distinct e->>'ruleCode', ', ') from jsonb_array_elements(r.explanation) e) as rules
              from risk_scores r
              join leases l on l.id = r.lease_id join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
              join units u on u.id = r.unit_id join malls m on m.id = r.mall_id
              where r.run_id = ${run.id} and r.month = ${month} and r.probability >= 30 and ${mallIn("r.mall_id", mallIds)}
              order by r.priority desc, r.probability desc limit 8`,
        )
      : [];

    // Aylık net ciro: bu yıl ve geçen yıl
    const year = Number(today.slice(0, 4));
    const monthly = await rows<{ m: string; net: number }>(
      tx,
      sql`select to_char(period_start, 'YYYY-MM') as m, sum(net)::float8 as net
          from declarations where is_current and period_type = 'aylik' and period_start >= ${`${year - 1}-01-01`} and period_start <= ${lastDay} and ${mallIn("mall_id", mallIds)}
          group by 1 order by 1`,
    );
    const byMonth = new Map(monthly.map((r) => [r.m, r.net]));
    const trend = eachMonth(`${year}-01-01`, `${year}-12-01`).map((m) => {
      const mm = m.slice(5, 7);
      return {
        x: ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"][Number(mm) - 1],
        xLabel: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"][Number(mm) - 1],
        current: m.slice(0, 7) < today.slice(0, 7) ? byMonth.get(m.slice(0, 7)) ?? null : null,
        previous: byMonth.get(`${year - 1}-${mm}`) ?? null,
      };
    });

    const categories = await rows<{ category: string; net: number; m2: number; net_ly: number }>(
      tx,
      sql`with cur as (
            select b.category_id, sum(d.net) as net from declarations d join leases l on l.id = d.lease_id join brands b on b.id = l.brand_id
            where d.is_current and d.period_type = 'aylik' and d.period_start = ${month} and ${mallIn("d.mall_id", mallIds)} group by 1
          ), prev as (
            select b.category_id, sum(d.net) as net from declarations d join leases l on l.id = d.lease_id join brands b on b.id = l.brand_id
            where d.is_current and d.period_type = 'aylik' and d.period_start = ${lyMonth} and ${mallIn("d.mall_id", mallIds)} group by 1
          ), area as (
            select b.category_id, sum(u.net_m2) as m2 from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id
            where l.start_date <= ${mEnd} and l.end_date >= ${month} and ${mallIn("l.mall_id", mallIds)} group by 1
          )
          select c.name as category, coalesce(cur.net,0)::float8 as net, coalesce(area.m2,0)::float8 as m2, coalesce(prev.net,0)::float8 as net_ly
          from categories c join cur on cur.category_id = c.id left join prev on prev.category_id = c.id left join area on area.category_id = c.id
          order by net desc`,
    );

    const ayd = await one<{ value: number; period: string; source: string }>(
      tx,
      sql`select value, period::text, source from external_series where code = 'ayd_m2_ciro_genel' order by period desc limit 1`,
    );

    return {
      run,
      month,
      today,
      lastDay,
      kpi: {
        monthNet: cur?.net ?? 0,
        monthYoy: prev?.net ? (cur!.net - prev.net) / prev.net : null,
        declared: evidence?.cnt ?? 0,
        expected: evidence?.expected ?? 0,
        late: evidence ? evidence.cnt - evidence.ontime : 0,
        dueDate: periodDueDate("aylik", month),
        evidenceShare: evidence?.total ? evidence.matched / evidence.total : null,
        onTimeShare: evidence?.cnt ? evidence.ontime / evidence.cnt : null,
        openCases: casesOpen?.n ?? 0,
        estRentLoss: riskAgg?.loss ?? 0,
        flagged: riskAgg?.flagged ?? 0,
        certain: riskAgg?.certain ?? 0,
      },
      distribution,
      topRisks,
      trend,
      categories,
      ayd,
    };
  });
}
