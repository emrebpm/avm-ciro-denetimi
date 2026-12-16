/**
 * Tam gün satış gözlemi: denetçi mağazada açılıştan kapanışa kadar satışları sayar. Gözlenen günün
 * cirosu, o günün ziyaretçi sayısı ve mağazanın ziyaretçi esnekliğiyle geçmiş aylara taşınır:
 *
 *   yeniden tahmin_m = gözlenen × Σ_{d∈m, açık} (ziyaretçi_d / ziyaretçi_gözlem)^β × TÜFE_m / TÜFE_gözlem × e^(mevsim_m − mevsim_gözlem)
 *
 * Mevsim etkisi regresyon modelinin kategori × takvim ayı katsayısıdır (ziyaretçi etkisinden arındırılmış):
 * aralık ayında yapılan bir gözlem, yılbaşı alışverişinin yükselttiği sepeti diğer aylara taşımaz.
 *
 * Belirsizliğin iki kaynağı vardır: tek günün dalgalanması (σ_gün; günlük Z verisindeki artık sapma) ve
 * projeksiyonun aylar arası hatası (σ_model; beyanların ima ettiği günlük değerlerin sağlam yayılımı).
 * İhtiyatlı (alt) tahmin exp(−1,645·√(σ_gün² + σ_model²)) çarpanıyla verilir ve ek ciro kirası alt tahmin
 * üzerinden hesaplanır.
 */
import { eachDay, monthEnd } from "@/lib/dates";
import { median } from "@/domain/stats";
import { normalCdf, normalQuantile } from "@/domain/inference";
import { calculateRent, contractTurnover, round2 } from "@/domain/rent";
import type { RentTier, TurnoverDefinition } from "@/db/schema";

export type ObservationInput = {
  date: string;
  observedNet: number; // KDV hariç gözlenen satış
  fullDay: boolean;
  coverage: number; // gözlenen saatlerin açık saatlere oranı (tam gün = 1)
};

export type ObservationMonth = {
  month: string;
  declaredNet: number;
  refunds: number;
  discounts: number;
  minRent: number;
  tiers: RentTier[];
};

export type ObservationResult = {
  observedNet: number;
  observedFootfall: number;
  elasticity: number;
  dailySigma: number;
  /** Projeksiyonun aylar arası belirsizliği ve toplam (gün + model) log sapma. */
  modelSigma: number;
  sigma: number;
  /** Beyanların ima ettiği gözlem günü cirosu (aylar üzerinden medyan) ve gözlenen/ima edilen oranı. */
  impliedFromDeclarations: number | null;
  ratio: number | null;
  ratioLower: number | null;
  /** Tek yönlü p değeri: "beyanlar doğru" varsayımı altında bu kadar yüksek gözlem olasılığı. */
  pValue: number | null;
  zOfDay: number | null; // gözlem günü Z raporu (KDV hariç)
  months: {
    month: string;
    declared: number;
    reEstimate: number;
    lower: number;
    gap: number; // alt tahmin − beyan (≥ 0)
    additionalTurnover: number; // sözleşme cirosu farkı
    additionalRent: number;
  }[];
  totalGap: number;
  totalAdditionalRent: number;
};

