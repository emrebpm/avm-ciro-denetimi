/**
 * Kiracı karnesi: tüm kontrol sinyallerini ve finansal göstergeleri tek puana çevirir,
 * sapmaları kıyas değerleriyle işaretler, ayrılma olasılığını ve karar önerisini üretir.
 *
 * Üç dayanak:
 *  - Beyan güvenilirliği: kontrol sinyallerinden uyum riski P = 1 − Π(1 − w·s); w kesinliğe göre.
 *  - Finansal sağlık: kira/ciro oranı, ciro eğilimi, m² verimi, ciro kirası eşiğine uzaklık.
 *  - Ödeme ve beyan disiplini: geç/eksik beyan, kira ödeme gecikmesi, vadesi geçmiş bakiye.
 * Karne puanı (0–100, yüksek iyi) = 0,6 × (0,45·beyan + 0,35·finansal + 0,20·disiplin) + 0,4 × en zayıf dayanak.
 * Kritik bir uyarı varsa not en fazla D olur. Not: A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 40, E < 40.
 *
 * Katsayılar başlangıç değerleridir: pilot AVM'nin geçmiş ayrılma ve denetim sonuçlarıyla kalibre edilir.
 */
import { SIGNAL_ACTION_LABELS, type ControlSignal, type SignalAction, type SignalCertainty, type SignalSource } from "@/domain/signals/types";
import { possessive } from "@/lib/tr";

export type Grade = "A" | "B" | "C" | "D" | "E";
/** Sapma ve durum tonu: renk + şekil + yazı birlikte gösterilir. */
export type Tone = "good" | "neutral" | "warn" | "serious" | "critical";

export const GRADE_TONE: Record<Grade, Tone> = { A: "good", B: "good", C: "warn", D: "serious", E: "critical" };
export const GRADE_LABEL: Record<Grade, string> = { A: "Çok iyi", B: "İyi", C: "İzlenmeli", D: "Riskli", E: "Kritik" };

export function gradeOf(score: number): Grade {
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  if (score >= 40) return "D";
  return "E";
}

/** Kategori başına kira/ciro oranı eşikleri (sağlıklı üst sınır, kritik eşik). Ortak alan gideri hariç. */
export const OCR_THRESHOLDS: Record<string, { healthy: number; critical: number }> = {
  giyim: { healthy: 0.12, critical: 0.16 },
  ayakkabi: { healthy: 0.12, critical: 0.16 },
  spor: { healthy: 0.11, critical: 0.15 },
  yeme_icme: { healthy: 0.14, critical: 0.18 },
  market: { healthy: 0.05, critical: 0.07 },
  elektronik: { healthy: 0.05, critical: 0.08 },
  kozmetik: { healthy: 0.12, critical: 0.16 },
  aksesuar: { healthy: 0.11, critical: 0.15 },
  ev: { healthy: 0.11, critical: 0.15 },
  cocuk: { healthy: 0.12, critical: 0.16 },
  eglence: { healthy: 0.14, critical: 0.18 },
  hizmet: { healthy: 0.12, critical: 0.16 },
  kitap: { healthy: 0.1, critical: 0.14 },
};
const DEFAULT_OCR = { healthy: 0.12, critical: 0.16 };
export const ocrThreshold = (category: string) => OCR_THRESHOLDS[category] ?? DEFAULT_OCR;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const round1 = (x: number) => Math.round(x * 10) / 10;

/* ------------------------------------------------------------------ */
/* Beyan güvenilirliği: kontrol sinyalleri                            */
/* ------------------------------------------------------------------ */

const CERTAINTY_WEIGHT: Record<SignalCertainty, number> = { kesin: 0.9, guclu: 0.6, zayif: 0.35 };
const ACTION_RANK: SignalAction[] = ["izle", "kiralama", "gorusme", "belge_iste", "yerinde_denetim", "tam_denetim", "ihtar"];
export const actionRank = (a: SignalAction) => ACTION_RANK.indexOf(a);

/** Modül eylem belirtmediyse kesinlik ve şiddetten türetilir. */
export function defaultAction(s: Pick<ControlSignal, "certainty" | "severity" | "source">): SignalAction {
  if (s.certainty === "kesin") return s.severity >= 0.5 ? "tam_denetim" : "belge_iste";
  if (s.certainty === "guclu") return s.severity >= 0.5 ? "yerinde_denetim" : "belge_iste";
  return s.severity >= 0.6 ? "gorusme" : "izle";
}

