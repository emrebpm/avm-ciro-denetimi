/**
 * Risk skoru: iki boyut.
 *  - Bulgu olasılığı (0-100): P = 1 − Π(1 − wᵢ·sᵢ). Kesin bulgu skoru doğrudan 90'ın üstüne taşır.
 *  - Tahmini kira kaybı L (TL): beyan yerine (beyan + tahmini fark) cirosuyla ödenecek kira farkı.
 * Denetim önceliği = P × L. Zayıf işaretler son 3 ayda tekrarlanmıyorsa yarı ağırlıkla sayılır (söner).
 */
import type { RentTier } from "@/db/schema";
import { rentLoss } from "@/domain/rent";
import type { FindingOut, RiskOut } from "@/domain/analytics/types";

export type RiskLevel = "kritik" | "yuksek" | "orta" | "dusuk";

export function riskLevel(probability: number): RiskLevel {
  if (probability >= 90) return "kritik";
  if (probability >= 60) return "yuksek";
  if (probability >= 30) return "orta";
  return "dusuk";
}

export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = {
  kritik: "Kritik",
  yuksek: "Yüksek",
  orta: "Orta",
  dusuk: "Düşük",
};

export function scoreUnitMonth(args: {
  unitId: number;
  month: string;
  declaredTurnover: number;
  findings: FindingOut[];
  weights: Map<string, number>;
  weakRepeated: (ruleCode: string) => boolean;
  minRent: number;
  tiers: RentTier[];
}): RiskOut {
  const active = args.findings.filter((f) => !f.suppressed);
  let survive = 1;
  const explanation: RiskOut["explanation"] = [];
  let maxCertain = 0;
  for (const f of active) {
    let w = args.weights.get(f.ruleCode) ?? 0;
    if (f.certainty === "zayif" && !args.weakRepeated(f.ruleCode)) w *= 0.5;
    if (f.certainty === "kesin") maxCertain = Math.max(maxCertain, f.severity);
    const c = Math.min(0.99, w * f.severity);
    survive *= 1 - c;
    explanation.push({ ruleCode: f.ruleCode, certainty: f.certainty, weight: w, severity: f.severity, contribution: c, message: f.message });
  }
  let p = 1 - survive;
  const hasCertain = active.some((f) => f.certainty === "kesin");
  if (hasCertain) p = Math.max(p, 0.9 + 0.09 * maxCertain);
  const probability = Math.round(p * 1000) / 10;

  // Kesin bulguların farkı belgeye dayanır; istatistiksel farklar arasından en büyüğü alınır, toplanmaz.
  const gaps = active.map((f) => f.gapAmount ?? 0).filter((g) => g > 0);
  const gap = gaps.length ? Math.max(...gaps) : 0;
  // Dönem farkı gibi birden çok aya yayılan bulguda kira etkisi ay ay hesaplanmıştır (kademe her ayın kendi beyanına göre).
  const top = active.find((f) => (f.gapAmount ?? 0) === gap && f.rentImpact != null);
  const loss = top ? top.rentImpact! : rentLoss(args.declaredTurnover, gap, args.minRent, args.tiers);

  explanation.sort((a, b) => b.contribution - a.contribution);
  return {
    unitId: args.unitId,
    month: args.month,
    probability,
    declared: Math.round(args.declaredTurnover * 100) / 100,
    estTurnoverGap: Math.round(gap * 100) / 100,
    estRentLoss: loss,
    priority: Math.round((probability / 100) * loss * 100) / 100,
    hasCertain,
    inRandomSample: false,
    explanation,
  };
}

/** Basit, tohumlanabilir rastgele sayı üreteci (mulberry32). */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Denetim kapasitesinin ~%20'si kategoriye göre tabakalı rastgele örneklemle kullanılır:
 * skoru kalibre etmenin ve kaçırılan vakaları ölçmenin yansız yolu.
 * Öncelik listesinin ilk (kapasite − örneklem) sırasındaki mağazalar örneklem dışında tutulur.
 */
export function pickRandomSample(
  month: string,
  candidates: { unitId: number; categoryCode: string; priority: number }[],
  capacity: number,
  share: number,
): Set<number> {
  const k = Math.max(1, Math.round(capacity * share));
  const top = new Set(
    [...candidates].sort((a, b) => b.priority - a.priority).slice(0, capacity - k).map((c) => c.unitId),
  );
  const pool = candidates.filter((c) => !top.has(c.unitId));
  const rnd = seededRandom(hashString(`orneklem-${month}`));
  const strata = new Map<string, number[]>();
  for (const c of pool) strata.set(c.categoryCode, [...(strata.get(c.categoryCode) ?? []), c.unitId]);
  const cats = [...strata.keys()].sort();
  const picked = new Set<number>();
  while (picked.size < k && cats.length) {
    const ci = Math.floor(rnd() * cats.length);
    const list = strata.get(cats[ci])!.filter((u) => !picked.has(u));
    if (!list.length) {
      cats.splice(ci, 1);
      continue;
    }
    picked.add(list[Math.floor(rnd() * list.length)]);
    cats.splice(ci, 1); // her kategoriden en fazla bir mağaza
  }
  return picked;
}
