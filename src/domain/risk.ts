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

  // Kesin bulgu varsa fark yalnız belgeye dayalı (kesin) bulgulardan alınır; model tahmini bunu büyütemez (A1). Kesin bulgu
  // yoksa istatistiksel farklar arasından en büyüğü alınır, toplanmaz.
  const documented = active.filter((f) => f.certainty === "kesin" && (f.gapAmount ?? 0) > 0);
  const basisFindings = documented.length ? documented : active;
  const gaps = basisFindings.map((f) => f.gapAmount ?? 0).filter((g) => g > 0);
  const gap = gaps.length ? Math.max(...gaps) : 0;
  // Dönem farkı gibi birden çok aya yayılan bulguda kira etkisi ay ay hesaplanmıştır (kademe her ayın kendi beyanına göre).
  const top = basisFindings.find((f) => (f.gapAmount ?? 0) === gap && f.rentImpact != null);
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
  // Kapasite ya da pay sıfırsa örneklem yoktur (K12).
  if (!(capacity > 0) || !(share > 0) || !candidates.length) return new Set();
  const k = Math.min(capacity, Math.max(1, Math.round(capacity * share)));
  const top = new Set(
    [...candidates].sort((a, b) => b.priority - a.priority).slice(0, capacity - k).map((c) => c.unitId),
  );
  const pool = candidates.filter((c) => !top.has(c.unitId));
  const rnd = seededRandom(hashString(`orneklem-${month}`));
  const strata = new Map<string, number[]>();
  for (const c of pool) strata.set(c.categoryCode, [...(strata.get(c.categoryCode) ?? []), c.unitId]);
  const cats = [...strata.keys()].sort();
  // Orantılı tabakalama: her kategorinin kotası mağaza sayısıyla orantılıdır (en büyük kalan yöntemi), böylece her
  // mağazanın seçilme olasılığı yaklaşık eşittir. Kota dolmazsa kalan yer havuzdan rastgele tamamlanır.
  const target = Math.min(k, pool.length);
  const raw = cats.map((c) => ({ c, q: (target * strata.get(c)!.length) / Math.max(1, pool.length), tie: rnd() }));
  const quota = new Map(raw.map((x) => [x.c, Math.floor(x.q)]));
  let left = target - [...quota.values()].reduce((s, v) => s + v, 0);
  for (const x of [...raw].sort((a, b) => (b.q - Math.floor(b.q)) - (a.q - Math.floor(a.q)) || a.tie - b.tie)) {
    if (left <= 0) break;
    quota.set(x.c, quota.get(x.c)! + 1);
    left--;
  }
  const picked = new Set<number>();
  const draw = (list: number[], n: number) => {
    const rest = list.filter((u) => !picked.has(u));
    for (let i = 0; i < n && rest.length; i++) picked.add(rest.splice(Math.floor(rnd() * rest.length), 1)[0]);
  };
  for (const c of cats) draw(strata.get(c)!, quota.get(c) ?? 0);
  if (picked.size < target) draw(pool.map((c) => c.unitId), target - picked.size);
  return picked;
}