export type SignalGroup = {
  source: SignalSource;
  code: string;
  title: string;
  certainty: SignalCertainty;
  severity: number;
  months: number;
  lastPeriod: string;
  turnoverEffect: number;
  rentEffect: number;
  contribution: number;
  action: SignalAction;
  message: string;
  href?: string;
};

export type ComplianceResult = {
  /** Uyum riski 0–100 (yüksek kötü). */
  risk: number;
  groups: SignalGroup[];
  /** Tahmini eksik beyan (TL, en büyük fark; farklar toplanmaz). */
  turnoverEffect: number;
  /** Tahmini kira etkisi (TL, sinyallerin kira etkilerinin en büyüğü). */
  rentEffect: number;
  hasCertain: boolean;
};

/**
 * Aynı kontrol kodunun aylık tekrarları tek grupta toplanır (en yüksek şiddet, ay sayısı).
 * Zayıf sinyal tek ayda kalmışsa yarı ağırlıkla sayılır; 3 ay ve üstü tekrar eden sinyal %15 güçlenir.
 */
export function scoreCompliance(signals: ControlSignal[]): ComplianceResult {
  const byCode = new Map<string, ControlSignal[]>();
  for (const s of signals) byCode.set(`${s.source}|${s.code}`, [...(byCode.get(`${s.source}|${s.code}`) ?? []), s]);
  const groups: SignalGroup[] = [];
  let survive = 1;
  for (const list of byCode.values()) {
    const top = list.reduce((a, b) => (b.severity > a.severity || (b.severity === a.severity && b.periodStart > a.periodStart) ? b : a));
    const months = new Set(list.map((s) => s.periodStart.slice(0, 7))).size;
    let w = CERTAINTY_WEIGHT[top.certainty];
    if (top.certainty === "zayif" && months < 2) w *= 0.5;
    if (months >= 3) w = Math.min(1, w * 1.15);
    const contribution = Math.min(0.99, w * clamp(top.severity, 0, 1));
    survive *= 1 - contribution;
    const latest = list.reduce((a, b) => (b.periodStart > a.periodStart ? b : a));
    // Aynı kontrolün farklı dönemleri toplanır; çakışan dönemler (kayan pencere) tek sayılır.
    const maxPositive = (k: "turnoverEffect" | "rentEffect") => {
      const taken: [string, string][] = [];
      let sum = 0;
      for (const s of [...list].sort((a, b) => (b[k] ?? 0) - (a[k] ?? 0))) {
        const v = s[k] ?? 0;
        if (v <= 0) break;
        if (taken.some(([from, to]) => s.periodStart <= to && s.periodEnd >= from)) continue;
        taken.push([s.periodStart, s.periodEnd]);
        sum += v;
      }
      return sum;
    };
    const action = list.map((s) => s.action ?? defaultAction(s)).reduce((a, b) => (actionRank(b) > actionRank(a) ? b : a));
    groups.push({
      source: top.source,
      code: top.code,
      title: top.title,
      certainty: top.certainty,
      severity: top.severity,
      months,
      lastPeriod: latest.periodStart,
      turnoverEffect: maxPositive("turnoverEffect"),
      rentEffect: maxPositive("rentEffect"),
      contribution,
      action,
      message: latest.message,
      href: latest.href ?? top.href,
    });
  }
  groups.sort((a, b) => b.contribution - a.contribution);
  let risk = 1 - survive;
  const certain = groups.filter((g) => g.certainty === "kesin");
  if (certain.length) risk = Math.max(risk, 0.9 * Math.max(...certain.map((g) => g.severity)));
  return {
    risk: round1(risk * 100),
    groups,
    turnoverEffect: Math.max(0, ...groups.map((g) => g.turnoverEffect)),
    rentEffect: Math.max(0, ...groups.map((g) => g.rentEffect)),
    hasCertain: certain.length > 0,
  };
}

/* ------------------------------------------------------------------ */
/* Finansal sağlık, disiplin, ayrılma olasılığı                        */
/* ------------------------------------------------------------------ */

