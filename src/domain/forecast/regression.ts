/**
 * Çok değişkenli regresyon: mağaza sabit etkili, log-log panel modeli (aylık).
 *
 *   log(ciro_it) = α_i + β₁·log(ziyaretçi_t) + β₂·log(AYD_t) + β₃·log(TÜFE_ct) + γ·takvim_t + δ·hava_t + ε_it
 *
 * α_i mağazanın kendi düzeyidir (konum, m², marka); β katsayıları tüm mağazalarda ortaktır ve
 * mağaza içi (zaman boyutundaki) değişimden tahmin edilir ("within" tahmincisi). Kiracı aylık beyan
 * verdiği için model aylıktır. Tahmin kayan başlangıçlıdır: bir ayın tahmini yalnız o aydan önceki
 * beyanlarla kurulan modelden gelir, böylece incelenen beyan kendi tahminini etkilemez.
 *
 * Tahmin aralığı (güven aralığı) t dağılımından gelir:
 *   Var = s_i²·(1 + 1/n_i) + σ²·(x − x̄_i)ᵀ(XᵀX)⁻¹(x − x̄_i)
 * s_i mağazanın kendi artık sapmasıdır, az gözlemde havuz sapmasına doğru büzülür.
 */
import { addMonths, dayOfWeek, eachDay, eachMonth, monthEnd } from "@/lib/dates";
import { mean, median } from "@/domain/stats";
import { leaseForMonth } from "@/domain/leases";
import { leverage, olsFit, tQuantile } from "@/domain/inference";
import { imputeFootfall } from "@/domain/forecast/models";
import type { AnalysisInput } from "@/domain/analytics/types";

export const REGRESSION_FEATURES = [
  { key: "log_ziyaretci", label: "Ziyaretçi sayısı (log)", note: "AVM'nin aylık ziyaretçisi, mağazanın açık olduğu günlerle" },
  { key: "log_ayd", label: "AYD m² ciro endeksi (log)", note: "Bölgenin AVM ciro eğilimi; mevsimsellik ve sektör eğilimini taşır" },
  { key: "log_tufe", label: "Kategori TÜFE (log)", note: "Kategorinin fiyat düzeyi" },
  { key: "hafta_sonu", label: "Hafta sonu gün payı", note: "Cumartesi ve pazar günlerinin aydaki payı" },
  { key: "tatil", label: "Resmî tatil ve bayram gün payı", note: "" },
  { key: "kampanya", label: "Kampanya ve etkinlik gün payı", note: "" },
  { key: "okul_tatili", label: "Okul tatili gün payı", note: "" },
  { key: "yagisli_gun", label: "Yağışlı gün payı", note: "Yağışı 2 mm'yi aşan günlerin payı" },
  { key: "sicaklik", label: "Ortalama en yüksek sıcaklık (10 °C)", note: "" },
] as const;

export type FeatureKey = (typeof REGRESSION_FEATURES)[number]["key"];

export type PanelRow = { unitId: number; month: string; group: string; y: number | null; x: number[]; train: boolean };

type FitRow = { unitId: number; month: string; group: string; y: number; x: number[] };

export type RegressionExtras = {
  /** AVM → ay → AYD m² ciro endeksi (bölge serisi). */
  ayd: Map<number, Map<string, number>>;
  /** AVM → gün → en yüksek sıcaklık (°C). */
  temp: Map<number, Map<string, number>>;
};

export type PanelModel = {
  keys: FeatureKey[];
  /** Kategori × takvim ayı mevsim etkileri (cezalı); anahtar "kategori|AA". */
  season: Map<string, number>;
  seasonIndex: Map<string, number>;
  beta: number[];
  se: number[];
  t: number[];
  p: number[];
  sigma: number;
  df: number;
  n: number;
  units: number;
  r2Within: number;
  adjR2Within: number;
  /** Ham ölçekte (XᵀX)⁻¹. */
  xtxInv: number[][];
  unit: Map<number, { n: number; yBar: number; xBar: number[]; sigma: number }>;
};

export type RegressionForecast = { expected: number; lower: number; upper: number; logMean: number; logSe: number; df: number };

/* ------------------------------------------------------------------ */
/* Özellikler                                                          */
/* ------------------------------------------------------------------ */

