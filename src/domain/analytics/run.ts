/**
 * Analiz çalıştırması (gece işi): tahmin → kural → risk skoru.
 * Girdi bellekte hazırlanmış veri kümesidir; çıktı veritabanına sürümlü olarak yazılır (src/server/services/analysis.ts).
 */
import { addMonths, daysInMonth, diffDays, eachDay, eachMonth, monthEnd, monthStart } from "@/lib/dates";
import { mean, median, quantile } from "@/domain/stats";
import { contractTurnover } from "@/domain/rent";
import {
  ensembleWeights,
  features,
  fitRegression,
  imputeFootfall,
  intervalFromResiduals,
  peerForecasts,
  predictRegression,
  trafficForecast,
  withoutSeasonality,
  type ModelKey,
  type RegressionModel,
} from "@/domain/forecast/models";
import { evaluateRules, type UnitMonthContext } from "@/domain/rules/engine";
import { pickRandomSample, scoreUnitMonth } from "@/domain/risk";
import type {
  AnalysisInput,
  AnalysisOutput,
  DailyForecastOut,
  DayRow,
  FindingOut,
  MonthlyForecastOut,
  RiskOut,
  UnitInfo,
  ZRow,
} from "./types";

type MonthAgg = {
  net: number;
  gross: number;
  refunds: number;
  discounts: number;
  vat: number;
  cash: number;
  card: number;
  other: number;
  receipts: number;
  days: number;
};

const emptyAgg = (): MonthAgg => ({ net: 0, gross: 0, refunds: 0, discounts: 0, vat: 0, cash: 0, card: 0, other: 0, receipts: 0, days: 0 });

const NO_FLAGS = { holiday: false, arefe: false, school: false, campaign: false, payday: false };