export type ScorecardInput = {
  category: string;
  netM2: number;
  /** Son 12 ay (kapanmış aylar) ve önceki 12 ay net ciro (KDV hariç). Önceki dönem eksikse null. */
  turnover12: number;
  turnoverPrev12: number | null;
  turnover3: number;
  turnoverPrev3: number | null;
  /** Son 12 ay faturalanan kira (asgari + ciro kirası). */
  rent12: number;
  /** Son 12 ayda ciro kirasının asgari kirayı geçtiği ay sayısı ve beyanlı ay sayısı. */
  monthsAboveBreakpoint: number;
  monthsDeclared: number;
  /** Son 12 ay nakit payı ve iade oranı. */
  cashShare: number | null;
  refundRate: number | null;
  basket: number | null;
  /** Geç verilen ve hiç verilmeyen aylık beyan sayısı (son 12 ay). */
  lateDeclarations: number;
  missingDeclarations: number;
  /** Kira ödemeleri (son 12 ay): ortalama gecikme (gün, tutar ağırlıklı), en uzun gecikme, vadesi geçmiş bakiye ve en eski gecikme. */
  avgDaysLate: number;
  maxDaysLate: number;
  overdueAmount: number;
  /** Vadesi 30 günü geçmiş faturaların açık tutarı (ihtar konusu). */
  overdue30Amount?: number;
  overdueInvoices?: number;
  oldestOverdueDays: number;
  invoices12: number;
  /** Sözleşme bitişine kalan ay. */
  monthsToExpiry: number;
};

export type Benchmarks = {
  /** Kategori medyanları (aynı organizasyon, son 12 ay). */
  m2Sales: number | null;
  ocr: number | null;
  yoy: number | null;
  cashShare: number | null;
  refundRate: number | null;
  basket: number | null;
};

export type Contribution = { label: string; value: number; detail: string };

export type Deviation = {
  key: string;
  label: string;
  value: string;
  benchmark: string;
  /** Kıyasa göre fark metni ("+%12", "−4 puan"). */
  delta: string;
  tone: Tone;
  note: string;
};

export type Recommendation = {
  action: SignalAction | "yenileme" | "odeme_takibi" | "ceza";
  label: string;
  reason: string;
  tone: Tone;
  priority: number;
  href?: string;
};

export type Scorecard = {
  score: number;
  grade: Grade;
  pillars: { key: "beyan" | "finansal" | "disiplin"; label: string; score: number; tone: Tone; summary: string }[];
  compliance: ComplianceResult;
  churn: { probability: number; tone: Tone; contributions: Contribution[] };
  metrics: {
    yoy12: number | null;
    yoy3: number | null;
    m2Sales: number;
    ocr: number | null;
    breakpointShare: number | null;
  };
  deviations: Deviation[];
  recommendations: Recommendation[];
  warnings: { text: string; tone: Tone }[];
};

const toneFor = (bad: number, warnAt: number, seriousAt: number, criticalAt: number): Tone =>
  bad >= criticalAt ? "critical" : bad >= seriousAt ? "serious" : bad >= warnAt ? "warn" : "good";

export const pillarTone = (score: number): Tone => (score >= 75 ? "good" : score >= 60 ? "warn" : score >= 40 ? "serious" : "critical");

const pct = (v: number, digits = 1) => `%${(v * 100).toFixed(digits).replace(".", ",")}`;
const signedPct = (v: number) => `${v >= 0 ? "+" : "−"}${pct(Math.abs(v))}`;
const tl = (v: number) => `${Math.round(v).toLocaleString("tr-TR")}\u00a0₺`;

