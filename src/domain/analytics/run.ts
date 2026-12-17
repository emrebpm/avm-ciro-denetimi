/**
 * Analiz çalıştırması (gece işi): tahmin → kural → risk skoru.
 * Girdi bellekte hazırlanmış veri kümesidir; çıktı veritabanına sürümlü olarak yazılır (src/server/services/analysis.ts).
 * Kiracı beyanı aylıktır; Z raporu, banka POS, ziyaretçi ve elektrik verisi günlük gelir ve ay toplamına çevrilir.
 */
import { addMonths, daysInMonth, eachDay, eachMonth, monthEnd, monthStart } from "@/lib/dates";
import { mean, median, quantile } from "@/domain/stats";
import { contractTurnover } from "@/domain/rent";
import { leaseForMonth } from "@/domain/leases";
import { periodDueDate, periodEnd, periodMonths, periodsEndingIn } from "@/domain/periods";
import {
  ensembleWeights,
  imputeFootfall,
  intervalFromResiduals,
  peerForecasts,
  trafficForecast,
  type ModelKey,
} from "@/domain/forecast/models";
import { evaluateRules, type PeriodCheck, type UnitMonthContext } from "@/domain/rules/engine";
import { pickRandomSample, scoreUnitMonth } from "@/domain/risk";
import type { AnalysisInput, AnalysisOutput, FindingOut, MonthlyForecastOut, RiskOut, UnitInfo, ZRow } from "./types";

type MonthAgg = {
  leaseId?: number;
  net: number;
  gross: number;
  refunds: number;
  discounts: number;
  vat: number;
  cash: number;
  card: number;
  other: number;
  receipts: number;
};