export function runAnalysis(input: AnalysisInput): AnalysisOutput {
  const started = Date.now();
  const unitsById = new Map(input.units.map((u) => [u.unitId, u]));
  const firstMonth = input.months[0];
  const dataStart = minDate(input);

  /* ---- Aylık toplamlar ---- */
  const agg = new Map<number, Map<string, MonthAgg>>();
  for (const [unitId, days] of input.sales) {
    const m = new Map<string, MonthAgg>();
    for (const r of days.values()) {
      if (r.date > input.lastDataDate) continue;
      const key = monthStart(r.date);
      const a = m.get(key) ?? emptyAgg();
      a.net += r.net;
      a.gross += r.gross;
      a.refunds += r.refunds;
      a.discounts += r.discounts;
      a.vat += r.vat;
      a.cash += r.cash;
      a.card += r.card;
      a.other += r.other;
      a.receipts += r.receipts;
      a.days += 1;
      m.set(key, a);
    }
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

  const featureCache = new Map<string, number[]>();
  const featureOf = (mallId: number, date: string) => {
    const key = `${mallId}|${date}`;
    let f = featureCache.get(key);
    if (!f) {
      f = features({
        date,
        footfall: footfall.get(mallId)?.get(date) ?? 1,
        flags: input.calendar.get(mallId)?.get(date) ?? NO_FLAGS,
        rainMm: input.rain.get(mallId)?.get(date) ?? 0,
      });
      featureCache.set(key, f);
    }
    return f;
  };

  const isClosed = (unitId: number, date: string) =>
    (input.closures.get(unitId) ?? []).some((c) => c.start <= date && date <= c.end);

  /* ---- Regresyon modelleri (birim × hedef ay), önbellekli ---- */
  const regCache = new Map<string, RegressionModel | null>();
  const regressionFor = (u: UnitInfo, month: string) => {
    const key = `${u.unitId}|${month}`;
    if (regCache.has(key)) return regCache.get(key)!;
    const rows: { x: number[]; y: number; date: string }[] = [];
    for (const r of input.sales.get(u.unitId)?.values() ?? []) {
      if (r.date >= month || r.net <= 0 || isClosed(u.unitId, r.date)) continue;
      rows.push({ x: featureOf(u.mallId, r.date), y: r.net, date: r.date });
    }
    const first = rows.reduce((m, r) => (r.date < m ? r.date : m), month);
    const seasonal = diffDays(month, first) >= 395;
    const model = fitRegression(seasonal ? rows : rows.map((r) => ({ ...r, x: withoutSeasonality(r.x) })));
    if (model) model.seasonal = seasonal;
    regCache.set(key, model);
    return model;
  };

  const historyDays = (unitId: number, before: string) => {
    let n = 0;
    for (const r of input.sales.get(unitId)?.values() ?? []) if (r.date < before && r.net > 0) n++;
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
    const active = input.units.filter((u) => u.leaseStart <= mEnd && u.leaseEnd >= month && (agg.get(u.unitId)?.get(month)?.days ?? 0) > 0);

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
      const a = agg.get(u.unitId)!.get(month)!;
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
      const a = agg.get(u.unitId)!.get(month)!;
      const coldStart = historyDays(u.unitId, month) < 90;
      const openDays = days.filter((d) => !isClosed(u.unitId, d));
      const openShare = days.length ? openDays.length / days.length : 1;

      // Trafik zinciri
      const hist = eachMonth(addMonths(month, -13), addMonths(month, -1))
        .map((m) => ({ m, a: agg.get(u.unitId)?.get(m) }))
        .filter((x) => x.a && x.a.days >= daysInMonth(x.m) - 3)
        .map((x) => ({ month: x.m, footfall: footfallMonthly.get(u.mallId)?.get(x.m) ?? 0, receipts: x.a!.receipts, net: x.a!.net }));
      const cpiCode = input.categoryCpiCode.get(u.categoryCode) ?? "tufe_genel";
      const cpiSeries = input.cpi.get(cpiCode) ?? input.cpi.get("tufe_genel");
      const traffic = trafficForecast({
        monthFootfall: days.reduce((s, d) => s + (footfall.get(u.mallId)?.get(d) ?? 0), 0) * openShare,
        history: hist,
        cpiTarget: cpiSeries?.get(month),
        cpiHistory: cpiSeries,
      });

      // Log-log regresyon
      const reg = regressionFor(u, month);
      const regression = reg ? openDays.reduce((s, d) => s + predictRegression(reg, featureOf(u.mallId, d)), 0) : null;
      const peerValue = peer.has(u.unitId) ? peer.get(u.unitId)! * openShare * (days.length / daysInMonth(month)) : null;

      const errs = pastErrors.get(u.unitId) ?? { peer: [], traffic: [], regression: [] };
      pastErrors.set(u.unitId, errs);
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
      const zAll = input.z.get(u.unitId) ?? [];
      const zMonth = zAll.filter((z) => z.date >= month && z.date <= mEnd);
      const zPrev = new Map<number, ZRow>();
      for (const z of zAll) if (z.date < month) zPrev.set(z.deviceId, z);
      const pooled = pooledFor(u);
      const sameMonth = monthStats.filter((p) => p.categoryCode === u.categoryCode && p.unitId !== u.unitId);
      const activityMap = input.activity.get(u.unitId) ?? new Map();
      const recentKwh = [...activityMap.values()].filter((x) => x.date < month && x.date >= addMonths(month, -3)).map((x) => x.kwh);
      const lc = input.lateAndCorrections.get(u.unitId)?.get(month) ?? { late: 0, corrections: 0 };
      const salesMap = input.sales.get(u.unitId) ?? new Map<string, DayRow>();
      const windowFrom = addMonths(month, -5);
      const digitWindow: number[] = [];
      for (const r of salesMap.values()) if (r.date >= windowFrom && r.date <= mEnd && r.net > 0) digitWindow.push(r.net);

      const ctx: UnitMonthContext = {
        unitId: u.unitId,
        month,
        days,
        coldStart,
        sales: salesMap,
        z: zMonth,
        zPrevByDevice: zPrev,
        pos: (input.pos.get(u.unitId) ?? []).filter((p) => p.date >= month && p.date <= mEnd),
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
        netM2: u.netM2,
        lateCount: lc.late,
        correctionCount: lc.corrections,
        digitWindow,
      };
      const unitFindings = evaluateRules(ctx, input.rules);
      findings.push(...unitFindings);
      for (const f of unitFindings) {
        const key = `${u.unitId}|${f.ruleCode}`;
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
            const set = findingMonths.get(`${u.unitId}|${code}`);
            return !!set && (set.has(addMonths(month, -1)) || set.has(addMonths(month, -2)));
          },
          minRent: terms.minRent,
          tiers: terms.tiers,
        }),
      );
    }

    residualPool.push(...pendingResiduals);

    const sample = pickRandomSample(
      month,
      monthRisks.map((r) => ({ unitId: r.unitId, categoryCode: unitsById.get(r.unitId)!.categoryCode, priority: r.priority })),
      input.auditCapacity,
      input.randomShare,
    );
    for (const r of monthRisks) r.inRandomSample = sample.has(r.unitId);
    risks.push(...monthRisks);
  }

  /* ---- Günlük tahmin bandı (mağaza detay grafiği) ---- */
  const daily: DailyForecastOut[] = [];
  const monthlyIndex = new Map(monthly.map((m) => [`${m.unitId}|${m.month}`, m]));
  for (const u of input.units) {
    for (const month of eachMonth(input.dailyForecastFrom, input.lastDataDate)) {
      const mEnd = monthEnd(month) < input.lastDataDate ? monthEnd(month) : input.lastDataDate;
      if (u.leaseStart > mEnd || u.leaseEnd < month) continue;
      const days = eachDay(month < input.dailyForecastFrom ? input.dailyForecastFrom : month, mEnd).filter((d) => d >= u.leaseStart);
      const reg = historyDays(u.unitId, month) >= 90 ? regressionFor(u, month) : null;
      const mf = monthlyIndex.get(`${u.unitId}|${month}`);
      if (reg) {
        const allDays = eachDay(month, mEnd).filter((d) => !isClosed(u.unitId, d));
        const regSum = allDays.reduce((s, d) => s + predictRegression(reg, featureOf(u.mallId, d)), 0);
        const scale = mf && regSum > 0 ? mf.expected / regSum : 1;
        for (const d of days) {
          if (isClosed(u.unitId, d)) continue;
          const e = predictRegression(reg, featureOf(u.mallId, d)) * scale;
          daily.push({ unitId: u.unitId, date: d, expected: round(e), lower: round(e * Math.exp(reg.residualQ05)), upper: round(e * Math.exp(reg.residualQ95)) });
        }
      } else if (mf) {
        const per = mf.expected / eachDay(month, mEnd).length;
        for (const d of days) daily.push({ unitId: u.unitId, date: d, expected: round(per), lower: round(per * 0.7), upper: round(per * 1.3) });
      }
    }
  }

  return {
    monthly,
    daily,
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
  for (const days of input.sales.values()) for (const d of days.keys()) if (d < min) min = d;
  return min;
}

const round = (x: number) => Math.round(x * 100) / 100;
const round3 = (x: number) => Math.round(x * 1000) / 1000;