/** Finansal sağlık bileşenleri: kira/ciro stresi, ciro düşüşü, düşük verim, eşiğin altında kalma. */
function financialParts(i: ScorecardInput, b: Benchmarks) {
  const thr = ocrThreshold(i.category);
  const ocr = i.turnover12 > 0 ? i.rent12 / i.turnover12 : null;
  const yoy12 = i.turnoverPrev12 && i.turnoverPrev12 > 0 ? i.turnover12 / i.turnoverPrev12 - 1 : null;
  const yoy3 = i.turnoverPrev3 && i.turnoverPrev3 > 0 ? i.turnover3 / i.turnoverPrev3 - 1 : null;
  const m2Sales = i.netM2 > 0 ? i.turnover12 / i.netM2 / Math.max(1, i.monthsDeclared) : 0;
  const prodRatio = b.m2Sales && b.m2Sales > 0 ? m2Sales / b.m2Sales : null;
  const breakpointShare = i.monthsDeclared > 0 ? i.monthsAboveBreakpoint / i.monthsDeclared : null;
  // Kategori enflasyonunun altında kalan büyüme düşüş sayılır: kıyas, kategori medyan büyümesidir.
  const relGrowth = yoy12 != null ? yoy12 - (b.yoy ?? 0) : null;
  const relGrowth3 = yoy3 != null ? yoy3 - (b.yoy ?? 0) : null;
  const parts: Contribution[] = [];
  if (ocr != null) {
    const stress = clamp((ocr - thr.healthy) / (thr.critical - thr.healthy), 0, 2);
    if (stress > 0) parts.push({ label: "Kira/ciro oranı", value: 1.6 * stress, detail: `${pct(ocr)}; kategori sağlıklı üst sınırı ${pct(thr.healthy, 0)}, kritik eşik ${pct(thr.critical, 0)}` });
  }
  if (relGrowth != null && relGrowth < 0) parts.push({ label: "Yıllık ciro eğilimi", value: 4 * Math.min(0.5, -relGrowth), detail: `Son 12 ay ${signedPct(yoy12!)}; kategori medyanı ${b.yoy != null ? signedPct(b.yoy) : "—"}` });
  if (relGrowth3 != null && relGrowth3 < -0.05) parts.push({ label: "Son 3 ay ciro", value: 3 * Math.min(0.5, -relGrowth3), detail: `Geçen yılın aynı 3 ayına göre ${signedPct(yoy3!)}` });
  if (prodRatio != null && prodRatio < 0.8) parts.push({ label: "m² verimi", value: prodRatio < 0.6 ? 1.1 : 0.5, detail: `Kategori medyanının ${possessive(pct(prodRatio, 0))}` });
  if (breakpointShare != null && breakpointShare === 0 && ocr != null && ocr > thr.healthy) {
    parts.push({ label: "Ciro kirası eşiği", value: 0.4, detail: "Son 12 ayda ciro kirası hiç asgari kirayı geçmedi" });
  }
  return { ocr, yoy12, yoy3, m2Sales, prodRatio, breakpointShare, parts, thr };
}

function disciplineParts(i: ScorecardInput): Contribution[] {
  const parts: Contribution[] = [];
  if (i.lateDeclarations) parts.push({ label: "Geç beyan", value: 0.35 * Math.min(4, i.lateDeclarations), detail: `Son 12 ayda ${i.lateDeclarations} aylık beyan süresinden sonra verildi` });
  if (i.missingDeclarations) parts.push({ label: "Verilmeyen beyan", value: 0.9 * Math.min(3, i.missingDeclarations), detail: `${i.missingDeclarations} aylık beyan hiç verilmedi` });
  if (i.avgDaysLate > 3) parts.push({ label: "Kira ödeme gecikmesi", value: Math.min(1.6, i.avgDaysLate / 20), detail: `Ortalama ${Math.round(i.avgDaysLate)} gün gecikme, en uzun ${Math.round(i.maxDaysLate)} gün` });
  if (i.overdueAmount > 0 && i.oldestOverdueDays > 0) parts.push({ label: "Vadesi geçmiş kira", value: i.oldestOverdueDays > 30 ? 1.4 : 0.4, detail: `${tl(i.overdueAmount)}${i.overdueInvoices && i.overdueInvoices > 1 ? ` (${i.overdueInvoices} fatura)` : ""}, en eskisi ${i.oldestOverdueDays} gün` });
  return parts;
}

