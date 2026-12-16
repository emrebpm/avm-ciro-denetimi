/**
 * Tahmini ciro modelleri: emsal grup m² verimliliği, trafik zinciri ve çok değişkenli regresyon
 * (mağaza sabit etkili log-log panel modeli: src/domain/forecast/regression.ts).
 * Kiracı aylık beyan verdiği için modeller aylık çalışır. Aşağıdaki mevsimsel model ve günlük
 * özellikli regresyon yardımcıları önceki sürümden kalmıştır; topluluk tahmininde kullanılmaz.
 * Modeller birbirini denetler; geriye dönük hatalarına göre ters orantılı ağırlıklarla birleştirilir.
 * Tüm modeller "kayan başlangıçlı" çalışır: bir ayın tahmini yalnız o aydan önceki veriyle üretilir.
 */
import { addDays, dayOfWeek, parseISO } from "@/lib/dates";
import { clamp, dot, mean, median, ols, quantile } from "@/domain/stats";
import type { CalendarFlags } from "@/domain/analytics/types";

export const MODEL_VERSION = "mvp-3.0 (emsal + trafik + sabit etkili log-log regresyon)";

/* ---------------- Mevsimsel model ---------------- */

/**
 * Mevsimsel model: geçen yılın aynı ayı × son 3 ayın yıllık değişimi × açık gün oranı düzeltmesi.
 * Hem mevsimselliği hem enflasyonu mağazanın kendi aylık beyan geçmişinden alır; 15 ay geçmiş ister.
 */
