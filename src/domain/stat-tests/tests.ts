/**
 * İstatistiksel denetim testleri (saf fonksiyonlar). Her fonksiyon tek bir mağazanın verisini alır;
 * emsal kıyası gereken testler önce tüm mağazalar için ölçüyü hesaplar, sonra kategoriye göre kıyaslar.
 */
import { addMonths, eachMonth, monthStart } from "@/lib/dates";
import { binomialUpperTail, clamp, mean, median, modifiedZ } from "@/domain/stats";
import { chiSquareSf, correlationInterval, correlationPValue, pearson, spearman } from "@/domain/inference";
import { breakpoint } from "@/domain/rent";
import type { RentTier } from "@/db/schema";
import { worst, type TestResult, type TestStatus } from "./types";
import { possessive } from "@/lib/tr";

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r2 = (x: number) => Math.round(x * 100) / 100;
const pct = (x: number) => `%${(x * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
const num = (x: number, d = 2) => x.toLocaleString("tr-TR", { maximumFractionDigits: d, minimumFractionDigits: d });

type Base = { unitId: number; periodStart: string; periodEnd: string };

/* ------------------------------------------------------------------ */
/* 1. Ziyaretçi–ciro korelasyonu                                       */
/* ------------------------------------------------------------------ */

export type CorrelationMeasure = {
  unitId: number;
  categoryCode: string;
  source: "z_gunluk" | "beyan_aylik";
  n: number;
  r: number;
  spearman: number;
  elasticity: number;
  residualSd: number;
  points: { x: number; y: number }[]; // grafik için (en fazla 400 nokta)
};

/**
 * Günlük Z cirosu ile ziyaretçi arasındaki ilişki. Her iki seri log alınıp ay ortalamasından
 * arındırılır: böylece enflasyon, mevsim ve mağaza düzeyi ayrılır, geriye gün gün dalgalanma kalır.
 * Dürüst bir mağazada yoğun günlerde ciro da yükselir (r yüksek, esneklik kategoriye yakın).
 */
export function dailyCorrelation(args: {
  unitId: number;
  categoryCode: string;
  z: Map<string, number>; // gün → Z net toplamı (tüm cihazlar)
  footfall: (d: string) => number;
  closed: (d: string) => boolean;
  from: string;
  to: string;
}): CorrelationMeasure | null {
  const byMonth = new Map<string, { x: number; y: number }[]>();
  for (const [d, net] of args.z) {
    if (d < args.from || d > args.to || net <= 0 || args.closed(d)) continue;
    const f = args.footfall(d);
    if (!(f > 0)) continue;
    const k = monthStart(d);
    byMonth.set(k, [...(byMonth.get(k) ?? []), { x: Math.log(f), y: Math.log(net) }]);
  }
  const pts: { x: number; y: number }[] = [];
  for (const list of byMonth.values()) {
    if (list.length < 8) continue;
    const mx = mean(list.map((p) => p.x));
    const my = mean(list.map((p) => p.y));
    for (const p of list) pts.push({ x: p.x - mx, y: p.y - my });
  }
  if (pts.length < 60) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const sxx = xs.reduce((s, v) => s + v * v, 0);
  const elasticity = sxx > 0 ? xs.reduce((s, v, i) => s + v * ys[i], 0) / sxx : 0;
  const res = ys.map((y, i) => y - elasticity * xs[i]);
  const step = Math.max(1, Math.ceil(pts.length / 400));
  return {
    unitId: args.unitId,
    categoryCode: args.categoryCode,
    source: "z_gunluk",
    n: pts.length,
    r: pearson(xs, ys),
    spearman: spearman(xs, ys),
    elasticity,
    residualSd: Math.sqrt(mean(res.map((e) => e * e))),
    points: pts.filter((_, i) => i % step === 0).map((p) => ({ x: r3(p.x), y: r3(p.y) })),
  };
}

/**
 * Z raporu olmayan mağazada aylık beyan ile aylık ziyaretçi arasındaki ilişki (TÜFE'den arındırılmış).
 * Aylık gözlem az olduğu için yalnız "izle" düzeyinde sonuç üretir.
 */
export function monthlyCorrelation(args: {
  unitId: number;
  categoryCode: string;
  months: { month: string; declared: number; footfall: number; cpi: number }[];
}): CorrelationMeasure | null {
  const rows = args.months.filter((m) => m.declared > 0 && m.footfall > 0 && m.cpi > 0);
  if (rows.length < 10) return null;
  const xs = rows.map((m) => Math.log(m.footfall));
  const ys = rows.map((m) => Math.log(m.declared / m.cpi));
  const mx = mean(xs);
  const my = mean(ys);
  const cx = xs.map((v) => v - mx);
  const cy = ys.map((v) => v - my);
  const sxx = cx.reduce((s, v) => s + v * v, 0);
  const elasticity = sxx > 0 ? cx.reduce((s, v, i) => s + v * cy[i], 0) / sxx : 0;
  const res = cy.map((y, i) => y - elasticity * cx[i]);
  return {
    unitId: args.unitId,
    categoryCode: args.categoryCode,
    source: "beyan_aylik",
    n: rows.length,
    r: pearson(cx, cy),
    spearman: spearman(cx, cy),
    elasticity,
    residualSd: Math.sqrt(mean(res.map((e) => e * e))),
    points: cx.map((x, i) => ({ x: r3(x), y: r3(cy[i]) })),
  };
}

/** Korelasyon ölçülerini kategori emsalleriyle kıyaslayıp test sonucuna çevirir. */
export function correlationResults(measures: CorrelationMeasure[], base: Omit<Base, "unitId">): TestResult[] {
  return measures.map((m) => {
    const peers = measures.filter((p) => p.unitId !== m.unitId && p.source === m.source && p.categoryCode === m.categoryCode);
    const pool = peers.length >= 3 ? peers : measures.filter((p) => p.unitId !== m.unitId && p.source === m.source);
    const peerElasticity = median(pool.map((p) => p.elasticity));
    const peerR = median(pool.map((p) => p.r));
    const zE = pool.length >= 3 ? modifiedZ(m.elasticity, pool.map((p) => p.elasticity), { minMad: 0.05 }) : 0;
    const zR = pool.length >= 3 ? modifiedZ(m.r, pool.map((p) => p.r), { minMad: 0.05 }) : 0;
    const ci = correlationInterval(m.r, m.n);
    const p = correlationPValue(m.r, m.n);
    let status: TestStatus = "normal";
    const reasons: string[] = [];
    if (m.source === "z_gunluk") {
      if (m.r < 0.3 || zE < -3.5 || zR < -3.5) status = "supheli";
      else if (m.r < 0.5 || zE < -2.5 || zR < -2.5) status = "izle";
    } else if (m.r < 0.2 || zE < -3) status = "izle";
    if (m.r < 0.5) reasons.push(`korelasyon zayıf (r = ${num(m.r)})`);
    if (zE < -2.5) reasons.push(`esneklik ${num(m.elasticity)}, kategori medyanı ${num(peerElasticity)}`);
    if (zR < -2.5 && m.r >= 0.5) reasons.push(`korelasyon kategori medyanının (${num(peerR)}) çok altında`);
    const src = m.source === "z_gunluk" ? `${m.n} günlük Z raporu` : `${m.n} aylık beyan`;
    return {
      unitId: m.unitId,
      code: "korelasyon" as const,
      ...base,
      status,
      score: clamp(Math.max(0, 0.5 - m.r) + Math.max(0, -zE) / 10, 0, 1),
      metric: r3(m.r),
      metrics: {
        kaynak: m.source,
        n: m.n,
        r: r3(m.r),
        rAlt: Number.isFinite(ci.lower) ? r3(ci.lower) : null,
        rUst: Number.isFinite(ci.upper) ? r3(ci.upper) : null,
        p: Number.isFinite(p) ? Number(p.toPrecision(3)) : null,
        spearman: r3(m.spearman),
        esneklik: r3(m.elasticity),
        kategoriEsneklik: Number.isFinite(peerElasticity) ? r3(peerElasticity) : null,
        kategoriR: Number.isFinite(peerR) ? r3(peerR) : null,
        zEsneklik: r2(zE),
        zR: r2(zR),
        artikSapma: r3(m.residualSd),
        noktalar: m.points,
      },
      message:
        status === "normal"
          ? `${src}: ciro ziyaretçiyle birlikte hareket ediyor (r = ${num(m.r)}, esneklik ${num(m.elasticity)}; kategori ${num(peerElasticity)}).`
          : `${src}: ${reasons.join("; ") || "kategori emsallerinden ayrışıyor"}. Yoğun günlerde satışın kayda girmemesi bu örüntüyü üretir.`,
    };
  });
}

/* ------------------------------------------------------------------ */
/* 2. Sektör eğilimi (AYD) kıyası                                      */
/* ------------------------------------------------------------------ */

export type TrendMeasure = {
  unitId: number;
  categoryCode: string;
  months: string[];
  storeGrowth: number; // beyan yıllık değişimi
  aydGrowth: number | null;
  footfallGrowth: number | null;
  cpiGrowth: number | null;
  /** Mağaza büyümesinin sektör (AYD) büyümesine göre farkı: (1+g_m)/(1+g_AYD) − 1. */
  relative: number | null;
};

export function trendMeasure(args: {
  unitId: number;
  categoryCode: string;
  lastMonth: string; // son tam beyan ayı
  declared: (m: string) => number | undefined;
  ayd: (m: string) => number | undefined;
  footfall: (m: string) => number | undefined;
  cpi: (m: string) => number | undefined;
  window?: number;
}): TrendMeasure | null {
  const w = args.window ?? 6;
  const months = eachMonth(addMonths(args.lastMonth, -(w - 1)), args.lastMonth);
  const prev = months.map((m) => addMonths(m, -12));
  const sumOf = (f: (m: string) => number | undefined, ms: string[]) => {
    const vals = ms.map(f);
    return vals.every((v) => v != null && v > 0) ? vals.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
  };
  const cur = sumOf(args.declared, months);
  const old = sumOf(args.declared, prev);
  if (cur == null || old == null) return null;
  const g = (f: (m: string) => number | undefined) => {
    const a = sumOf(f, months);
    const b = sumOf(f, prev);
    return a != null && b != null ? a / b - 1 : null;
  };
  const storeGrowth = cur / old - 1;
  const aydGrowth = g(args.ayd);
  return {
    unitId: args.unitId,
    categoryCode: args.categoryCode,
    months,
    storeGrowth,
    aydGrowth,
    footfallGrowth: g(args.footfall),
    cpiGrowth: g(args.cpi),
    relative: aydGrowth != null ? (1 + storeGrowth) / (1 + aydGrowth) - 1 : null,
  };
}

export function trendResults(measures: TrendMeasure[]): TestResult[] {
  return measures.map((m) => {
    const peers = measures.filter((p) => p.unitId !== m.unitId && p.categoryCode === m.categoryCode && p.relative != null);
    const peerRel = peers.map((p) => p.relative!);
    const z = m.relative != null && peerRel.length >= 3 ? modifiedZ(m.relative, peerRel, { minMad: 0.03 }) : 0;
    const realGrowth = m.cpiGrowth != null ? (1 + m.storeGrowth) / (1 + m.cpiGrowth) - 1 : null;
    let status: TestStatus = "normal";
    if (m.relative == null) status = "yetersiz_veri";
    else if (m.relative < -0.15 && (z < -3 || peerRel.length < 3)) status = "supheli";
    else if (m.relative < -0.08 || z < -2.5) status = "izle";
    const footNote = m.footfallGrowth != null ? `, AVM ziyaretçisi ${pct(m.footfallGrowth)}` : "";
    return {
      unitId: m.unitId,
      code: "egilim" as const,
      periodStart: m.months[0],
      periodEnd: m.months[m.months.length - 1],
      status,
      score: m.relative == null ? 0 : clamp(-m.relative * 2, 0, 1),
      metric: m.relative == null ? null : r3(m.relative),
      metrics: {
        magazaBuyume: r3(m.storeGrowth),
        aydBuyume: m.aydGrowth == null ? null : r3(m.aydGrowth),
        ziyaretciBuyume: m.footfallGrowth == null ? null : r3(m.footfallGrowth),
        tufeBuyume: m.cpiGrowth == null ? null : r3(m.cpiGrowth),
        reelBuyume: realGrowth == null ? null : r3(realGrowth),
        sektoreGoreFark: m.relative == null ? null : r3(m.relative),
        kategoriMedyanFark: peerRel.length ? r3(median(peerRel)) : null,
        z: r2(z),
      },
      message:
        m.relative == null
          ? "AYD endeksi bu dönem için yok."
          : `Son ${m.months.length} ayda beyan ${pct(m.storeGrowth)} değişti; AYD m² ciro endeksi ${pct(m.aydGrowth!)}${footNote}. Sektöre göre fark ${pct(m.relative)}${peerRel.length ? `, kategori emsallerinin medyanı ${pct(median(peerRel))}` : ""}.`,
    };
  });
}

/* ------------------------------------------------------------------ */
/* 3. İade, iptal ve indirim                                           */
/* ------------------------------------------------------------------ */

export type RefundMeasure = {
  unitId: number;
  categoryCode: string;
  refundRate: number | null;
  discountRate: number | null;
  cancelRate: number | null; // iptal edilen fiş / fiş
  refundJump: number | null; // son 3 ay iade oranı / önceki 9 ay
  recentRefundRate: number | null; // son 3 ay iade oranı
};

export function refundMeasure(args: {
  unitId: number;
  categoryCode: string;
  months: { month: string; gross: number; refunds: number; discounts: number }[]; // son 12 ay, sıralı
  zCancels: number;
  zReceipts: number;
}): RefundMeasure {
  const gross = args.months.reduce((s, m) => s + m.gross, 0);
  const rate = (f: (m: (typeof args.months)[number]) => number, ms = args.months) => {
    const g = ms.reduce((s, m) => s + m.gross, 0);
    return g > 0 ? ms.reduce((s, m) => s + f(m), 0) / g : null;
  };
  const last3 = args.months.slice(-3);
  const prev = args.months.slice(0, -3);
  const a = rate((m) => m.refunds, last3);
  const b = rate((m) => m.refunds, prev);
  return {
    unitId: args.unitId,
    categoryCode: args.categoryCode,
    refundRate: gross > 0 ? rate((m) => m.refunds) : null,
    discountRate: gross > 0 ? rate((m) => m.discounts) : null,
    cancelRate: args.zReceipts > 0 ? args.zCancels / (args.zReceipts + args.zCancels) : null,
    refundJump: a != null && b != null && b > 0 && prev.length >= 6 ? a / b : null,
    recentRefundRate: a,
  };
}

export function refundResults(measures: RefundMeasure[], base: Omit<Base, "unitId">): TestResult[] {
  // Oranlar mağazadan mağazaya doğal olarak %25–30 oynar: MAD tabanı 0,25 (log). Fark ayrıca önemli olmalı:
  // iade ve iptalde en az 0,5, indirimde en az 2 puan. Kategoride 3 emsal yoksa tüm mağazalarla kıyaslanır.
  const MATERIAL = { refundRate: 0.005, discountRate: 0.02, cancelRate: 0.005 } as const;
  const zOf = (m: RefundMeasure, key: "refundRate" | "discountRate" | "cancelRate") => {
    const v = m[key];
    if (v == null) return { z: 0, peer: null as number | null, scope: "" };
    const others = measures.filter((p) => p.unitId !== m.unitId && p[key] != null);
    const sameCat = others.filter((p) => p.categoryCode === m.categoryCode);
    const pool = sameCat.length >= 3 ? sameCat : others;
    if (pool.length < 3) return { z: 0, peer: null, scope: "" };
    const logs = pool.map((p) => Math.log(p[key]! + 1e-4));
    const peer = Math.exp(median(logs)) - 1e-4;
    const z = modifiedZ(Math.log(v + 1e-4), logs, { minMad: 0.25 });
    return { z: v - peer >= MATERIAL[key] ? z : Math.min(z, 2.5), peer, scope: sameCat.length >= 3 ? "kategori" : "tüm mağazalar" };
  };
  return measures.map((m) => {
    const ref = zOf(m, "refundRate");
    const dis = zOf(m, "discountRate");
    const can = zOf(m, "cancelRate");
    const jump = m.refundJump ?? 1;
    const zs = [ref.z, dis.z, can.z];
    const top = Math.max(...zs);
    let status: TestStatus = "normal";
    // İade oranı %80'den fazla artıp %5'i aşmışsa tek başına şüphelidir.
    if (top > 3.5 || jump > 2.5 || (jump >= 1.8 && (m.recentRefundRate ?? 0) >= 0.05)) status = "supheli";
    else if (top > 2.5 || jump > 1.7) status = "izle";
    if (m.refundRate == null && m.cancelRate == null) status = "yetersiz_veri";
    const parts: string[] = [];
    if (m.refundRate != null) parts.push(`iade ${pct(m.refundRate)}${ref.peer != null ? ` (${ref.scope} ${pct(ref.peer)})` : ""}`);
    if (m.discountRate != null) parts.push(`indirim ${pct(m.discountRate)}${dis.peer != null ? ` (${dis.scope} ${pct(dis.peer)})` : ""}`);
    if (m.cancelRate != null) parts.push(`fiş iptali ${pct(m.cancelRate)}${can.peer != null ? ` (${can.scope} ${pct(can.peer)})` : ""}`);
    if (jump > 1.7) parts.push(`son 3 ayda iade oranı ${num(jump, 1)} katına çıktı${m.recentRefundRate != null ? ` (${pct(m.recentRefundRate)})` : ""}`);
    return {
      unitId: m.unitId,
      code: "iade_iptal" as const,
      ...base,
      status,
      score: clamp(Math.max(top / 7, (jump - 1) / 3), 0, 1),
      metric: m.refundRate == null ? null : r3(m.refundRate),
      metrics: {
        iadeOrani: m.refundRate == null ? null : r3(m.refundRate),
        indirimOrani: m.discountRate == null ? null : r3(m.discountRate),
        iptalOrani: m.cancelRate == null ? null : r3(m.cancelRate),
        kategoriIade: ref.peer == null ? null : r3(ref.peer),
        kategoriIndirim: dis.peer == null ? null : r3(dis.peer),
        kategoriIptal: can.peer == null ? null : r3(can.peer),
        zIade: r2(ref.z),
        zIndirim: r2(dis.z),
        zIptal: r2(can.z),
        iadeSicramasi: m.refundJump == null ? null : r2(m.refundJump),
      },
      message: `Son 12 ay: ${parts.join(", ")}.${status !== "normal" ? " Yüksek iade ve iptal, satışın kayıttan sonra geri alınarak gizlenmesinin tipik izidir." : ""}`,
    };
  });
}

/* ------------------------------------------------------------------ */
/* 4. Benford ve tutar örüntüsü                                        */
/* ------------------------------------------------------------------ */

export const BENFORD = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => Math.log10(1 + 1 / d));

export function firstDigit(x: number): number | null {
  const a = Math.abs(x);
  if (!(a >= 1)) return null;
  return Number(String(Math.floor(a)).charAt(0));
}

/**
 * İlk basamak testi. Uygunluk ortalama mutlak sapmayla (MAD) ölçülür (Nigrini):
 * ≤ 0,006 yakın uyum, ≤ 0,012 kabul edilebilir, ≤ 0,015 sınırda, üstü uyumsuz. Ki-kare p değeri de verilir.
 * Benford dağılımı birkaç basamağa yayılan işlem tutarlarında beklenir (fiş, fatura). Tutarların %90'ı
 * en az iki basamak (100 kat) aralığa yayılmıyorsa ya da 300'den az tutar varsa test uygulanmaz: tek mağazanın
 * günlük toplamları dar aralıkta toplandığı için Benford'a uymaz, bu bir usulsüzlük işareti değildir.
 */
export function benfordFirstDigit(values: number[]): { n: number; observed: number[]; mad: number; chi2: number; p: number; applicable: boolean; conformity: string } {
  const digits = values.map(firstDigit).filter((d): d is number => d != null);
  const n = digits.length;
  const counts = new Array(9).fill(0);
  for (const d of digits) counts[d - 1]++;
  const observed = counts.map((c) => (n ? c / n : 0));
  const mad = mean(observed.map((o, i) => Math.abs(o - BENFORD[i])));
  const chi2 = counts.reduce((s, c, i) => s + (c - n * BENFORD[i]) ** 2 / (n * BENFORD[i] || 1), 0);
  const pos = values.filter((v) => Math.abs(v) >= 1).map(Math.abs).sort((a, b) => a - b);
  const q = (p: number) => pos[Math.min(pos.length - 1, Math.floor(p * pos.length))];
  const span = pos.length ? q(0.95) / q(0.05) : 0;
  const applicable = n >= 300 && span >= 100;
  const conformity = !applicable ? "uygulanamaz" : mad <= 0.006 ? "yakın uyum" : mad <= 0.012 ? "kabul edilebilir" : mad <= 0.015 ? "sınırda" : "uyumsuz";
  return { n, observed: observed.map(r3), mad: Math.round(mad * 10000) / 10000, chi2: r2(chi2), p: chiSquareSf(chi2, 8), applicable, conformity };
}

/** Son iki basamak testi (TL kısmı): uydurulmuş tutarlarda 00, 50 gibi değerler fazlalaşır. Beklenen dağılım tekdüzedir. */
export function lastTwoDigits(values: number[]): { n: number; chi2: number; p: number; top: { digits: string; share: number }[] } {
  const ints = values.map((v) => Math.floor(Math.abs(v))).filter((v) => v >= 100);
  const n = ints.length;
  const counts = new Array(100).fill(0);
  for (const v of ints) counts[v % 100]++;
  const e = n / 100;
  const chi2 = e > 0 ? counts.reduce((s, c) => s + (c - e) ** 2 / e, 0) : 0;
  const top = counts
    .map((c, i) => ({ digits: String(i).padStart(2, "0"), share: n ? r3(c / n) : 0 }))
    .sort((a, b) => b.share - a.share)
    .slice(0, 3);
  return { n, chi2: r2(chi2), p: n >= 100 ? chiSquareSf(chi2, 99) : 1, top };
}

/** Yuvarlak tutar sıklığı: 100 TL'ye tam bölünen tutarların payı, beklenen %1'e karşı binom testi. */
export function roundAmounts(values: number[]): { n: number; share: number; p: number } {
  const ints = values.filter((v) => Math.abs(v) >= 1000);
  const k = ints.filter((v) => Math.abs(v) % 100 === 0).length;
  return { n: ints.length, share: ints.length ? k / ints.length : 0, p: ints.length ? binomialUpperTail(ints.length, k, 0.01) : 1 };
}

export type PatternMeasure = {
  unitId: number;
  categoryCode: string;
  amounts: number[]; // Z cihaz-gün net tutarları + beyan tutarları
  smoothness: number | null; // ay içi günlük artık sapma (korelasyon testinden)
};

export function patternResults(measures: PatternMeasure[], base: Omit<Base, "unitId">): TestResult[] {
  return measures.map((m) => {
    const bf = benfordFirstDigit(m.amounts);
    const l2 = lastTwoDigits(m.amounts);
    const ra = roundAmounts(m.amounts);
    const peers = measures.filter((p) => p.unitId !== m.unitId && p.categoryCode === m.categoryCode && p.smoothness != null).map((p) => p.smoothness!);
    const zSmooth = m.smoothness != null && peers.length >= 3 ? modifiedZ(Math.log(m.smoothness), peers.map(Math.log), { minMad: 0.05 }) : 0;
    const statuses: TestStatus[] = [];
    const notes: string[] = [];
    if (bf.applicable) {
      statuses.push(bf.conformity === "uyumsuz" && bf.p < 0.001 ? "supheli" : bf.conformity === "uyumsuz" || bf.conformity === "sınırda" ? "izle" : "normal");
      notes.push(`ilk basamak ${bf.conformity} (MAD ${num(bf.mad, 4)})`);
    } else if (bf.n) notes.push("ilk basamak testi: veri yetersiz (günlük toplamlar dar aralıkta; Benford fiş ve fatura tutarlarında anlamlı)");
    if (l2.n >= 100) {
      statuses.push(l2.p < 0.0001 ? "supheli" : l2.p < 0.01 ? "izle" : "normal");
      notes.push(`son iki basamak ${l2.p < 0.01 ? `tekdüze değil (en sık ${l2.top.map((t) => t.digits).join(", ")})` : "tekdüze"}`);
    }
    if (ra.n >= 20) {
      statuses.push(ra.p < 0.0001 && ra.share > 0.05 ? "supheli" : ra.p < 0.01 ? "izle" : "normal");
      if (ra.p < 0.01) notes.push(`yuvarlak tutar payı ${pct(ra.share)} (beklenen %1)`);
    }
    if (m.smoothness != null && peers.length >= 3) {
      statuses.push(zSmooth < -3.5 ? "supheli" : zSmooth < -2.5 ? "izle" : "normal");
      if (zSmooth < -2.5) notes.push(`günlük seri emsallere göre fazla düzgün (sapma ${num(m.smoothness, 3)}, kategori ${num(Math.exp(median(peers.map(Math.log))), 3)})`);
    }
    const status = statuses.length ? worst(statuses) : "yetersiz_veri";
    return {
      unitId: m.unitId,
      code: "benford" as const,
      ...base,
      status,
      score: clamp((bf.applicable ? bf.mad / 0.03 : 0) + (l2.p < 0.01 ? 0.3 : 0) + (ra.p < 0.01 ? 0.3 : 0) + Math.max(0, -zSmooth) / 10, 0, 1),
      metric: bf.applicable ? bf.mad : null,
      metrics: {
        n: m.amounts.length,
        benford: { n: bf.n, gozlenen: bf.observed, beklenen: BENFORD.map(r3), mad: bf.mad, ki2: bf.chi2, p: Number(bf.p.toPrecision(3)), uygulanabilir: bf.applicable, uyum: bf.conformity },
        sonIkiBasamak: { n: l2.n, ki2: l2.chi2, p: Number(l2.p.toPrecision(3)), enSik: l2.top },
        yuvarlak: { n: ra.n, pay: r3(ra.share), p: Number(ra.p.toPrecision(3)) },
        duzgunluk: { sapma: m.smoothness == null ? null : r3(m.smoothness), z: r2(zSmooth) },
      },
      message: notes.length
        ? `${notes.join("; ")}${!bf.applicable && statuses.length ? `. Sonuç yalnız ${[l2.n >= 100 ? "son iki basamak" : null, ra.n >= 20 ? "yuvarlak tutar" : null, m.smoothness != null && peers.length >= 3 ? "düzgünlük" : null].filter(Boolean).join(", ")} ölçüsüne dayanır` : ""}.`
        : "Sınanacak yeterli tutar yok.",
    };
  });
}

/* ------------------------------------------------------------------ */
/* 5. Operasyonel göstergeler                                          */
/* ------------------------------------------------------------------ */

export type OperationalMeasure = {
  unitId: number;
  categoryCode: string;
  turnover: number; // son 12 ay beyan (net)
  months: number;
  kwh: number | null;
  registers: number | null; // aktif ÖKC sayısı
  employees: number | null; // SGK çalışan sayısı (son bildirim)
};

export function operationalResults(measures: OperationalMeasure[], base: Omit<Base, "unitId">): TestResult[] {
  type Key = "kwh" | "registers" | "employees";
  const ratio = (m: OperationalMeasure, k: Key) => {
    const d = m[k];
    return d != null && d > 0 && m.turnover > 0 && m.months > 0 ? (m.turnover / m.months) / (k === "kwh" ? d / m.months : d) : null;
  };
  const LABEL: Record<Key, string> = { kwh: "ciro/kWh", registers: "aylık ciro/kasa", employees: "aylık ciro/çalışan" };
  return measures.map((m) => {
    const parts: { key: Key; value: number; peer: number | null; z: number }[] = [];
    for (const k of ["kwh", "registers", "employees"] as Key[]) {
      const v = ratio(m, k);
      if (v == null) continue;
      const peers = measures.filter((p) => p.unitId !== m.unitId && p.categoryCode === m.categoryCode).map((p) => ratio(p, k)).filter((x): x is number => x != null && x > 0);
      // Mağaza büyüklüğü ve konumu bu oranları doğal olarak geniş oynatır: MAD tabanı 0,25 (log).
      const z = peers.length >= 3 ? modifiedZ(Math.log(v), peers.map(Math.log), { minMad: 0.25 }) : 0;
      parts.push({ key: k, value: v, peer: peers.length >= 3 ? Math.exp(median(peers.map(Math.log))) : null, z });
    }
    const minZ = parts.length ? Math.min(...parts.map((p) => p.z)) : 0;
    const status: TestStatus = !parts.length ? "yetersiz_veri" : minZ < -3.5 ? "supheli" : minZ < -2.5 ? "izle" : "normal";
    const fmt = (p: (typeof parts)[number]) =>
      `${LABEL[p.key]} ${p.key === "kwh" ? num(p.value, 0) : Math.round(p.value).toLocaleString("tr-TR")}\u00a0₺${p.peer != null ? ` (kategori ${p.key === "kwh" ? num(p.peer, 0) : Math.round(p.peer).toLocaleString("tr-TR")}\u00a0₺)` : ""}`;
    return {
      unitId: m.unitId,
      code: "operasyonel" as const,
      ...base,
      status,
      score: clamp(-minZ / 7, 0, 1),
      metric: parts.length ? r2(minZ) : null,
      metrics: Object.fromEntries([
        ["kayitliKasa", m.registers],
        ["calisan", m.employees],
        ["kwh", m.kwh == null ? null : Math.round(m.kwh)],
        ...parts.flatMap((p) => [
          [`${p.key}Oran`, r2(p.value)],
          [`${p.key}Kategori`, p.peer == null ? null : r2(p.peer)],
          [`${p.key}Z`, r2(p.z)],
        ]),
      ]),
      message: parts.length
        ? `${parts.map(fmt).join("; ")}.${status !== "normal" ? " Kaynak kullanımına göre ciro emsallerden düşük: gizlenen satış olasılığı." : ""}`
        : "Elektrik, kasa veya çalışan verisi yok.",
    };
  });
}

/* ------------------------------------------------------------------ */
/* 6. Kira eşiği altında yığılma                                       */
/* ------------------------------------------------------------------ */

export type ThresholdMonth = { month: string; turnover: number; minRent: number; tiers: RentTier[] };

/**
 * Her ay için sözleşme cirosunun en yakın eşiğe (asgari kirayı aşma eşiği Z* ve kademe sınırları) oranı.
 * Eşiğin %5 altı ile %5 üstü arasındaki aylar sayılır; dürüst beyanda alt ve üst eşit olasılıklıdır.
 * Alt tarafta toplanma, P(X ≥ alt | n, 0,5) binom testiyle sınanır.
 */
export function thresholdResult(unitId: number, months: ThresholdMonth[], band = 0.05): TestResult {
  const pts = months
    .filter((m) => m.turnover > 0)
    .map((m) => {
      const z = breakpoint(m.minRent, m.tiers);
      const bounds = [z, ...m.tiers.filter((t) => t.from > 0).map((t) => t.from)].filter((b) => Number.isFinite(b) && b > 0);
      const ratios = bounds.map((b) => m.turnover / b);
      const nearest = ratios.reduce((a, b) => (Math.abs(b - 1) < Math.abs(a - 1) ? b : a), Infinity);
      return { month: m.month, ratio: nearest, breakpoint: z };
    })
    .filter((p) => Number.isFinite(p.ratio));
  const below = pts.filter((p) => p.ratio >= 1 - band && p.ratio < 1);
  const above = pts.filter((p) => p.ratio >= 1 && p.ratio < 1 + band);
  const n = below.length + above.length;
  const p = n ? binomialUpperTail(n, below.length, 0.5) : 1;
  let status: TestStatus = pts.length < 6 ? "yetersiz_veri" : "normal";
  if (below.length >= 4 && p < 0.02) status = "supheli";
  else if (below.length >= 3 && p < 0.07) status = "izle";
  return {
    unitId,
    code: "esik_yigilma",
    periodStart: months[0]?.month ?? "",
    periodEnd: months[months.length - 1]?.month ?? "",
    status,
    score: clamp(below.length / 8 + (p < 0.05 ? 0.3 : 0), 0, 1),
    metric: n ? r3(p) : null,
    metrics: {
      ay: pts.length,
      esikAlti: below.length,
      esikUstu: above.length,
      p: Number(p.toPrecision(3)),
      oranlar: pts.map((x) => ({ ay: x.month, oran: r3(x.ratio) })),
      altAylar: below.map((x) => x.month),
    },
    message: n
      ? `${pts.length} ayın ${possessive(String(below.length))} eşiğin %${band * 100} altında, ${possessive(String(above.length))} %${band * 100} üstünde${below.length > above.length ? ` (binom p = ${num(p, 3)})` : ""}.`
      : `Beyanlar ${pts.length} ayda hiçbir eşiğe %${band * 100} yakınlıkta değil.`,
  };
}

/* ------------------------------------------------------------------ */
/* 7. Kiracı risk geçmişi                                              */
/* ------------------------------------------------------------------ */

export type HistoryFacts = {
  unitId: number;
  certainMonths: number; // son 24 ayda kesin bulgulu ay sayısı (kiracının tüm mağazaları)
  strongMonths: number;
  verifiedCases: number; // doğrulanan veya kısmen doğrulanan vaka
  rejectedCases: number;
  additionalRent: number; // vakalardan doğan ek kira
  lateDeclarations: number;
  otherMalls: number; // kiracının diğer AVM'lerdeki mağaza sayısı
  groupName: string | null;
  groupTenants: number; // aynı gruptaki diğer şirketler
  groupVerifiedCases: number;
  groupCertainMonths: number;
};

export function historyResult(f: HistoryFacts, base: Omit<Base, "unitId">): TestResult {
  const w = [
    ...Array(Math.min(f.verifiedCases, 5)).fill(0.35),
    ...Array(Math.min(f.certainMonths, 6)).fill(0.12),
    ...Array(Math.min(f.strongMonths, 6)).fill(0.04),
    ...Array(Math.min(f.lateDeclarations, 6)).fill(0.03),
    ...Array(Math.min(f.groupVerifiedCases, 4)).fill(0.2),
    ...Array(Math.min(f.groupCertainMonths, 6)).fill(0.05),
  ];
  const score = 1 - w.reduce((p, x) => p * (1 - x), 1);
  const status: TestStatus = score >= 0.6 ? "supheli" : score >= 0.3 ? "izle" : "normal";
  const parts = [
    f.verifiedCases ? `${f.verifiedCases} doğrulanan vaka (${Math.round(f.additionalRent).toLocaleString("tr-TR")}\u00a0₺ ek kira)` : null,
    f.certainMonths ? `${f.certainMonths} ay kesin bulgu` : null,
    f.strongMonths ? `${f.strongMonths} ay güçlü sinyal` : null,
    f.lateDeclarations ? `${f.lateDeclarations} geç beyan` : null,
    f.otherMalls ? `diğer AVM'lerde ${f.otherMalls} mağaza` : null,
    f.groupName && f.groupTenants ? `${f.groupName} grubunda ${f.groupTenants} şirket daha${f.groupVerifiedCases ? `, ${f.groupVerifiedCases} doğrulanan vaka` : ""}` : null,
  ].filter(Boolean);
  return {
    unitId: f.unitId,
    code: "risk_gecmisi",
    ...base,
    status,
    score: r3(score),
    metric: r3(score),
    metrics: { ...f },
    message: parts.length ? `Son 24 ay: ${parts.join(", ")}.` : "Son 24 ayda kiracı ve grubu için olumsuz kayıt yok.",
  };
}