/** Ayrılma (sözleşmeyi bırakma ya da yenilememe) olasılığı, 12 ay ufkunda. */
function churnOf(fin: ReturnType<typeof financialParts>, disc: Contribution[], i: ScorecardInput) {
  const parts: Contribution[] = [...fin.parts, ...disc.filter((d) => d.label.startsWith("Kira") || d.label.startsWith("Vadesi"))];
  if (i.monthsToExpiry <= 6) parts.push({ label: "Sözleşme bitişi", value: 1.2, detail: `${Math.max(0, i.monthsToExpiry)} ay kaldı` });
  else if (i.monthsToExpiry <= 12) parts.push({ label: "Sözleşme bitişi", value: 0.6, detail: `${i.monthsToExpiry} ay kaldı` });
  const z = -3.2 + parts.reduce((a, p) => a + p.value, 0);
  const probability = round1(sigmoid(z) * 100);
  const tone: Tone = probability >= 50 ? "critical" : probability >= 30 ? "serious" : probability >= 15 ? "warn" : "good";
  return { probability, tone, contributions: parts.sort((a, b) => b.value - a.value) };
}

/** Değerin kıyasa oranla sapması; `higherIsBad` true ise yüksek değer kötüdür. */
function ratioDeviation(value: number | null, bench: number | null, higherIsBad: boolean, warn = 0.2, serious = 0.35, critical = 0.5): { delta: string; tone: Tone } {
  if (value == null || bench == null || bench === 0) return { delta: "—", tone: "neutral" };
  const d = value / bench - 1;
  const bad = higherIsBad ? d : -d;
  return { delta: signedPct(d), tone: bad > 0 ? toneFor(bad, warn, serious, critical) : "good" };
}

