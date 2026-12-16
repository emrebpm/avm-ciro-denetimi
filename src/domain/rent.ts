/**
 * Ciro kirası hesaplama.
 *
 * Kademeli (marjinal) oran: her kademe kendi aralığındaki ciroya uygulanır.
 * Ödenecek kira = max(asgari kira, ciro kirası). Ek ciro kirası = max(0, ciro kirası − asgari kira).
 * Eşik Z* = ciro kirasının asgari kiraya eşit olduğu ciro (kademeli yapıda kademe sınırları ayrıca eşiktir).
 */
import type { RentTier, TurnoverDefinition } from "@/db/schema";

export function sortTiers(tiers: RentTier[]): RentTier[] {
  const s = [...tiers].sort((a, b) => a.from - b.from);
  if (!s.length || s[0].from !== 0) throw new Error("İlk kademe 0 TL'den başlamalıdır");
  return s;
}

/** Kademeli ciro kirası f(T). `scale` yıllık hesapta kademe sınırlarını 12 ile çarpmak için kullanılır. */
export function turnoverRent(turnover: number, tiers: RentTier[], scale = 1): number {
  const s = sortTiers(tiers);
  let rent = 0;
  for (let i = 0; i < s.length; i++) {
    const lo = s[i].from * scale;
    const hi = i + 1 < s.length ? s[i + 1].from * scale : Infinity;
    if (turnover <= lo) break;
    rent += (Math.min(turnover, hi) - lo) * s[i].rate;
  }
  return round2(rent);
}

export type RentResult = {
  turnover: number;
  minRent: number;
  turnoverRent: number;
  payableRent: number;
  additionalRent: number;
};

export function calculateRent(turnover: number, minRent: number, tiers: RentTier[], scale = 1): RentResult {
  const tr = turnoverRent(Math.max(0, turnover), tiers, scale);
  return {
    turnover: round2(turnover),
    minRent: round2(minRent),
    turnoverRent: tr,
    payableRent: round2(Math.max(minRent, tr)),
    additionalRent: round2(Math.max(0, tr - minRent)),
  };
}

/** Ciro kirasının asgari kirayı geçtiği eşik Z*. */
export function breakpoint(minRent: number, tiers: RentTier[], scale = 1): number {
  const s = sortTiers(tiers);
  let acc = 0;
  for (let i = 0; i < s.length; i++) {
    const lo = s[i].from * scale;
    const hi = i + 1 < s.length ? s[i + 1].from * scale : Infinity;
    const cap = (hi - lo) * s[i].rate;
    if (acc + cap >= minRent) return round2(lo + (minRent - acc) / s[i].rate);
    acc += cap;
  }
  return Infinity;
}

/** Sözleşmedeki ciro tanımına göre kira matrahı (beyan tutarları KDV hariçtir). */
export function contractTurnover(
  row: { net: number; refunds: number; discounts: number },
  def: TurnoverDefinition,
): number {
  let t = row.net;
  if (!def.iadeDusulur) t += row.refunds;
  if (!def.indirimDusulur) t += row.discounts;
  return t;
}

/**
 * Tahmini kira kaybı: beyan yerine (beyan + fark) cirosu üzerinden ödenecek kiranın artışı.
 * Ciro eşiğin çok altındaysa fark kirayı etkilemez ve kayıp sıfırdır.
 */
export function rentLoss(declared: number, gap: number, minRent: number, tiers: RentTier[]): number {
  if (gap <= 0) return 0;
  const a = calculateRent(declared, minRent, tiers).payableRent;
  const b = calculateRent(declared + gap, minRent, tiers).payableRent;
  return round2(Math.max(0, b - a));
}

export const round2 = (x: number) => Math.round(x * 100) / 100;