export function projectObservation(args: {
  observation: ObservationInput;
  months: ObservationMonth[]; // incelenecek geçmiş aylar (beyanı olanlar)
  footfall: (d: string) => number;
  open: (d: string) => boolean;
  cpi: (month: string) => number | undefined;
  elasticity: number;
  dailySigma: number;
  definition: TurnoverDefinition;
  zOfDay: number | null;
  lastDataDate: string;
  /** Kategorinin ay etkisi (log; regresyon modelinin ziyaretçiden arındırılmış mevsim katsayısı). */
  season?: (month: string) => number | undefined;
}): ObservationResult {
  const obs = args.observation;
  const scale = obs.fullDay || obs.coverage >= 0.999 ? 1 : 1 / Math.max(0.3, obs.coverage);
  const observedNet = obs.observedNet * scale; // kısmi gözlemde tam güne ölçeklenir
  const fObs = args.footfall(obs.date);
  const beta = args.elasticity;
  const sigmaDay = Math.max(0.05, args.dailySigma) * (scale > 1 ? 1.3 : 1);
  const cpiObs = args.cpi(`${obs.date.slice(0, 7)}-01`);
  const sObs = args.season?.(`${obs.date.slice(0, 7)}-01`);
  const k = -normalQuantile(0.05); // 1,645
  const weightOf = (m: string) => {
    const end = monthEnd(m) < args.lastDataDate ? monthEnd(m) : args.lastDataDate;
    return eachDay(m, end)
      .filter(args.open)
      .reduce((s, d) => s + Math.pow(Math.max(1, args.footfall(d)) / Math.max(1, fObs), beta), 0);
  };
  const base = args.months.map((m) => {
    const cpiM = args.cpi(m.month);
    const sM = args.season?.(m.month);
    const factor = weightOf(m.month) * (cpiObs && cpiM ? cpiM / cpiObs : 1) * (sObs != null && sM != null ? Math.exp(sM - sObs) : 1);
    return { m, factor };
  });
  // Beyanların ima ettiği gözlem günü cirosu: her ay için beyan ÷ (ziyaretçi ağırlığı × enflasyon × mevsim).
  const implied = base.filter((b) => b.factor > 0 && b.m.declaredNet > 0).map((b) => b.m.declaredNet / b.factor);
  const impliedDay = implied.length ? median(implied) : null;
  // Projeksiyonun kendi belirsizliği: ima edilen değerlerin aylar arası sağlam yayılımı (MAD). Tek bir ayın
  // düşük beyanı yayılımı büyütmez; model hatası (mevsim, esneklik) ise büyütür.
  const logs = implied.map(Math.log);
  const sigmaModel = logs.length >= 4 ? Math.min(0.25, Math.max(0.03, 1.4826 * median(logs.map((x) => Math.abs(x - median(logs)))))) : 0.1;
  const sigma = Math.sqrt(sigmaDay ** 2 + sigmaModel ** 2);
  const months = base.map(({ m, factor }) => {
    const reEstimate = observedNet * factor;
    const lower = reEstimate * Math.exp(-k * sigma);
    const gap = Math.max(0, lower - m.declaredNet);
    const declaredTurnover = contractTurnover({ net: m.declaredNet, refunds: m.refunds, discounts: m.discounts }, args.definition);
    const before = calculateRent(declaredTurnover, m.minRent, m.tiers);
    const after = calculateRent(declaredTurnover + gap, m.minRent, m.tiers);
    return {
      month: m.month,
      declared: round2(m.declaredNet),
      reEstimate: round2(reEstimate),
      lower: round2(lower),
      gap: round2(gap),
      additionalTurnover: round2(gap),
      additionalRent: round2(after.payableRent - before.payableRent),
    };
  });
  const ratio = impliedDay ? observedNet / impliedDay : null;
  return {
    observedNet: round2(observedNet),
    observedFootfall: fObs,
    elasticity: beta,
    dailySigma: Math.round(sigmaDay * 1000) / 1000,
    modelSigma: Math.round(sigmaModel * 1000) / 1000,
    sigma: Math.round(sigma * 1000) / 1000,
    impliedFromDeclarations: impliedDay == null ? null : round2(impliedDay),
    ratio: ratio == null ? null : Math.round(ratio * 1000) / 1000,
    ratioLower: ratio == null ? null : Math.round(ratio * Math.exp(-k * sigma) * 1000) / 1000,
    pValue: ratio == null ? null : 1 - normalCdf(Math.log(ratio) / sigma),
    zOfDay: args.zOfDay,
    months,
    totalGap: round2(months.reduce((s, m) => s + m.gap, 0)),
    totalAdditionalRent: round2(months.reduce((s, m) => s + m.additionalRent, 0)),
  };
}