export function buildScorecard(i: ScorecardInput, b: Benchmarks, signals: ControlSignal[], links: { case?: string; legal?: string; leasing?: string } = {}): Scorecard {
  const compliance = scoreCompliance(signals);
  const fin = financialParts(i, b);
  const disc = disciplineParts(i);
  const churn = churnOf(fin, disc, i);

  const beyan = round1(100 - compliance.risk);
  const finansal = round1(100 * (1 - sigmoid(-2.4 + fin.parts.reduce((a, p) => a + p.value, 0))) / (1 - sigmoid(-2.4)));
  const disiplin = round1(clamp(100 - disc.reduce((a, p) => a + p.value, 0) * 22, 0, 100));
  const pillarScores = [beyan, clamp(finansal, 0, 100), disiplin];
  // En zayıf dayanak puanı aşağı çeker: iyi bir finansal tablo kesin bir beyan bulgusunu örtmez.
  let score = round1(0.6 * (0.45 * beyan + 0.35 * pillarScores[1] + 0.2 * disiplin) + 0.4 * Math.min(...pillarScores));

  const topGroup = compliance.groups[0];
  const pillars: Scorecard["pillars"] = [
    { key: "beyan", label: "Beyan güvenilirliği", score: beyan, tone: pillarTone(beyan), summary: topGroup ? `${compliance.groups.length} kontrol işareti; en güçlüsü ${topGroup.code} ${topGroup.title}` : "Kontrollerde işaret yok" },
    { key: "finansal", label: "Finansal sağlık", score: clamp(finansal, 0, 100), tone: pillarTone(finansal), summary: fin.parts[0] ? `${fin.parts[0].label}: ${fin.parts[0].detail}` : "Kira yükü ve ciro eğilimi sağlıklı" },
    { key: "disiplin", label: "Ödeme ve beyan disiplini", score: disiplin, tone: pillarTone(disiplin), summary: disc[0] ? disc[0].detail : "Beyanlar ve kira ödemeleri zamanında" },
  ];

  /* Sapmalar */
  const deviations: Deviation[] = [];
  const yoyDev = fin.yoy12 != null && b.yoy != null ? fin.yoy12 - b.yoy : null;
  deviations.push({
    key: "yoy12",
    label: "Ciro değişimi (12 ay)",
    value: fin.yoy12 != null ? signedPct(fin.yoy12) : "—",
    benchmark: b.yoy != null ? `kategori ${signedPct(b.yoy)}` : "—",
    delta: yoyDev != null ? `${yoyDev >= 0 ? "+" : "−"}${Math.abs(yoyDev * 100).toFixed(1).replace(".", ",")} puan` : "—",
    tone: yoyDev == null ? "neutral" : yoyDev >= -0.05 ? "good" : toneFor(-yoyDev, 0.05, 0.15, 0.25),
    note: "Kategorideki enflasyon ve trafik etkisi kıyasla ayıklanır",
  });
  const yoy3Dev = fin.yoy3 != null && b.yoy != null ? fin.yoy3 - b.yoy : null;
  deviations.push({
    key: "yoy3",
    label: "Ciro değişimi (son 3 ay)",
    value: fin.yoy3 != null ? signedPct(fin.yoy3) : "—",
    benchmark: b.yoy != null ? `kategori ${signedPct(b.yoy)}` : "—",
    delta: yoy3Dev != null ? `${yoy3Dev >= 0 ? "+" : "−"}${Math.abs(yoy3Dev * 100).toFixed(1).replace(".", ",")} puan` : "—",
    tone: yoy3Dev == null ? "neutral" : yoy3Dev >= -0.05 ? "good" : toneFor(-yoy3Dev, 0.05, 0.15, 0.25),
    note: "Ani düşüş erken uyarıdır: eksik beyan ya da ticari sıkıntı",
  });
  const m2 = ratioDeviation(fin.m2Sales, b.m2Sales, false);
  deviations.push({ key: "m2", label: "Aylık m² verimi", value: tl(fin.m2Sales), benchmark: b.m2Sales ? `medyan ${tl(b.m2Sales)}` : "—", delta: m2.delta, tone: m2.tone, note: "Net ciro / net m², kategori medyanına göre" });
  const thr = fin.thr;
  const ocrTone: Tone = fin.ocr == null ? "neutral" : fin.ocr >= thr.critical ? "critical" : fin.ocr >= (thr.healthy + thr.critical) / 2 ? "serious" : fin.ocr > thr.healthy ? "warn" : "good";
  deviations.push({
    key: "ocr",
    label: "Kira / ciro oranı",
    value: fin.ocr != null ? pct(fin.ocr) : "—",
    benchmark: `sağlıklı ≤ ${pct(thr.healthy, 0)}${b.ocr != null ? ` · medyan ${pct(b.ocr)}` : ""}`,
    delta: fin.ocr != null ? `${fin.ocr - thr.healthy >= 0 ? "+" : "−"}${Math.abs((fin.ocr - thr.healthy) * 100).toFixed(1).replace(".", ",")} puan` : "—",
    tone: ocrTone,
    note: "Kiracının ödeme gücü: yüksek oran ayrılma ve gizleme baskısı yaratır",
  });
  deviations.push({
    key: "breakpoint",
    label: "Ciro kirası doğan ay",
    value: `${i.monthsAboveBreakpoint} / ${i.monthsDeclared}`,
    benchmark: "eşik üstü ay sayısı",
    delta: fin.breakpointShare != null ? pct(fin.breakpointShare, 0) : "—",
    tone: fin.breakpointShare == null ? "neutral" : fin.breakpointShare === 0 && fin.ocr != null && fin.ocr > thr.healthy ? "warn" : "neutral",
    note: "Eşiğin hemen altında kalan ciro, beyan denetiminde ayrıca incelenir",
  });
  const cash = ratioDeviation(i.cashShare, b.cashShare, false, 0.25, 0.4, 0.55);
  deviations.push({ key: "nakit", label: "Nakit tahsilat payı", value: i.cashShare != null ? pct(i.cashShare) : "—", benchmark: b.cashShare != null ? `medyan ${pct(b.cashShare)}` : "—", delta: cash.delta, tone: cash.tone, note: "Emsallerin çok altında nakit payı beyan dışı nakit satışa işaret edebilir" });
  const refund = ratioDeviation(i.refundRate, b.refundRate, true, 0.3, 0.6, 1);
  deviations.push({ key: "iade", label: "İade oranı", value: i.refundRate != null ? pct(i.refundRate, 2) : "—", benchmark: b.refundRate != null ? `medyan ${pct(b.refundRate, 2)}` : "—", delta: refund.delta, tone: refund.tone, note: "Yüksek iade, ciroyu düşüren hayali iade riskidir" });
  const basket = ratioDeviation(i.basket, b.basket, false, 0.25, 0.4, 0.55);
  deviations.push({ key: "sepet", label: "Ortalama sepet", value: i.basket != null ? tl(i.basket) : "—", benchmark: b.basket != null ? `medyan ${tl(b.basket)}` : "—", delta: basket.delta, tone: basket.tone, note: "Fiş başına net satış" });
  deviations.push({
    key: "beyan",
    label: "Geç / verilmeyen beyan",
    value: `${i.lateDeclarations} / ${i.missingDeclarations}`,
    benchmark: "0 / 0",
    delta: i.lateDeclarations + i.missingDeclarations ? `${i.lateDeclarations + i.missingDeclarations} ay` : "—",
    tone: i.missingDeclarations ? "critical" : toneFor(i.lateDeclarations, 1, 2, 4),
    note: "Son 12 ay, aylık beyan",
  });
  deviations.push({
    key: "odeme",
    label: "Kira ödeme gecikmesi",
    value: i.invoices12 ? `ort. ${Math.round(i.avgDaysLate)} gün` : "—",
    benchmark: "vadesinde",
    delta: i.overdueAmount > 0 ? `vadesi geçmiş ${tl(i.overdueAmount)}` : i.maxDaysLate > 0 ? `en uzun ${Math.round(i.maxDaysLate)} gün` : "—",
    tone: i.oldestOverdueDays > 30 ? "critical" : toneFor(i.avgDaysLate, 3, 10, 30),
    note: "Son 12 ay kira faturaları, tutar ağırlıklı",
  });
  deviations.push({
    key: "bitis",
    label: "Sözleşme bitişine",
    value: `${Math.max(0, i.monthsToExpiry)} ay`,
    benchmark: "12 ay üstü",
    delta: "—",
    tone: i.monthsToExpiry <= 6 ? "serious" : i.monthsToExpiry <= 12 ? "warn" : "neutral",
    note: "Yenileme kararı en geç 6 ay önce verilmeli",
  });

  /* Karar önerileri */
  const recommendations: Recommendation[] = [];
  const actionable = compliance.groups.filter((g) => g.severity >= 0.3 || g.certainty === "kesin");
  if (actionable.length) {
    const best = actionable.reduce((a, g) => (actionRank(g.action) > actionRank(a.action) ? g : a));
    const others = actionable.filter((g) => g !== best).slice(0, 2).map((g) => g.code);
    recommendations.push({
      action: best.action,
      label: SIGNAL_ACTION_LABELS[best.action],
      reason: `${best.code} ${best.title} (${best.certainty === "kesin" ? "kesin" : best.certainty === "guclu" ? "güçlü" : "zayıf"} işaret, ${best.months} ay)${others.length ? `; ayrıca ${others.join(", ")}` : ""}${compliance.rentEffect > 0 ? `. Tahmini kira etkisi ${tl(compliance.rentEffect)}` : compliance.turnoverEffect > 0 ? `. Tahmini eksik beyan ${tl(compliance.turnoverEffect)}` : ""}`,
      tone: best.action === "izle" ? "neutral" : best.certainty === "kesin" ? "critical" : best.certainty === "guclu" ? "serious" : "warn",
      priority: 90 + actionRank(best.action),
      href: best.action === "ihtar" ? links.legal : links.case,
    });
  }
  const over30 = i.overdue30Amount ?? i.overdueAmount;
  const rest = i.overdueAmount - over30;
  const restText = rest > 0.5 ? `; ayrıca vadesi 30 günden az geçmiş ${tl(rest)}` : "";
  if (i.oldestOverdueDays > 30) {
    recommendations.push({
      action: "ihtar",
      label: "Ödeme ihtarı gönder",
      reason: `Vadesi 30 günü geçen ${tl(over30)} kira ödenmedi (en eskisi ${i.oldestOverdueDays} gün)${restText}. İşyeri kirasında 30 gün süreli ihtar (TBK 315) tahliyeye dayanak olur`,
      tone: "critical",
      priority: 95,
      href: links.legal,
    });
  } else if (i.overdueAmount > 0) {
    recommendations.push({ action: "odeme_takibi", label: "Tahsilatı hatırlat", reason: `${tl(i.overdueAmount)} kira vadesini ${i.oldestOverdueDays} gün geçti`, tone: "warn", priority: 40 });
  }
  if (i.missingDeclarations || i.lateDeclarations >= 2) {
    recommendations.push({
      action: "ceza",
      label: "Geç beyan cezai şartını uygula",
      reason: `${i.missingDeclarations ? `${i.missingDeclarations} verilmeyen` : ""}${i.missingDeclarations && i.lateDeclarations ? ", " : ""}${i.lateDeclarations ? `${i.lateDeclarations} geç` : ""} aylık beyan; sözleşmedeki geç beyan maddesi`,
      tone: i.missingDeclarations ? "serious" : "warn",
      priority: 70,
      href: links.legal,
    });
  }
  if (churn.probability >= 30) {
    recommendations.push({
      action: "kiralama",
      label: "Kiralama ekibine ilet",
      reason: `Ayrılma olasılığı ${pct(churn.probability / 100, 0)}: ${churn.contributions.slice(0, 2).map((c) => c.label.toLocaleLowerCase("tr")).join(" ve ")}. Kira yapısını, konsepti ya da yerine aday kiracıyı değerlendirin`,
      tone: churn.tone,
      priority: 60 + churn.probability / 10,
      href: links.leasing,
    });
  }
  if (i.monthsToExpiry <= 12) {
    const healthy = churn.probability < 30 && score >= 70;
    recommendations.push({
      action: "yenileme",
      label: healthy ? "Yenileme görüşmesini başlat" : "Yenileme kararını hazırla",
      reason: `Sözleşme ${Math.max(0, i.monthsToExpiry)} ay sonra bitiyor${healthy ? "; kiracı sağlıklı, ciro kirası kademelerini güncelleyin" : "; karne notu ve ayrılma riski birlikte değerlendirilmeli"}`,
      tone: healthy ? "neutral" : "warn",
      priority: healthy ? 30 : 55,
    });
  }
  if (!recommendations.length) recommendations.push({ action: "izle", label: "İzlemeye devam", reason: "Kontrollerde işaret yok, finansal göstergeler kıyas aralığında", tone: "good", priority: 0 });
  recommendations.sort((a, b) => b.priority - a.priority);

  /* Erken uyarılar: yeni ya da hızla kötüleşen durumlar */
  const warnings: { text: string; tone: Tone }[] = [];
  if (yoy3Dev != null && yoy3Dev <= -0.15) warnings.push({ text: `Son 3 ay ciro kategoriden ${Math.abs(yoy3Dev * 100).toFixed(0)} puan geride`, tone: yoy3Dev <= -0.25 ? "critical" : "serious" });
  if (fin.ocr != null && fin.ocr >= thr.critical) warnings.push({ text: `Kira/ciro ${pct(fin.ocr)}: kritik eşik ${pct(thr.critical, 0)} aşıldı`, tone: "critical" });
  if (i.oldestOverdueDays > 30) warnings.push({ text: `${tl(over30)} kira 30 günden uzun süredir ödenmedi (en eskisi ${i.oldestOverdueDays} gün)`, tone: "critical" });
  if (i.missingDeclarations) warnings.push({ text: `${i.missingDeclarations} aylık beyan verilmedi`, tone: "critical" });
  for (const g of compliance.groups.filter((g) => g.certainty === "kesin" && g.action !== "izle").slice(0, 2)) warnings.push({ text: `${g.code} ${g.title}`, tone: "critical" });
  if (churn.probability >= 50) warnings.push({ text: `Ayrılma olasılığı ${pct(churn.probability / 100, 0)}`, tone: "critical" });
  if (i.monthsToExpiry <= 6) warnings.push({ text: `Sözleşme ${Math.max(0, i.monthsToExpiry)} ay içinde bitiyor`, tone: "serious" });

  // Kritik uyarı (kesin bulgu, verilmeyen beyan, 30 günü aşan kira borcu, yüksek ayrılma riski) notu en fazla D yapar.
  // Not, ekranda görünen (tam sayıya yuvarlanmış) puandan verilir: 39,6 puan "40 · D" olarak görünür.
  score = Math.round(score);
  if (warnings.some((w) => w.tone === "critical")) score = Math.min(score, 54);

  return {
    score,
    grade: gradeOf(score),
    pillars,
    compliance,
    churn,
    metrics: { yoy12: fin.yoy12, yoy3: fin.yoy3, m2Sales: fin.m2Sales, ocr: fin.ocr, breakpointShare: fin.breakpointShare },
    deviations,
    recommendations,
    warnings,
  };
}

/** Sıralı dizinin medyanı (boşsa null). */
export function median(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