/**
 * AYD serisi gecikmeli yayımlanır. Eksik ay, geçen yılın aynı ayı × son yıllık değişim ile doldurulur
 * (mevsimsellik korunur); o da yoksa son değer taşınır.
 */
export function fillSeries(series: Map<string, number> | undefined, months: string[]): Map<string, number> {
  const out = new Map(series ?? []);
  if (!out.size) return out;
  const known = [...out.keys()].sort();
  const last = known[known.length - 1];
  const lastYearOfLast = out.get(addMonths(last, -12));
  const yoy = lastYearOfLast ? out.get(last)! / lastYearOfLast : 1;
  for (const m of months) {
    if (out.has(m)) continue;
    const ly = out.get(addMonths(m, -12));
    out.set(m, ly ? ly * yoy : out.get(last)!);
  }
  return out;
}

/** Bir mağaza-ay için özellik vektörü. */
export function monthFeatures(args: {
  days: string[]; // ayın (verinin son gününe kadarki) günleri
  open: (d: string) => boolean; // mağaza o gün açık mı
  footfall: (d: string) => number;
  flags: (d: string) => { holiday: boolean; school: boolean; campaign: boolean } | undefined;
  rainMm: (d: string) => number | undefined;
  tempMax: (d: string) => number | undefined;
  ayd: number;
  cpi: number;
}): number[] | null {
  const open = args.days.filter(args.open);
  if (!open.length || !(args.ayd > 0) || !(args.cpi > 0)) return null;
  const ff = open.reduce((s, d) => s + args.footfall(d), 0);
  if (!(ff > 0)) return null;
  const share = (pred: (d: string) => boolean) => args.days.filter(pred).length / args.days.length;
  const temps = args.days.map(args.tempMax).filter((v): v is number => v != null);
  return [
    Math.log(ff),
    Math.log(args.ayd),
    Math.log(args.cpi),
    share((d) => dayOfWeek(d) >= 5),
    share((d) => !!args.flags(d)?.holiday),
    share((d) => !!args.flags(d)?.campaign),
    share((d) => !!args.flags(d)?.school),
    share((d) => (args.rainMm(d) ?? 0) > 2),
    temps.length ? mean(temps) / 10 : 2,
  ];
}

