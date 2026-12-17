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

/**
 * Yıllık mutabakatta kira koşulunun geçerli olduğu ardışık aylar. `weight`: dönemin ciro payı (beyan yoksa ay sayısı).
 * `extra`: ayı bilinen ve bu koşul dönemine ait ek ciro (denetim farkı); ağırlıkla dağıtılmaz, doğrudan bu döneme eklenir.
 */
export type AnnualSegment = { months: number; tiers: RentTier[]; weight: number; extra?: number };

/**
 * Yıl sonu kirası, yıl içinde kira koşulu değişse de doğru: kademe oranları aynıysa eşikler ay ay toplanır
 * (Oca–Haz 1 mn, Tem–Ara 1,3 mn → yıllık 13,8 mn). Oranlar da değiştiyse yıl koşul dönemlerine bölünür: ayı bilinmeyen
 * ciro (yıllık beyan) dönemlere ağırlıklarıyla dağıtılır, ayı bilinen ek ciro (`extra`) kendi dönemine eklenir (B03).
 * `turnover` ek ciroyu da içeren yıllık toplamdır. Asgari kira zaten ay ay toplanmış gelir.
 */
export function annualRent(turnover: number, minRent: number, segments: AnnualSegment[]): RentResult {
  if (!segments.length) throw new Error("Yıllık hesap için kira koşulu gerekli");
  if (segments.length === 1) return calculateRent(turnover, minRent, segments[0].tiers, segments[0].months);
  const sorted = segments.map((s) => sortTiers(s.tiers));
  const sameRates = sorted.every((t) => t.length === sorted[0].length && t.every((x, i) => x.rate === sorted[0][i].rate));
  if (sameRates) {
    const merged = sorted[0].map((t, i) => ({ rate: t.rate, from: round2(sorted.reduce((sum, s, k) => sum + s[i].from * segments[k].months, 0)) }));
    return calculateRent(turnover, minRent, merged);
  }
  const extras = segments.map((s) => Math.max(0, s.extra ?? 0));
  const extraSum = extras.reduce((a, b) => a + b, 0);
  const total = segments.reduce((s, x) => s + Math.max(0, x.weight), 0);
  const months = segments.reduce((s, x) => s + x.months, 0);
  const base = Math.max(0, turnover - extraSum);
  const tr = round2(
    segments.reduce((sum, s, k) => sum + turnoverRent(base * (total > 0 ? Math.max(0, s.weight) / total : s.months / months) + extras[k], sorted[k], s.months), 0),
  );
  return { turnover: round2(turnover), minRent: round2(minRent), turnoverRent: tr, payableRent: round2(Math.max(minRent, tr)), additionalRent: round2(Math.max(0, tr - minRent)) };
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