export function runAnalysis(input: AnalysisInput): AnalysisOutput {
  const started = Date.now();
  const firstMonth = input.months[0];
  const dataStart = minDate(input);

  /* ---- Aylık beyanlar ---- */
  const agg = new Map<number, Map<string, MonthAgg>>();
  for (const [unitId, months] of input.sales) {
    const m = new Map<string, MonthAgg>();
    for (const r of months.values()) if (r.month <= input.lastDataDate) m.set(r.month, r);
    agg.set(unitId, m);
  }

  /* ---- AVM ziyaretçi (sayaç arızası düzeltilmiş) ---- */
  const footfall = new Map<number, Map<string, number>>();
  const footfallMonthly = new Map<number, Map<string, number>>();
  for (const [mallId, days] of input.mallDays) {
    const fd = new Map<string, number>();
    const fm = new Map<string, number>();
    for (const d of eachDay(dataStart, input.lastDataDate)) {
      const v = imputeFootfall(d, (x) => days.get(x));
      fd.set(d, v);
      const k = monthStart(d);
      fm.set(k, (fm.get(k) ?? 0) + v);
    }
    footfall.set(mallId, fd);
    footfallMonthly.set(mallId, fm);
  }

  const isClosed = (unitId: number, date: string) =>
    (input.closures.get(unitId) ?? []).some((c) => c.start <= date && date <= c.end);

  const openShareOf = (unitId: number, month: string) => {
    const days = eachDay(month, monthEnd(month) < input.lastDataDate ? monthEnd(month) : input.lastDataDate);
    return days.length ? days.filter((d) => !isClosed(unitId, d)).length / days.length : 1;
  };

  const historyMonths = (u: UnitInfo, before: string) => {
    let n = 0;
    for (const [m, a] of agg.get(u.unitId) ?? []) if (m < before && a.net > 0 && (a.leaseId == null || a.leaseId === u.leaseId)) n++;
    return n;
  };

  const ruleWeights = new Map(input.rules.map((r) => [r.code, r.weight]));
  const pastErrors = new Map<number, Record<ModelKey, number[]>>();
  const residualPool: number[] = [];
  const monthly: MonthlyForecastOut[] = [];
  const findings: FindingOut[] = [];
  const risks: RiskOut[] = [];
  const findingMonths = new Map<string, Set<string>>(); // unit|rule → aylar
  const coverage: boolean[] = [];
  type PeerStat = { unitId: number; categoryCode: string; cashShare: number; refundRate: number; logProd: number };
  const statsByMonth = new Map<string, PeerStat[]>();
  const absErrors: number[] = [];

  for (const month of input.months) {
    const mEnd = monthEnd(month) < input.lastDataDate ? monthEnd(month) : input.lastDataDate;
    const days = eachDay(month, mEnd);
    // Sözleşmesi ay sonundan önce başlamış tüm mağazalar; beyan vermeyenler de (R07) değerlendirilir.
    const active = input.units.flatMap((u) => {
      const decl = agg.get(u.unitId)?.get(month);
      const lease = leaseForMonth(input.leasesByUnit?.get(u.unitId) ?? [u], month, decl?.leaseId, mEnd);
      return lease && (decl || historyMonths(lease, month) > 0) ? [lease] : [];
    });
    const unitsById = new Map(active.map((u) => [u.unitId, u]));

    /* Emsal grup (kesitsel, nominal) */
    const peer = peerForecasts(
      active.map((u) => ({
        unitId: u.unitId,
        mallId: u.mallId,
        categoryCode: u.categoryCode,
        netM2: u.netM2,
        sales: agg.get(u.unitId)?.get(month)?.net ?? 0,
      })),
    );

    /* Kategori emsal istatistikleri (kurallar için) */
    const monthStats: PeerStat[] = [];
    for (const u of active) {
      const a = agg.get(u.unitId)?.get(month);
      if (!a) continue;
      const collected = a.cash + a.card + a.other;
      if (a.net <= 0 || collected <= 0 || a.gross <= 0) continue;
      monthStats.push({ unitId: u.unitId, categoryCode: u.categoryCode, cashShare: a.cash / collected, refundRate: a.refunds / a.gross, logProd: Math.log(a.net / u.netM2) });
    }
    statsByMonth.set(month, monthStats);
    // Oran tipi ölçüler (nakit payı, iade oranı) için emsal havuzu: aynı kategori, son 12 ay, kendisi hariç.
    // Oranlar kategoriye özgü olduğundan farklı kategoriler karıştırılmaz; havuz 8 gözlemden azsa kural çalışmaz.
    // m² verimliliği nominal olduğundan yalnız aynı ay kullanılır.
    const pooledFor = (u: UnitInfo) => {
      const window = eachMonth(addMonths(month, -11), month).flatMap((m) => statsByMonth.get(m) ?? []);
      return window.filter((p) => p.categoryCode === u.categoryCode && p.unitId !== u.unitId);
    };

    const monthRisks: RiskOut[] = [];
    const pendingResiduals: number[] = [];

    for (const u of active) {
      const decl = input.sales.get(u.unitId)?.get(month) ?? null;
      const a: MonthAgg = decl ?? { net: 0, gross: 0, refunds: 0, discounts: 0, vat: 0, cash: 0, card: 0, other: 0, receipts: 0 };
      const coldStart = historyMonths(u, month) < 3;
      const openShare = openShareOf(u.unitId, month);

      // Trafik zinciri (en fazla 3 gün kapalı kalınan, beyanı olan aylar)
      const hist = eachMonth(addMonths(month, -13), addMonths(month, -1))
        .map((m) => ({ m, a: agg.get(u.unitId)?.get(m) }))
        .filter((x) => x.a && (x.a.leaseId == null || x.a.leaseId === u.leaseId) && openShareOf(u.unitId, x.m) >= 0.9)
        .map((x) => ({ month: x.m, footfall: footfallMonthly.get(u.mallId)?.get(x.m) ?? 0, receipts: x.a!.receipts, net: x.a!.net }));
      const cpiCode = input.categoryCpiCode.get(u.categoryCode) ?? "tufe_genel";
      const cpiSeries = input.cpi.get(cpiCode) ?? input.cpi.get("tufe_genel");
      const traffic = trafficForecast({
        monthFootfall: days.reduce((s, d) => s + (footfall.get(u.mallId)?.get(d) ?? 0), 0) * openShare,
        history: hist,
        cpiTarget: cpiSeries?.get(month),
        cpiHistory: cpiSeries,
        sameMonthLastYear: addMonths(month, -12),
      });

      // Çok değişkenli regresyon (sabit etkili log-log panel; src/domain/forecast/regression.ts)
      const own = agg.get(u.unitId);
      const reg = input.regression?.get(input.leasesByUnit ? u.leaseId : u.unitId)?.get(month);
      const regression = reg ? reg.expected : null;
      const peerValue = peer.has(u.unitId) ? peer.get(u.unitId)! * openShare * (days.length / daysInMonth(month)) : null;

      const errs = pastErrors.get(u.leaseId) ?? { peer: [], traffic: [], regression: [] };
      pastErrors.set(u.leaseId, errs);
      const available = { peer: peerValue != null && peerValue > 0, traffic: traffic != null && traffic > 0, regression: regression != null && regression > 0 };
      if (coldStart) {
        available.traffic = false;
        available.regression = false;
      }
      const w = ensembleWeights(available, errs);
      const expected = (peerValue ?? 0) * w.peer + (traffic ?? 0) * w.traffic + (regression ?? 0) * w.regression;

      let forecast: { expected: number; lower: number; upper: number } | undefined;
      if (expected > 0) {
        const { lower, upper } = intervalFromResiduals(expected, residualPool.slice(-800));
        forecast = { expected, lower, upper };
        monthly.push({
          unitId: u.unitId,
          month,
          declared: round(a.net),
          peer: peerValue == null ? null : round(peerValue),
          traffic: traffic == null ? null : round(traffic),
          regression: regression == null ? null : round(regression),
          regressionLower: reg ? round(reg.lower) : null,
          regressionUpper: reg ? round(reg.upper) : null,
          weights: { peer: round3(w.peer), traffic: round3(w.traffic), regression: round3(w.regression) },
          expected: round(expected),
          lower: round(lower),
          upper: round(upper),
          coldStart,
        });
        if (a.net > 0 && !coldStart) {
          const res = Math.log(a.net / expected);
          pendingResiduals.push(res);
          coverage.push(a.net >= lower && a.net <= upper);
          absErrors.push(Math.abs(a.net / expected - 1));
        }
      }
      if (a.net > 0) {
        if (peerValue) errs.peer.push(Math.log(a.net / peerValue));
        if (traffic) errs.traffic.push(Math.log(a.net / traffic));
        if (regression) errs.regression.push(Math.log(a.net / regression));
      }

      // Kurallar
      const belongs = (e: { date: string; tenantId?: number }) => e.date >= u.leaseStart && e.date <= u.leaseEnd && (e.tenantId == null || e.tenantId === u.tenantId);
      const zAll = (input.z.get(u.unitId) ?? []).filter(belongs);
      const zMonth = zAll.filter((z) => z.date >= month && z.date <= mEnd);
      const zPrev = new Map<number, ZRow>();
      for (const z of zAll) if (z.date < month) zPrev.set(z.deviceId, z);
      const pooled = pooledFor(u);
      const sameMonth = monthStats.filter((p) => p.categoryCode === u.categoryCode && p.unitId !== u.unitId);
      const activityMap = input.activity.get(u.unitId) ?? new Map();
      const recentKwh = [...activityMap.values()].filter((x) => x.date < month && x.date >= addMonths(month, -3)).map((x) => x.kwh);
      const lc = { late: 0, corrections: 0 };
      for (const m of eachMonth(addMonths(month, -5), month)) {
        const v = input.lateAndCorrections.get(u.unitId)?.get(m);
        if (v) {
          lc.late += v.late;
          lc.corrections += v.corrections;
        }
      }
      const periods: PeriodCheck[] = [];
      for (const p of periodsEndingIn(month)) {
        const pd = (input.periods.get(u.unitId) ?? []).find((x) => x.type === p.type && x.start === p.start && (x.leaseId == null || x.leaseId === u.leaseId));
        if (!pd) continue;
        const ms = periodMonths(p.type, p.start).filter((m) => m >= monthOf(u.leaseStart) && m <= u.leaseEnd);
        const declared = ms.filter((m) => {
          const d = own?.get(m);
          return d && (d.leaseId == null || d.leaseId === u.leaseId);
        });
        periods.push({
          type: p.type,
          start: p.start,
          end: periodEnd(p.type, p.start),
          declared: pd.net,
          monthlySum: declared.reduce((sum, m) => sum + own!.get(m)!.net, 0),
          monthsDeclared: declared.length,
          monthsTotal: ms.length,
          months: declared.map((m) => {
            const t = u.termsFor(m);
            return { month: m, declared: own!.get(m)!.net, minRent: t.minRent, tiers: t.tiers };
          }),
        });
      }

      const ctx: UnitMonthContext = {
        unitId: u.unitId,
        month,
        days,
        coldStart,
        decl,
        dueDate: periodDueDate("aylik", month, u.dueDay),
        asOf: input.lastDataDate,
        periods,
        z: zMonth,
        zPrevByDevice: zPrev,
        pos: (input.pos.get(u.unitId) ?? []).filter((p) => p.date >= month && p.date <= mEnd && belongs(p)),
        mallDays: input.mallDays.get(u.mallId) ?? new Map(),
        activity: activityMap,
        activityMedianKwh: recentKwh.length ? median(recentKwh) : median([...activityMap.values()].map((x) => x.kwh)),
        closures: input.closures.get(u.unitId) ?? [],
        forecast,
        peers: {
          cashShare: pooled.map((p) => p.cashShare),
          refundRate: pooled.map((p) => p.refundRate),
          logProductivity: sameMonth.map((p) => p.logProd),
        },
        regression: reg,
        external: input.external?.get(u.unitId)?.get(month),
        netM2: u.netM2,
        lateCount: lc.late,
        correctionCount: lc.corrections,
      };
      const unitFindings = evaluateRules(ctx, input.rules);
      findings.push(...unitFindings);
      for (const f of unitFindings) {
        const key = `${u.leaseId}|${f.ruleCode}`;
        findingMonths.set(key, (findingMonths.get(key) ?? new Set()).add(month));
      }

      const terms = u.termsFor(month);
      const turnover = contractTurnover({ net: a.net, refunds: a.refunds, discounts: a.discounts }, u.definition);
      monthRisks.push(
        scoreUnitMonth({
          unitId: u.unitId,
          month,
          declaredTurnover: turnover,
          findings: unitFindings,
          weights: ruleWeights,
          weakRepeated: (code) => {
            const set = findingMonths.get(`${u.leaseId}|${code}`);
            return !!set && (set.has(addMonths(month, -1)) || set.has(addMonths(month, -2)));
          },
          minRent: terms.minRent,
          tiers: terms.tiers,
        }),
      );
    }

    residualPool.push(...pendingResiduals);

    // Kesin bulgusu olan mağaza (bu ay ya da önceki aylarda) rastgele örnekleme alınmaz: zaten incelenmesi gerekir.
    const certainUnits = new Set([...risks, ...monthRisks].filter((r) => r.hasCertain).map((r) => r.unitId));
    const sample = pickRandomSample(
      month,
      monthRisks.filter((r) => !certainUnits.has(r.unitId)).map((r) => ({ unitId: r.unitId, categoryCode: unitsById.get(r.unitId)!.categoryCode, priority: r.priority })),
      input.auditCapacity,
      input.randomShare,
    );
    for (const r of monthRisks) r.inRandomSample = sample.has(r.unitId);
    risks.push(...monthRisks);
  }

  return {
    monthly,
    findings,
    risks,
    stats: {
      sureMs: Date.now() - started,
      aylar: input.months.length,
      magaza: input.units.length,
      bulgu: findings.length,
      bastirilanBulgu: findings.filter((f) => f.suppressed).length,
      aylikMAPE: absErrors.length ? round3(mean(absErrors)) : null,
      aylikMedyanAPE: absErrors.length ? round3(median(absErrors)) : null,
      aralikKapsamasi: coverage.length ? round3(coverage.filter(Boolean).length / coverage.length) : null,
      artikQ05: residualPool.length ? round3(quantile(residualPool, 0.05)) : null,
      artikQ95: residualPool.length ? round3(quantile(residualPool, 0.95)) : null,
      ilkAy: firstMonth,
    },
  };
}

function minDate(input: AnalysisInput): string {
  let min = input.lastDataDate;
  for (const months of input.sales.values()) for (const m of months.keys()) if (m < min) min = m;
  return min;
}

const monthOf = (d: string) => `${d.slice(0, 7)}-01`;

const round = (x: number) => Math.round(x * 100) / 100;
const round3 = (x: number) => Math.round(x * 1000) / 1000;
