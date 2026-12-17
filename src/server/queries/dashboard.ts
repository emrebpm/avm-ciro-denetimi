import "server-only";
import { sql } from "drizzle-orm";
import { withScope, type Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addDays, addMonths, eachMonth, monthEnd, todayIstanbul } from "@/lib/dates";
import { periodDueDate } from "@/domain/periods";
import { latestRun, mallIn, one, rows } from "./common";

/** Öncelikli mağaza sırası: beklenen kayıp (risk × tahmini kira etkisi, varsayılan), yalnız risk puanı ya da yalnız tahmini kira etkisi. */
export type PriorityOrder = "oncelik" | "risk" | "etki";

export async function getDashboard(user: AuthUser, mallIds: number[], opts: { order?: PriorityOrder } = {}) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    const today = todayIstanbul();
    const lastDay = addDays(today, -1);
    const month = run?.toMonth ?? addMonths(today, -1);
    const lyMonth = addMonths(month, -12);

    // Kiracı beyanı aylıktır: ay toplamları aylık beyanlardan, yıllık kıyas takvim ayıyla yapılır.
    const sumNet = (m: string) =>
      one<{ net: number }>(tx, sql`select coalesce(sum(net),0)::float8 as net from declarations where is_current and period_type = 'aylik' and period_start = ${m} and ${mallIn("mall_id", mallIds)}`);

    const [cur, prev] = await Promise.all([sumNet(month), sumNet(lyMonth)]);

    const evidence = await loadEvidenceCoverage(tx, mallIds, month, today);

    const zMissing = await loadZMissing(tx, mallIds, month);

    const casesOpen = await one<{ n: number }>(tx, sql`select count(*)::int as n from cases where status <> 'kapandi' and ${mallIn("mall_id", mallIds)}`);

    const riskAgg = run
      ? await one<{ loss: number; flaggedLoss: number; flagged: number; certain: number; units: number }>(
          tx,
          sql`select coalesce(sum(est_rent_loss),0)::float8 as loss, coalesce(sum(est_rent_loss) filter (where probability >= 30),0)::float8 as "flaggedLoss",
                     count(*) filter (where probability >= 30)::int as flagged, count(*) filter (where has_certain)::int as certain, count(*)::int as units
              from risk_scores where run_id = ${run.id} and month = ${month} and ${mallIn("mall_id", mallIds)}`,
        )
      : null;

    // Vakası açılmamış kesin bulgular: aydan bağımsız iş kuyruğu (son analiz, bastırılmamış). Aynı mağaza-ayın birden çok kuralı
    // tek satırda toplanır; kira etkisi mağaza-ay başına bir kez sayılır (kural başına değil). Liste sınırsız, ekranda ilk 5 açık.
    const certainQueue = run ? await loadCertainQueue(tx, mallIds, run.id) : [];

    const funnel = run ? await loadMoneyFunnel(tx, mallIds, run) : null;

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
              order by ${opts.order === "risk" ? sql`r.probability desc, r.est_rent_loss desc` : opts.order === "etki" ? sql`r.est_rent_loss desc, r.probability desc` : sql`r.priority desc, r.probability desc`} limit 8`,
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

    const categories = await loadCategoryYield(tx, mallIds, month, lyMonth);

    // AYD kıyası bölgeye göre: seçili AVM'lerin hepsi İstanbul'daysa İstanbul, hiçbiri değilse Anadolu, karışıksa Türkiye.
    const cities = await rows<{ city: string }>(tx, sql`select distinct city from malls where ${mallIn("id", mallIds)}`);
    const region = cities.length && cities.every((c) => c.city === "İstanbul") ? "istanbul" : cities.length && cities.every((c) => c.city !== "İstanbul") ? "anadolu" : "genel";
    const aydRow = await one<{ value: number; period: string; source: string }>(
      tx,
      sql`select value, period::text, source from external_series where code = ${`ayd_m2_ciro_${region}`} order by period desc limit 1`,
    );
    const ayd = aydRow ? { ...aydRow, region: region === "istanbul" ? "İstanbul" : region === "anadolu" ? "Anadolu" : "Türkiye" } : null;

    const pending = await one<{ corrections: number; drafts: number; missingAccruals: number }>(
      tx,
      sql`select (select count(*)::int from correction_requests where status = 'beklemede' and ${mallIn("mall_id", mallIds)}) as corrections,
                 (select count(*)::int from accruals where status = 'taslak' and not declaration_missing and ${mallIn("mall_id", mallIds)}) as drafts,
                 (select count(*)::int from accruals where status = 'taslak' and declaration_missing and ${mallIn("mall_id", mallIds)}) as "missingAccruals"`,
    );

    return {
      run,
      month,
      today,
      lastDay,
      zMissing,
      kpi: {
        monthNet: cur?.net ?? 0,
        monthYoy: prev?.net ? (cur!.net - prev.net) / prev.net : null,
        declared: evidence?.cnt ?? 0,
        expected: evidence?.expected ?? 0,
        late: evidence ? evidence.cnt - evidence.ontime : 0,
        dueDate: periodDueDate("aylik", month),
        evidenceShare: evidence?.total ? evidence.matched / evidence.total : null,
        evidence: {
          zShare: evidence?.total ? evidence.z_net / evidence.total : null,
          posShare: evidence?.total ? evidence.pos_net / evidence.total : null,
          noneShare: evidence?.total ? (evidence.total - evidence.z_net - evidence.pos_net) / evidence.total : null,
          zUnits: evidence?.z_units ?? 0,
          partialUnits: evidence?.partial_units ?? 0,
          posUnits: evidence?.pos_units ?? 0,
          noneUnits: evidence?.none_units ?? 0,
        },
        // Zamanında beyan oranı: payda süresi dolmuş tüm yükümlülükler (beyan vermeyen de dahil).
        onTime: evidence?.ontime ?? 0,
        onTimeShare: evidence?.expected ? evidence.ontime / evidence.expected : null,
        openCases: casesOpen?.n ?? 0,
        estRentLoss: riskAgg?.loss ?? 0,
        flaggedRentLoss: riskAgg?.flaggedLoss ?? 0,
        scoredUnits: riskAgg?.units ?? 0,
        flagged: riskAgg?.flagged ?? 0,
        certain: riskAgg?.certain ?? 0,
      },
      distribution,
      funnel,
      certainQueue,
      pending,
      topRisks,
      trend,
      categories,
      ayd,
    };
  });
}

/**
 * Ayın belge kapsamı (Genel bakış): Z raporu olan, yalnız banka POS kaydı olan (nakit satış doğrulanamaz) ve hiç belgesi
 * olmayan ciro. Kapsam beyanı veren kiracının belgesiyle ve sözleşmenin o aydaki günleriyle ölçülür (K06): devir ayında
 * eski kiracının Z'si yeni kiracının cirosunu kapsamaz, tek günlük belge de ayın tamamını kapsamaz. Ciro belgeli gün
 * oranıyla dilimlenir; Z'si yalnız bazı günler için olan mağazalar "kısmi" sayılır.
 */
export async function loadEvidenceCoverage(tx: Tx, mallIds: number[], month: string, today: string) {
  const mEnd = monthEnd(month);
  return one<{ matched: number; z_net: number; pos_net: number; z_units: number; partial_units: number; pos_units: number; none_units: number; total: number; ontime: number; cnt: number; expected: number }>(
    tx,
    sql`with d0 as (
          select d.*,
                 -- Sözleşmenin kendi son günü (K8): ayın ertesi ayında declaration_due_day, ay sonunu aşmaz.
                 (date_trunc('month', ${month}::date + interval '1 month')::date
                   + (least(l.declaration_due_day, extract(day from date_trunc('month', ${month}::date + interval '2 month') - interval '1 day')::int) - 1)) as due_date,
                 greatest(${month}::date, l.start_date) as w_from, least(${mEnd}::date, l.end_date) as w_to
          from declarations d join leases l on l.id = d.lease_id
          where d.is_current and d.period_type = 'aylik' and d.period_start = ${month} and ${mallIn("d.mall_id", mallIds)}
        ), d as (
          select d0.*, greatest(1, d0.w_to - d0.w_from + 1) as days,
                 (select count(distinct e.business_date) from evidence e
                   where e.unit_id = d0.unit_id and e.tenant_id = d0.tenant_id and e.kind = 'z_raporu' and e.business_date between d0.w_from and d0.w_to)::int as z_days,
                 (select count(distinct e.business_date) from evidence e
                   where e.unit_id = d0.unit_id and e.tenant_id = d0.tenant_id and e.kind in ('z_raporu', 'pos_gun_sonu') and e.business_date between d0.w_from and d0.w_to)::int as doc_days
          from d0
        )
        select
          coalesce(sum(d.net * least(1, doc_days::float8 / days)),0)::float8 as matched,
          coalesce(sum(d.net * least(1, z_days::float8 / days)),0)::float8 as z_net,
          coalesce(sum(d.net * least(1, greatest(0, doc_days - z_days)::float8 / days)),0)::float8 as pos_net,
          count(*) filter (where z_days >= days)::int as z_units,
          count(*) filter (where z_days > 0 and z_days < days)::int as partial_units,
          count(*) filter (where z_days = 0 and doc_days > 0)::int as pos_units,
          count(*) filter (where doc_days = 0)::int as none_units,
          coalesce(sum(d.net),0)::float8 as total,
          count(*) filter (where not d.is_late and coalesce(d.first_submitted_at, d.submitted_at) <= (d.due_date + 1)::timestamptz)::int as ontime,
          count(*)::int as cnt,
          -- Beklenen: dönemde etkin sözleşmeler; son günü henüz gelmemiş ve beyan vermemiş olanlar sayılmaz.
          (select count(*)::int from leases l where l.start_date <= ${mEnd} and l.end_date >= ${month} and ${mallIn("l.mall_id", mallIds)}
             and ((date_trunc('month', ${month}::date + interval '1 month')::date
                   + (least(l.declaration_due_day, extract(day from date_trunc('month', ${month}::date + interval '2 month') - interval '1 day')::int) - 1)) < ${today}::date
                  or exists (select 1 from declarations x where x.lease_id = l.id and x.is_current and x.period_type = 'aylik' and x.period_start = ${month}))) as expected
        from d`,
  );
}

/**
 * Belge protokolü olduğu hâlde sözleşmenin bu aydaki hiçbir günü için kendi Z raporu gelmeyen mağazalar (sözleşmeye
 * aykırılık ve kör nokta). Devir ayında eski kiracının Z'si yeni kiracıyı listeden düşürmez (K06).
 */
export async function loadZMissing(tx: Tx, mallIds: number[], month: string) {
  const mEnd = monthEnd(month);
  return rows<{ unit_id: number; code: string; brand: string; mall: string; has_pos: boolean; declared: boolean }>(
    tx,
    sql`select u.id as unit_id, u.code, b.name as brand, m.name as mall,
               exists (select 1 from evidence e where e.unit_id = l.unit_id and e.tenant_id = l.tenant_id and e.kind = 'pos_gun_sonu'
                        and e.business_date between greatest(${month}::date, l.start_date) and least(${mEnd}::date, l.end_date)) as has_pos,
               exists (select 1 from declarations d where d.lease_id = l.id and d.is_current and d.period_type = 'aylik' and d.period_start = ${month}) as declared
        from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
        where l.document_protocol and l.start_date <= ${mEnd} and l.end_date >= ${month} and ${mallIn("l.mall_id", mallIds)}
          and not exists (select 1 from evidence e where e.unit_id = l.unit_id and e.tenant_id = l.tenant_id and e.kind = 'z_raporu'
                           and e.business_date between greatest(${month}::date, l.start_date) and least(${mEnd}::date, l.end_date))
        order by m.name, b.name`,
  );
}

/**
 * Kira farkı hunisi (tek para dili): son analizin dönemi boyunca tahmini ek ciro kirası.
 *  - Şüpheli: risk puanı 30 ve üstü sözleşme-aylarının tahmini kira etkisi (kesin bulgular dahil).
 *  - Kesin bulgu: bunlardan belgeye dayalı (kesin) bulgusu olanlar.
 *  - Doğrulanan: vaka kararıyla tahakkuk defterine yazılan denetim farkı (iptal edilen hariç).
 *  - Faturalanan: doğrulananlardan onaylanan ya da ERP'ye aktarılan.
 * Aşamalar aynı birimdedir (ek kira, KDV hariç), her aşama bir öncekinin alt kümesidir.
 */
export async function loadMoneyFunnel(tx: Tx, mallIds: number[], run: { id: number; fromMonth: string; toMonth: string }) {
  const risk = await one<{ suspect: number; suspectN: number; suspectLeases: number; certain: number; certainN: number; certainLeases: number }>(
    tx,
    sql`select coalesce(sum(est_rent_loss) filter (where probability >= 30), 0)::float8 as suspect,
               count(*) filter (where probability >= 30)::int as "suspectN",
               count(distinct lease_id) filter (where probability >= 30)::int as "suspectLeases",
               coalesce(sum(est_rent_loss) filter (where has_certain), 0)::float8 as certain,
               count(*) filter (where has_certain)::int as "certainN",
               count(distinct lease_id) filter (where has_certain)::int as "certainLeases"
        from risk_scores where run_id = ${run.id} and ${mallIn("mall_id", mallIds)}`,
  );
  const acc = await one<{ verified: number; verifiedCases: number; billed: number; billedN: number }>(
    tx,
    sql`select coalesce(sum(additional_rent) filter (where status <> 'iptal'), 0)::float8 as verified,
               count(distinct coalesce(case_id, -id)) filter (where status <> 'iptal')::int as "verifiedCases",
               coalesce(sum(additional_rent) filter (where status in ('onaylandi', 'aktarildi')), 0)::float8 as billed,
               count(*) filter (where status in ('onaylandi', 'aktarildi'))::int as "billedN"
        from accruals where kind = 'denetim_farki' and period_start >= ${run.fromMonth} and ${mallIn("mall_id", mallIds)}`,
  );
  return {
    from: run.fromMonth,
    to: run.toMonth,
    suspect: risk?.suspect ?? 0,
    suspectN: risk?.suspectN ?? 0,
    suspectLeases: risk?.suspectLeases ?? 0,
    certain: risk?.certain ?? 0,
    certainN: risk?.certainN ?? 0,
    certainLeases: risk?.certainLeases ?? 0,
    verified: acc?.verified ?? 0,
    verifiedCases: acc?.verifiedCases ?? 0,
    billed: acc?.billed ?? 0,
    billedN: acc?.billedN ?? 0,
  };
}
export type MoneyFunnel = Awaited<ReturnType<typeof loadMoneyFunnel>>;

/**
 * Vakası açılmamış kesin bulgular, sözleşme ve ay başına. Kapsam ve vaka önerisi sözleşmeyle sınırlı (K07): devir ayında
 * bir kiracının vakası öbür kiracının bulgusunu gizlemez, öbür sözleşmenin vakası önerilmez.
 */
export async function loadCertainQueue(tx: Tx, mallIds: number[], runId: number) {
  return rows<{ unit_id: number; lease_id: number; brand: string; unit_code: string; mall: string; month: string; rule_codes: string[]; message: string; finding_count: number; rent_loss: number; open_case_id: number | null }>(
    tx,
    sql`select f.unit_id, f.lease_id, b.name as brand, u.code as unit_code, m.name as mall, f.month::text,
               array_agg(distinct f.rule_code order by f.rule_code) as rule_codes,
               (array_agg(f.message order by f.rule_code))[1] as message, count(*)::int as finding_count,
               coalesce((select r.est_rent_loss from risk_scores r where r.run_id = ${runId} and r.unit_id = f.unit_id and r.lease_id = f.lease_id and r.month = f.month), 0)::float8 as rent_loss,
               -- Sözleşmenin başka aylar için açık vakası (W5): aynı sözleşmeye ikinci vaka açılmasın, mevcut vaka önerilsin.
               (select c.id from cases c where c.lease_id = f.lease_id and c.status <> 'kapandi' order by c.id desc limit 1) as open_case_id
        from findings f join leases l on l.id = f.lease_id join brands b on b.id = l.brand_id join units u on u.id = f.unit_id join malls m on m.id = f.mall_id
        where f.run_id = ${runId} and f.certainty = 'kesin' and not f.suppressed and ${mallIn("f.mall_id", mallIds)}
          and not exists (select 1 from cases c where c.lease_id = f.lease_id and f.month between c.month and coalesce(c.month_to, c.month))
        group by f.unit_id, f.lease_id, b.name, u.code, m.name, f.month
        order by rent_loss desc, f.month desc`,
  );
}

/**
 * Kategori m² verimi: yalnız beyan veren mağazaların cirosu ve alanı (Dönem raporlarıyla aynı yöntem). Yıllık değişim m²
 * başınadır: geçen yılın verimi o ay beyan veren mağazaların o günkü alanıyla hesaplanır, yeni açılan mağaza büyümeyi
 * şişirmez. Alan sözleşmenin o aydaki gün payıyla sayılır (K11): devir ayında iki sözleşme satırı olan 100 m² birim
 * 200 m² olmaz; kiracı ve kategori değişiyorsa alan iki kategoriye günlerine göre bölünür.
 */
export async function loadCategoryYield(tx: Tx, mallIds: number[], month: string, lyMonth: string) {
  return rows<{ category: string; net: number; m2: number; units: number; net_ly: number; m2_ly: number }>(
    tx,
    sql`with d as (
          select b.category_id, d.period_start, d.net, d.unit_id,
                 u.net_m2 * greatest(0, least((d.period_start + interval '1 month' - interval '1 day')::date, l.end_date) - greatest(d.period_start, l.start_date) + 1)::float8
                   / ((d.period_start + interval '1 month' - interval '1 day')::date - d.period_start + 1) as net_m2
          from declarations d join leases l on l.id = d.lease_id join brands b on b.id = l.brand_id join units u on u.id = d.unit_id
          where d.is_current and d.period_type = 'aylik' and d.period_start in (${month}, ${lyMonth}) and ${mallIn("d.mall_id", mallIds)}
        )
        select c.name as category,
               coalesce(sum(d.net) filter (where d.period_start = ${month}),0)::float8 as net,
               coalesce(sum(d.net_m2) filter (where d.period_start = ${month}),0)::float8 as m2,
               count(distinct d.unit_id) filter (where d.period_start = ${month})::int as units,
               coalesce(sum(d.net) filter (where d.period_start = ${lyMonth}),0)::float8 as net_ly,
               coalesce(sum(d.net_m2) filter (where d.period_start = ${lyMonth}),0)::float8 as m2_ly
        from categories c join d on d.category_id = c.id
        group by c.name having count(*) filter (where d.period_start = ${month}) > 0
        order by net desc`,
  );
}