export function seasonalForecast(args: {
  lastYear: number | undefined; // geçen yılın aynı ayı
  recent: (number | undefined)[]; // son 3 ay
  recentLastYear: (number | undefined)[]; // bir yıl önceki aynı 3 ay
  openShare: number;
  openShareLastYear: number;
}): number | null {
  const ok = (v: number | undefined): v is number => v != null && v > 0;
  if (!ok(args.lastYear) || args.recent.length < 3 || !args.recent.every(ok) || !args.recentLastYear.every(ok)) return null;
  const sum = (xs: (number | undefined)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
  const growth = clamp(sum(args.recent) / sum(args.recentLastYear), 0.5, 2.5);
  const open = args.openShareLastYear > 0 ? args.openShare / args.openShareLastYear : 1;
  return args.lastYear * growth * open;
}

/* ---------------- Emsal grup ---------------- */

export type PeerObservation = { unitId: number; mallId: number; categoryCode: string; netM2: number; sales: number };

/**
 * Emsal grup tahmini: mağaza m² × emsallerin (aynı kategori, kendisi hariç) medyan ciro/m² değeri,
 * AVM etkisiyle düzeltilmiş. AVM etkisi, AVM'deki tüm mağazaların kategori medyanına göre log farklarının medyanıdır.
 */
export function peerForecasts(obs: PeerObservation[], minPeers = 3): Map<number, number> {
  const out = new Map<number, number>();
  const valid = obs.filter((o) => o.sales > 0 && o.netM2 > 0);
  const byCat = new Map<string, PeerObservation[]>();
  for (const o of valid) byCat.set(o.categoryCode, [...(byCat.get(o.categoryCode) ?? []), o]);

  const catMedian = new Map<string, number>();
  for (const [c, list] of byCat) catMedian.set(c, median(list.map((o) => o.sales / o.netM2)));

  const mallLogDiffs = new Map<number, number[]>();
  for (const o of valid) {
    const cm = catMedian.get(o.categoryCode)!;
    mallLogDiffs.set(o.mallId, [...(mallLogDiffs.get(o.mallId) ?? []), Math.log(o.sales / o.netM2 / cm)]);
  }
  const mallEffect = new Map<number, number>();
  for (const [m, diffs] of mallLogDiffs) mallEffect.set(m, median(diffs));

  for (const o of obs) {
    const peers = (byCat.get(o.categoryCode) ?? []).filter((p) => p.unitId !== o.unitId);
    if (peers.length < minPeers) continue;
    const adjusted = peers.map((p) => (p.sales / p.netM2) * Math.exp(-(mallEffect.get(p.mallId) ?? 0)));
    out.set(o.unitId, o.netM2 * median(adjusted) * Math.exp(mallEffect.get(o.mallId) ?? 0));
  }
  return out;
}

/* ---------------- Trafik zinciri ---------------- */

/**
 * Trafik zinciri: AVM ziyaretçisi × yakalama-dönüşüm oranı (fiş / ziyaretçi) × ortalama sepet.
 * Oran, geçen yılın aynı ayı varsa o ayın oranıdır (mevsimsellik); yoksa son 12 ayın medyanıdır. Sepet son 3 ayın medyanı, kategori TÜFE'si ile hedef aya taşınır.
 */
export function trafficForecast(args: {
  monthFootfall: number;
  history: { month: string; footfall: number; receipts: number; net: number }[]; // hedef aydan önceki aylar
  cpiTarget?: number;
  cpiHistory?: Map<string, number>;
  /** Hedef ay: geçen yılın aynı ayı varsa dönüşüm oranı oradan alınır (mevsimsellik). */
  sameMonthLastYear?: string;
}): number | null {
  const h = args.history.filter((x) => x.footfall > 0 && x.receipts > 0 && x.net > 0);
  if (h.length < 3) return null;
  const last12 = h.slice(-12);
  const seasonal = args.sameMonthLastYear ? h.find((x) => x.month === args.sameMonthLastYear) : undefined;
  const ratio = seasonal ? seasonal.receipts / seasonal.footfall : median(last12.map((x) => x.receipts / x.footfall));
  const last3 = h.slice(-3);
  let basket = median(last3.map((x) => x.net / x.receipts));
  if (args.cpiTarget && args.cpiHistory) {
    const base = mean(last3.map((x) => args.cpiHistory!.get(x.month) ?? NaN).filter((v) => !Number.isNaN(v)));
    if (base > 0) basket *= args.cpiTarget / base;
  }
  return args.monthFootfall * ratio * basket;
}

/* ---------------- Log-log regresyon ---------------- */

export type RegressionDay = {
  date: string;
  footfall: number;
  flags: CalendarFlags;
  rainMm: number;
};

const ORIGIN = parseISO("2025-01-01").getTime();

/** Özellik vektörü: sabit, log(ziyaretçi), gün dummy'leri, takvim, yağış, trend ve yıllık Fourier terimleri. */
export function features(d: RegressionDay): number[] {
  const dow = dayOfWeek(d.date);
  const t = (parseISO(d.date).getTime() - ORIGIN) / 86_400_000;
  const yearFrac = (2 * Math.PI * t) / 365.25;
  const dows = [1, 2, 3, 4, 5, 6].map((k) => (dow === k ? 1 : 0));
  return [
    1,
    Math.log(Math.max(1, d.footfall)),
    ...dows,
    d.flags.holiday ? 1 : 0,
    d.flags.arefe ? 1 : 0,
    d.flags.school ? 1 : 0,
    d.flags.campaign ? 1 : 0,
    d.flags.payday ? 1 : 0,
    d.rainMm > 2 ? 1 : 0,
    t / 365,
    Math.sin(yearFrac),
    Math.cos(yearFrac),
    Math.sin(2 * yearFrac),
    Math.cos(2 * yearFrac),
  ];
}

export const FEATURE_NAMES = [
  "sabit",
  "log_ziyaretci",
  "sali",
  "carsamba",
  "persembe",
  "cuma",
  "cumartesi",
  "pazar",
  "resmi_tatil",
  "arefe",
  "okul_tatili",
  "kampanya",
  "maas_gunu",
  "yagis",
  "trend",
  "sin1",
  "cos1",
  "sin2",
  "cos2",
];

export type RegressionModel = {
  seasonal: boolean;
  beta: number[];
  smearing: number;
  residualQ05: number;
  residualQ95: number;
  n: number;
};

/** Yıllık Fourier terimleri (son 4 sütun) en az ~13 aylık geçmiş olmadan tahmin edilemez; kısa geçmişte sıfırlanır. */
export function withoutSeasonality(x: number[]): number[] {
  const y = [...x];
  for (let i = y.length - 4; i < y.length; i++) y[i] = 0;
  return y;
}

export function fitRegression(train: { x: number[]; y: number }[], minDays = 120): RegressionModel | null {
  const rows = train.filter((r) => r.y > 0);
  if (rows.length < minDays) return null;
  const X = rows.map((r) => r.x);
  const y = rows.map((r) => Math.log(r.y));
  const beta = ols(X, y, 1e-3);
  const resid = rows.map((r, i) => y[i] - dot(beta, r.x));
  return {
    seasonal: true,
    beta,
    smearing: mean(resid.map(Math.exp)),
    residualQ05: quantile(resid, 0.05),
    residualQ95: quantile(resid, 0.95),
    n: rows.length,
  };
}

export function predictRegression(model: RegressionModel, x: number[]): number {
  return Math.exp(dot(model.beta, model.seasonal ? x : withoutSeasonality(x))) * model.smearing;
}

/* ---------------- Birleşik tahmin ---------------- */

export type ModelKey = "peer" | "traffic" | "regression";

/**
 * Ağırlıklar her modelin geriye dönük ortalama mutlak (log) hatasıyla ters orantılıdır.
 * Geçmişi olmayan model eşit ağırlık alır; mevcut olmayan model sıfır ağırlık alır.
 */
export function ensembleWeights(
  available: Record<ModelKey, boolean>,
  pastErrors: Record<ModelKey, number[]>,
): Record<ModelKey, number> {
  const keys: ModelKey[] = ["peer", "traffic", "regression"];
  const raw: Record<ModelKey, number> = { peer: 0, traffic: 0, regression: 0 };
  const maes = keys.map((k) => (pastErrors[k].length >= 2 ? mean(pastErrors[k].slice(-12).map(Math.abs)) : NaN));
  const fallback = maes.filter((m) => !Number.isNaN(m));
  const defaultMae = fallback.length ? median(fallback) : 0.1;
  keys.forEach((k, i) => {
    if (!available[k]) return;
    const m = Number.isNaN(maes[i]) ? defaultMae : maes[i];
    raw[k] = 1 / (m + 0.02);
  });
  const total = raw.peer + raw.traffic + raw.regression;
  if (total === 0) return raw;
  return { peer: raw.peer / total, traffic: raw.traffic / total, regression: raw.regression / total };
}

/** Ampirik aralık: log(gerçek / tahmin) artıklarının %5 ve %95 yüzdelikleri. */
export function intervalFromResiduals(expected: number, residuals: number[]): { lower: number; upper: number } {
  if (residuals.length < 20) return { lower: expected * 0.8, upper: expected * 1.2 };
  const q05 = clamp(quantile(residuals, 0.05), -1, 0);
  const q95 = clamp(quantile(residuals, 0.95), 0, 1);
  return { lower: expected * Math.exp(q05), upper: expected * Math.exp(q95) };
}

/** Sayaç arızalı günler için ziyaretçi tahmini: aynı haftagününün önceki 4 haftasının medyanı. */
export function imputeFootfall(date: string, get: (d: string) => { footfall: number; counterStatus: string } | undefined): number {
  const own = get(date);
  if (own && own.counterStatus === "normal" && own.footfall > 0) return own.footfall;
  const prev = [7, 14, 21, 28]
    .map((k) => get(addDays(date, -k)))
    .filter((r): r is { footfall: number; counterStatus: string } => !!r && r.counterStatus === "normal" && r.footfall > 0)
    .map((r) => r.footfall);
  return prev.length ? median(prev) : own?.footfall ?? 0;
}