/** Analiz girdisinden panel satırlarını kurar (beyanı olmayan aylar da tahmin için satır alır). */
export function buildPanel(input: AnalysisInput, extras: RegressionExtras): PanelRow[] {
  const rows: PanelRow[] = [];
  const firstMonth = [...input.sales.values()].flatMap((m) => [...m.keys()]).sort()[0] ?? input.months[0];
  const allMonths = eachMonth(firstMonth, input.months[input.months.length - 1]);
  const aydFilled = new Map<number, Map<string, number>>();
  for (const [mallId, s] of extras.ayd) aydFilled.set(mallId, fillSeries(s, allMonths));
  const cpiFilled = new Map<string, Map<string, number>>();
  for (const [code, s] of input.cpi) cpiFilled.set(code, fillSeries(s, allMonths));

  const ffCache = new Map<number, Map<string, number>>();
  const footfall = (mallId: number, d: string) => {
    let m = ffCache.get(mallId);
    if (!m) ffCache.set(mallId, (m = new Map()));
    let v = m.get(d);
    if (v == null) {
      const days = input.mallDays.get(mallId);
      v = days ? imputeFootfall(d, (x) => days.get(x)) : 0;
      m.set(d, v);
    }
    return v;
  };

  for (const unit of input.units) {
    const closures = input.closures.get(unit.unitId) ?? [];
    const closed = (d: string) => closures.some((c) => c.start <= d && d <= c.end);
    const own = input.sales.get(unit.unitId);
    for (const month of allMonths) {
      const mEnd = monthEnd(month) < input.lastDataDate ? monthEnd(month) : input.lastDataDate;
      const decl = own?.get(month);
      const u = leaseForMonth(input.leasesByUnit?.get(unit.unitId) ?? [unit], month, decl?.leaseId, mEnd);
      if (!u) continue;
      const cpiCode = input.categoryCpiCode.get(u.categoryCode) ?? "tufe_genel";
      const cpi = cpiFilled.get(cpiCode) ?? cpiFilled.get("tufe_genel");
      const days = eachDay(month, mEnd).filter((d) => d >= u.leaseStart && d <= u.leaseEnd);
      if (!days.length) continue;
      const x = monthFeatures({
        days,
        open: (d) => !closed(d) && input.mallDays.get(u.mallId)?.get(d)?.isOpen !== false,
        footfall: (d) => footfall(u.mallId, d),
        flags: (d) => input.calendar.get(u.mallId)?.get(d),
        rainMm: (d) => input.rain.get(u.mallId)?.get(d),
        tempMax: (d) => extras.temp.get(u.mallId)?.get(d),
        ayd: aydFilled.get(u.mallId)?.get(month) ?? NaN,
        cpi: cpi?.get(month) ?? NaN,
      });
      if (!x) continue;
      const openShare = days.filter((d) => !closed(d)).length / days.length;
      // Yarım ay ve daha az açık kalınan ay ile ay ortasında açılış ayı eğitime girmez (düzeyi bozar)
      const fullMonth = u.leaseStart <= month;
      const train = !!decl && decl.net > 0 && openShare >= 0.5 && fullMonth;
      rows.push({ unitId: input.leasesByUnit ? u.leaseId : u.unitId, month, group: u.categoryCode, y: decl && decl.net > 0 ? decl.net : null, x, train });
    }
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Tahmin                                                              */
/* ------------------------------------------------------------------ */

/**
 * Sabit etkili (within) panel regresyonu. Satırlar y > 0 olmalıdır.
 * Ana özelliklere ek olarak kategori × takvim ayı mevsim etkileri cezalı (ridge) kukla değişkenlerle
 * tahmin edilir: AYD endeksinin taşıdığı genel mevsimselliğin dışındaki kategoriye özgü sapmalar
 * (giyimde şubat indirim dönemi, elektronikte kasım gibi). Ceza, az gözlemli hücreleri sıfıra çeker.
 */
export function fitPanel(rows: FitRow[], opts: { ridge?: number; seasonPrior?: number; shrink?: number } = {}): PanelModel | null {
  const k = rows[0]?.x.length ?? 0;
  const seasonKey = (r: { group: string; month: string }) => `${r.group}|${r.month.slice(5, 7)}`;
  const seasonIndex = new Map<string, number>();
  for (const r of rows) if (r.y > 0 && !seasonIndex.has(seasonKey(r))) seasonIndex.set(seasonKey(r), seasonIndex.size);
  const p = k + seasonIndex.size;
  const full = (r: { group: string; month: string; x: number[] }) => {
    const v = [...r.x, ...new Array(seasonIndex.size).fill(0)];
    const i = seasonIndex.get(seasonKey(r));
    if (i != null) v[k + i] = 1;
    return v;
  };
  const byUnit = new Map<number, FitRow[]>();
  for (const r of rows) if (r.y > 0) byUnit.set(r.unitId, [...(byUnit.get(r.unitId) ?? []), r]);
  const unitStats = new Map<number, { n: number; yBar: number; xBar: number[] }>();
  const X: number[][] = [];
  const Y: number[] = [];
  const owner: number[] = [];
  for (const [unitId, list] of byUnit) {
    if (list.length < 2) continue;
    const ly = list.map((r) => Math.log(r.y));
    const xs = list.map(full);
    const yBar = mean(ly);
    const xBar = Array.from({ length: p }, (_, j) => mean(xs.map((r) => r[j])));
    unitStats.set(unitId, { n: list.length, yBar, xBar });
    xs.forEach((x, i) => {
      X.push(x.map((v, j) => v - xBar[j]));
      Y.push(ly[i] - yBar);
      owner.push(unitId);
    });
  }
  const units = unitStats.size;
  if (X.length < k + units + 10) return null;

  // Ana özellikler ölçeklenir (eşit ridge cezası); varyanssız sütun düşer. Mevsim kuklaları ham ölçekte,
  // hücre başına ~seasonPrior gözlem kadar sıfıra çekilir.
  const n = X.length;
  const sd = Array.from({ length: p }, (_, j) => (j < k ? Math.sqrt(mean(X.map((r) => r[j] * r[j]))) : 1));
  const keep = sd.map((v, j) => j >= k || v > 1e-9);
  const Xs = X.map((r) => r.map((v, j) => (keep[j] ? v / sd[j] : 0)));
  const ridge = Array.from({ length: p }, (_, j) => (j < k ? (opts.ridge ?? 1e-3) : (opts.seasonPrior ?? 1) / n));
  const fit = olsFit(Xs, Y, { intercept: false, ridge, absorbed: units });
  const beta = fit.beta.map((b, j) => (keep[j] ? b / sd[j] : 0));
  const se = fit.se.map((v, j) => (keep[j] ? v / sd[j] : 0));
  const xtxInv = fit.xtxInv.map((row, i) => row.map((v, j) => (keep[i] && keep[j] ? v / (sd[i] * sd[j]) : 0)));

  // Mağaza artık sapmaları (havuz sapmasına doğru büzülmüş)
  const shrink = opts.shrink ?? 6;
  const resByUnit = new Map<number, number[]>();
  fit.residuals.forEach((e, i) => resByUnit.set(owner[i], [...(resByUnit.get(owner[i]) ?? []), e]));
  const unit = new Map<number, { n: number; yBar: number; xBar: number[]; sigma: number }>();
  for (const [unitId, st] of unitStats) {
    const res = resByUnit.get(unitId) ?? [];
    const ss = res.reduce((s, e) => s + e * e, 0);
    const dfi = Math.max(0, res.length - 1);
    const s2 = (ss + shrink * fit.sigma ** 2) / (dfi + shrink);
    unit.set(unitId, { ...st, sigma: Math.sqrt(s2) });
  }
  const season = new Map<string, number>();
  for (const [key, i] of seasonIndex) season.set(key, beta[k + i]);

  return {
    keys: REGRESSION_FEATURES.map((f) => f.key),
    season,
    seasonIndex,
    beta,
    se,
    t: fit.t.map((v, j) => (keep[j] ? v : 0)),
    p: fit.p.map((v, j) => (keep[j] ? v : 1)),
    sigma: fit.sigma,
    df: fit.df,
    n: fit.n,
    units,
    r2Within: fit.r2,
    adjR2Within: fit.adjR2,
    xtxInv,
    unit,
  };
}

/** Bir mağazanın beklenen cirosu ve tahmin aralığı. Mağazanın en az `minObs` aylık geçmişi olmalıdır. */
export function predictPanel(
  model: PanelModel,
  row: { unitId: number; group: string; month: string; x: number[] },
  opts: { level?: number; minObs?: number; calibration?: number } = {},
): RegressionForecast | null {
  const u = model.unit.get(row.unitId);
  if (!u || u.n < (opts.minObs ?? 6)) return null;
  const full = [...row.x, ...new Array(model.seasonIndex.size).fill(0)];
  const si = model.seasonIndex.get(`${row.group}|${row.month.slice(5, 7)}`);
  if (si != null) full[row.x.length + si] = 1;
  const dx = full.map((v, j) => v - u.xBar[j]);
  const logMean = u.yBar + dx.reduce((s, v, j) => s + v * model.beta[j], 0);
  const variance = (u.sigma ** 2 * (1 + 1 / u.n) + model.sigma ** 2 * leverage(model.xtxInv, dx)) * (opts.calibration ?? 1) ** 2;
  const logSe = Math.sqrt(variance);
  const level = opts.level ?? 0.95;
  const tq = tQuantile(0.5 + level / 2, model.df);
  return {
    expected: Math.exp(logMean + variance / 2),
    lower: Math.exp(logMean - tq * logSe),
    upper: Math.exp(logMean + tq * logSe),
    logMean,
    logSe,
    df: model.df,
  };
}

export type RollingResult = {
  forecasts: Map<number, Map<string, RegressionForecast>>;
  model: PanelModel | null;
  /** Kayan başlangıçlı doğrulama: |beyan/tahmin − 1| ortalaması ve %95 aralık kapsaması. */
  validation: { n: number; mape: number | null; medianApe: number | null; coverage95: number | null; calibration: number };
};

/**
 * Her hedef ay için o aydan önceki beyanlarla model kurar ve o ayı tahmin eder.
 * En az `minMonths` farklı ay ve `minObs` gözlem gerekir (yeterli geçmiş yoksa tahmin üretilmez).
 *
 * Aralık kalibrasyonu: modelin kendi artık sapması örneklem dışı hatayı olduğundan küçük gösterir.
 * Bu yüzden önceki ayların örneklem dışı standartlaştırılmış hatalarının karesel ortalamasının kökü
 * (c ≥ 1) aralık genişliğine çarpan olarak uygulanır. Yalnız geçmiş aylar kullanıldığından ileriye dönük dürüsttür.
 */
export function rollingPanelForecasts(rows: PanelRow[], months: string[], opts: { minMonths?: number; minObs?: number; window?: number } = {}): RollingResult {
  const forecasts = new Map<number, Map<string, RegressionForecast>>();
  const minMonths = opts.minMonths ?? 12;
  const minObs = opts.minObs ?? 60;
  const window = opts.window ?? 36;
  const apes: number[] = [];
  const cover: boolean[] = [];
  const zs: number[] = [];
  let calibration = 1.25;
  for (const month of months) {
    if (zs.length >= 50) calibration = Math.max(1, Math.sqrt(mean(zs.slice(-1500).map((z) => z * z))));
    const from = addMonths(month, -window);
    const train = rows.filter((r) => r.train && r.y != null && r.month < month && r.month >= from) as FitRow[];
    if (train.length < minObs || new Set(train.map((r) => r.month)).size < minMonths) continue;
    const model = fitPanel(train);
    if (!model) continue;
    const pending: number[] = [];
    for (const r of rows) {
      if (r.month !== month) continue;
      const f = predictPanel(model, r, { calibration });
      if (!f) continue;
      const m = forecasts.get(r.unitId) ?? new Map<string, RegressionForecast>();
      m.set(month, f);
      forecasts.set(r.unitId, m);
      if (r.train && r.y != null) {
        apes.push(Math.abs(r.y / f.expected - 1));
        cover.push(r.y >= f.lower && r.y <= f.upper);
        pending.push((Math.log(r.y) - f.logMean) / (f.logSe / calibration));
      }
    }
    zs.push(...pending.splice(0));
  }
  const lastMonth = months[months.length - 1];
  const finalTrain = rows.filter((r) => r.train && r.y != null && r.month <= lastMonth && r.month >= addMonths(lastMonth, -window)) as FitRow[];
  return {
    forecasts,
    model: finalTrain.length >= minObs ? fitPanel(finalTrain) : null,
    validation: {
      n: apes.length,
      mape: apes.length ? mean(apes) : null,
      medianApe: apes.length ? median(apes) : null,
      coverage95: cover.length ? cover.filter(Boolean).length / cover.length : null,
      calibration,
    },
  };
}

/** Analiz çalıştırmasının özet istatistiklerine yazılan model tablosu. */
export function modelSummary(r: RollingResult) {
  const m = r.model;
  return {
    yontem: "Mağaza sabit etkili log-log panel regresyonu (within), kayan başlangıçlı",
    gozlem: m?.n ?? 0,
    magaza: m?.units ?? 0,
    serbestlikDerecesi: m?.df ?? 0,
    r2MagazaIci: m ? round(m.r2Within, 4) : null,
    duzeltilmisR2: m ? round(m.adjR2Within, 4) : null,
    artikSapma: m ? round(m.sigma, 4) : null,
    katsayilar: m
      ? REGRESSION_FEATURES.map((f, j) => ({ anahtar: f.key, etiket: f.label, aciklama: f.note, beta: round(m.beta[j], 4), se: round(m.se[j], 4), t: round(m.t[j], 2), p: round(m.p[j], 4) }))
      : [],
    mevsimEtkileri: m ? [...m.season].map(([anahtar, etki]) => ({ kategori: anahtar.split("|")[0], ay: Number(anahtar.split("|")[1]), etki: round(etki, 4) })) : [],
    dogrulama: {
      tahminSayisi: r.validation.n,
      mape: r.validation.mape == null ? null : round(r.validation.mape, 4),
      medyanApe: r.validation.medianApe == null ? null : round(r.validation.medianApe, 4),
      kapsama95: r.validation.coverage95 == null ? null : round(r.validation.coverage95, 4),
      kalibrasyon: round(r.validation.calibration, 3),
    },
  };
}

export type RegressionSummary = ReturnType<typeof modelSummary>;

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
