/**
 * Senaryo ve simülasyon ("ya şöyle olursa"): son 12 ayın beyanları üzerinden kira yapısı ve ciro
 * değişikliklerinin kira gelirine etkisi. Hesap sözleşmedeki kademeli ciro kirası formülüyle yapılır
 * (src/domain/rent.ts): ödenecek kira = max(asgari kira, ciro kirası).
 */
import { calculateRent } from "@/domain/rent";
import type { RentTier } from "@/db/schema";

export type Scenario = {
  /** Ciro kirası oranına eklenecek puan (ör. 1 → %8 oran %9 olur). Tüm kademelere uygulanır. */
  ratePoints: number;
  /** Asgari kiradaki yüzde değişim (ör. 0.1 → %10 artış). */
  minRentPct: number;
  /** Cirodaki yüzde değişim (ör. −0.05 → ciro %5 düşer). */
  turnoverPct: number;
  /** Tahmini eksik beyanın ne kadarının beyana eklendiği (0–1). */
  gapRecovery: number;
};

export const BASE_SCENARIO: Scenario = { ratePoints: 0, minRentPct: 0, turnoverPct: 0, gapRecovery: 0 };

export type SimLease = {
  leaseId: number;
  label: string;
  category: string;
  months: { month: string; net: number }[];
  minRent: number;
  tiers: RentTier[];
  /** Karnedeki 12 aylık tahmini eksik beyan (TL). */
  gap12: number;
};

export type SimLeaseResult = {
  leaseId: number;
  label: string;
  category: string;
  turnover: number;
  turnoverAfter: number;
  rent: number;
  rentAfter: number;
  delta: number;
  monthsAbove: number;
  monthsAboveAfter: number;
  ocr: number | null;
  ocrAfter: number | null;
};

const round = (v: number) => Math.round(v * 100) / 100;

export function scenarioTiers(tiers: RentTier[], ratePoints: number): RentTier[] {
  return tiers.map((t) => ({ from: t.from, rate: Math.max(0, t.rate + ratePoints / 100) }));
}

export function simulateLease(l: SimLease, s: Scenario): SimLeaseResult {
  const tiersAfter = scenarioTiers(l.tiers, s.ratePoints);
  const minAfter = l.minRent * (1 + s.minRentPct);
  // 12 aylık tahmini eksik beyan aylara eşit dağıtılır.
  const gapPerMonth = (l.gap12 * Math.max(0, Math.min(1, s.gapRecovery))) / 12;
  let turnover = 0;
  let turnoverAfter = 0;
  let rent = 0;
  let rentAfter = 0;
  let above = 0;
  let aboveAfter = 0;
  for (const m of l.months) {
    const t0 = m.net;
    const t1 = Math.max(0, t0 * (1 + s.turnoverPct) + gapPerMonth);
    const r0 = calculateRent(t0, l.minRent, l.tiers);
    const r1 = calculateRent(t1, minAfter, tiersAfter);
    turnover += t0;
    turnoverAfter += t1;
    rent += r0.payableRent;
    rentAfter += r1.payableRent;
    if (r0.turnoverRent > r0.minRent) above++;
    if (r1.turnoverRent > r1.minRent) aboveAfter++;
  }
  return {
    leaseId: l.leaseId,
    label: l.label,
    category: l.category,
    turnover: round(turnover),
    turnoverAfter: round(turnoverAfter),
    rent: round(rent),
    rentAfter: round(rentAfter),
    delta: round(rentAfter - rent),
    monthsAbove: above,
    monthsAboveAfter: aboveAfter,
    ocr: turnover > 0 ? rent / turnover : null,
    ocrAfter: turnoverAfter > 0 ? rentAfter / turnoverAfter : null,
  };
}

export type SimSummary = {
  rent: number;
  rentAfter: number;
  delta: number;
  deltaPct: number | null;
  turnover: number;
  turnoverAfter: number;
  leases: number;
  /** Kira/ciro oranı kategori kritik eşiğini aşan mağaza sayısı (öncesi / sonrası). */
  stressed: number;
  stressedAfter: number;
  results: SimLeaseResult[];
};

/** Portföy simülasyonu. ocrCritical: kategori kodu → kritik kira/ciro eşiği. */
export function simulatePortfolio(leases: SimLease[], s: Scenario, ocrCritical: (category: string) => number): SimSummary {
  const results = leases.map((l) => simulateLease(l, s));
  const sum = (k: "rent" | "rentAfter" | "turnover" | "turnoverAfter") => round(results.reduce((a, r) => a + r[k], 0));
  const rent = sum("rent");
  const rentAfter = sum("rentAfter");
  return {
    rent,
    rentAfter,
    delta: round(rentAfter - rent),
    deltaPct: rent > 0 ? rentAfter / rent - 1 : null,
    turnover: sum("turnover"),
    turnoverAfter: sum("turnoverAfter"),
    leases: results.length,
    stressed: results.filter((r) => r.ocr != null && r.ocr >= ocrCritical(r.category)).length,
    stressedAfter: results.filter((r) => r.ocrAfter != null && r.ocrAfter >= ocrCritical(r.category)).length,
    results: results.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
  };
}

/** URL parametrelerinden senaryo (sınırlar içinde). */
export function parseScenario(get: (k: string) => string | null | undefined): Scenario {
  const num = (k: string, lo: number, hi: number) => {
    const v = Number(String(get(k) ?? "").replace(",", "."));
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0;
  };
  return {
    ratePoints: num("oran", -5, 5),
    minRentPct: num("asgari", -50, 50) / 100,
    turnoverPct: num("ciro", -50, 50) / 100,
    gapRecovery: num("duzeltme", 0, 100) / 100,
  };
}

export const isBaseScenario = (s: Scenario) => s.ratePoints === 0 && s.minRentPct === 0 && s.turnoverPct === 0 && s.gapRecovery === 0;