/* ------------------------------------------------------------------ */
/* 8. Regresyon güven aralığı (aylık özet)                             */
/* ------------------------------------------------------------------ */

export function regressionResult(
  unitId: number,
  months: { month: string; declared: number; expected: number; lower: number; upper: number }[],
): TestResult {
  const rows = months.filter((m) => m.declared > 0);
  const below = rows.filter((m) => m.declared < m.lower);
  let run = 0;
  let maxRun = 0;
  for (const m of rows) {
    run = m.declared < m.lower ? run + 1 : 0;
    maxRun = Math.max(maxRun, run);
  }
  const gapLower = below.reduce((s, m) => s + (m.lower - m.declared), 0);
  const gapExpected = below.reduce((s, m) => s + (m.expected - m.declared), 0);
  // %95 aralıkta beyanın alt sınırın altına düşme olasılığı %2,5'tir; tek ay rastlantı olabilir.
  const pBelow = rows.length ? binomialUpperTail(rows.length, below.length, 0.025) : 1;
  const status: TestStatus =
    rows.length < 3 ? "yetersiz_veri" : maxRun >= 3 || pBelow < 0.005 ? "supheli" : maxRun >= 2 || pBelow < 0.05 ? "izle" : "normal";
  const ratio = rows.length ? mean(rows.map((m) => m.declared / m.expected)) : null;
  return {
    unitId,
    code: "regresyon",
    periodStart: rows[0]?.month ?? "",
    periodEnd: rows[rows.length - 1]?.month ?? "",
    status,
    score: clamp(below.length / 6 + maxRun / 10, 0, 1),
    metric: ratio == null ? null : r3(ratio),
    metrics: {
      ay: rows.length,
      aralikAlti: below.length,
      enUzunSeri: maxRun,
      p: Number(pBelow.toPrecision(3)),
      beyanTahminOrani: ratio == null ? null : r3(ratio),
      farkAltSinir: r2(gapLower),
      farkBeklenen: r2(gapExpected),
      aylar: rows.map((m) => ({ ay: m.month, beyan: r2(m.declared), beklenen: r2(m.expected), alt: r2(m.lower), ust: r2(m.upper) })),
    },
    message: !rows.length
      ? "Regresyon tahmini için yeterli geçmiş yok."
      : below.length
        ? `${rows.length} ayın ${below.length}'inde beyan %95 güven aralığının altında (en uzun ${maxRun} ay üst üste${status === "normal" ? "; tek ay rastlantı olabilir" : `, rastlantı olasılığı ${num(pBelow, 3)}`}). Alt sınıra göre en az ${Math.round(gapLower).toLocaleString("tr-TR")}\u00a0₺, beklenene göre ${Math.round(gapExpected).toLocaleString("tr-TR")}\u00a0₺ eksik.`
        : `${rows.length} ayın tamamında beyan %95 güven aralığı içinde veya üstünde (beyan/beklenen ortalaması ${num(ratio ?? 0)}).`,
  };
}
