import { diffDays } from "@/lib/dates";

/**
 * Ay ortası sözleşme devrinde beyan kuralı (B10, Emre 17.12.2026):
 * - Kiracı değişiyorsa her kiracı kendi günleri için ayrı beyan verir (beyan sözleşmeye bağlıdır).
 * - Aynı kiracı sözleşmesini yeniliyorsa dönem için tek beyan verir; tutarlar sözleşmelere gün oranıyla bölünür.
 * Bölünen beyanın parçaları aynı kiracı, birim, dönem türü ve dönemde birer satırdır; toplamları kiracının beyanıdır.
 */

export type LeaseSpan = { leaseId: number; start: string; end: string };
export type LeaseShare = { leaseId: number; days: number };

/** İki tarih aralığının kesiştiği gün sayısı (iki uç dahil); kesişme yoksa 0. */
export function overlapDays(aStart: string, aEnd: string, bStart: string, bEnd: string): number {
  const from = aStart > bStart ? aStart : bStart;
  const to = aEnd < bEnd ? aEnd : bEnd;
  return to < from ? 0 : diffDays(to, from) + 1;
}

/** Dönemle kesişen sözleşmeler ve gün sayıları; en çok günü kapsayan önce (eşitse sonra başlayan). */
export function leaseDays<T extends LeaseSpan>(leases: T[], periodStart: string, periodEnd: string): (T & { days: number })[] {
  return leases
    .map((l) => ({ ...l, days: overlapDays(l.start, l.end, periodStart, periodEnd) }))
    .filter((l) => l.days > 0)
    .sort((a, b) => b.days - a.days || b.start.localeCompare(a.start) || b.leaseId - a.leaseId);
}

/**
 * Tutarı ağırlıklara kuruş hassasiyetinde böler: parçaların toplamı tutara tam eşittir (en büyük kalan yöntemi).
 * Negatif tutar (ör. iade düzeltmesi) aynı oranla bölünür.
 */
export function allocate(total: number, weights: number[], unit = 0.01): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!weights.length) return [];
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const steps = Math.round(Math.abs(total) / unit);
  const sign = total < 0 ? -1 : 1;
  const exact = weights.map((w) => (steps * w) / sum);
  const base = exact.map(Math.floor);
  let rest = steps - base.reduce((s, b) => s + b, 0);
  const order = exact.map((e, i) => ({ i, frac: e - base[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (rest <= 0) break;
    base[o.i]++;
    rest--;
  }
  const decimals = unit === 1 ? 0 : 2;
  return base.map((b) => sign * Number((b * unit).toFixed(decimals)));
}

export const DECLARATION_AMOUNTS = ["gross", "refunds", "discounts", "net", "vat", "cash", "card", "other"] as const;
export type DeclarationAmounts = Record<(typeof DECLARATION_AMOUNTS)[number], number> & { receiptCount: number };

/** Tek beyanı sözleşmelere gün oranıyla böler; parçaların her alanının toplamı beyandakine eşittir. */
export function splitDeclaration(values: DeclarationAmounts, shares: LeaseShare[]): (DeclarationAmounts & { leaseId: number; days: number })[] {
  const weights = shares.map((s) => s.days);
  const parts = shares.map((s) => ({ leaseId: s.leaseId, days: s.days }) as DeclarationAmounts & { leaseId: number; days: number });
  for (const k of DECLARATION_AMOUNTS) allocate(values[k], weights).forEach((v, i) => (parts[i][k] = v));
  allocate(values.receiptCount, weights, 1).forEach((v, i) => (parts[i].receiptCount = v));
  return parts;
}

/** Bölünmüş beyanın parçalarının toplamı (kiracının verdiği beyan). */
export function sumDeclarations(parts: DeclarationAmounts[]): DeclarationAmounts {
  const out = { receiptCount: 0 } as DeclarationAmounts;
  for (const k of DECLARATION_AMOUNTS) out[k] = Math.round(parts.reduce((s, p) => s + p[k], 0) * 100) / 100;
  out.receiptCount = parts.reduce((s, p) => s + p.receiptCount, 0);
  return out;
}

/** Bölme notu: "Tek beyan 2 sözleşmeye gün oranıyla bölündü (#12: 15 gün, #31: 16 gün)." */
export function splitNote(shares: LeaseShare[]): string {
  return `Tek beyan ${shares.length} sözleşmeye gün oranıyla bölündü (${shares.map((s) => `#${s.leaseId}: ${s.days} gün`).join(", ")}).`;
}
