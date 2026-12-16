/**
 * Geç beyan cezası (cezai şart). Her sözleşmede farklı yazılır: matrah, yöntem, oran veya tutar,
 * hoşgörü süresi ve üst sınır sözleşmeden okunur. Saf fonksiyon: veritabanına ve saate bakmaz.
 *
 * Gecikme günü = beyanın verildiği gün (verilmediyse bugün) − son gün. Hoşgörü süresi içinde ceza yoktur;
 * günlük yöntemlerde gün sayısı hoşgörü süresinden sonra başlar.
 */
import { formatTL } from "@/lib/format";

export const PENALTY_METHODS = ["yok", "oran", "gunluk_oran", "sabit", "gunluk_sabit"] as const;
export type PenaltyMethod = (typeof PENALTY_METHODS)[number];

export const PENALTY_BASES = ["asgari_kira", "ciro_kirasi", "asgari_ustu", "toplam_kira", "net_ciro"] as const;
export type PenaltyBasis = (typeof PENALTY_BASES)[number];

export const PENALTY_METHOD_LABELS: Record<PenaltyMethod, string> = {
  yok: "Ceza yok",
  oran: "Matrahın yüzdesi (tek sefer)",
  gunluk_oran: "Matrahın yüzdesi, gecikilen her gün",
  sabit: "Sabit tutar (tek sefer)",
  gunluk_sabit: "Sabit tutar, gecikilen her gün",
};

export const PENALTY_BASIS_LABELS: Record<PenaltyBasis, string> = {
  asgari_kira: "Asgari (sabit) kira",
  ciro_kirasi: "Ciro kirası (kademeli hesap)",
  asgari_ustu: "Asgari kirayı aşan ciro kirası",
  toplam_kira: "Ödenecek toplam kira",
  net_ciro: "Beyan edilen net ciro",
};

/** Matrahı ciroya bağlı olanlar: beyan gelmeden hesaplanamaz. */
const TURNOVER_BASED: PenaltyBasis[] = ["ciro_kirasi", "asgari_ustu", "toplam_kira", "net_ciro"];

export type PenaltyTerms = {
  method: PenaltyMethod;
  basis: PenaltyBasis;
  /** Oran (0,05 = %5). Yüzde yöntemlerinde zorunlu. */
  rate: number | null;
  /** Tutar (TL). Sabit yöntemlerde zorunlu. */
  amount: number | null;
  graceDays: number;
  /** Bir dönem için en fazla ceza (TL). */
  cap: number | null;
};

/** Veritabanı satırındaki (pen_* sütunları) ceza ayarı; bilinmeyen değer "ceza yok" sayılır. */
export function termsOf(r: { pen_method: string; pen_basis: string; pen_rate: number | null; pen_amount: number | null; pen_grace: number | null; pen_cap: number | null }): PenaltyTerms {
  return {
    method: (PENALTY_METHODS as readonly string[]).includes(r.pen_method) ? (r.pen_method as PenaltyMethod) : "yok",
    basis: (PENALTY_BASES as readonly string[]).includes(r.pen_basis) ? (r.pen_basis as PenaltyBasis) : "asgari_kira",
    rate: r.pen_rate,
    amount: r.pen_amount,
    graceDays: r.pen_grace ?? 0,
    cap: r.pen_cap,
  };
}

export const NO_PENALTY: PenaltyTerms = { method: "yok", basis: "asgari_kira", rate: null, amount: null, graceDays: 0, cap: null };

export type PenaltyInput = {
  /** Son günden sonra geçen gün (0 veya negatif: zamanında). */
  daysLate: number;
  minRent: number;
  /** Beyan yoksa null. */
  turnoverRent: number | null;
  payableRent: number | null;
  netTurnover: number | null;
};

export type PenaltyResult = {
  /** null: ceza var ama matrah henüz bilinmiyor (beyan bekleniyor). */
  amount: number | null;
  daysLate: number;
  /** Günlük yöntemlerde cezaya giren gün sayısı; tek seferlik yöntemlerde 1 veya 0. */
  chargedDays: number;
  base: number | null;
  capped: boolean;
  note: string;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Ceza oranı: %5, %0,1, %0,05 (gereksiz sıfır yok). */
export function formatRate(rate: number): string {
  return `%${(rate * 100).toLocaleString("tr-TR", { maximumFractionDigits: 3 })}`;
}

export function penaltyBase(basis: PenaltyBasis, i: PenaltyInput): number | null {
  switch (basis) {
    case "asgari_kira":
      return i.minRent;
    case "ciro_kirasi":
      return i.turnoverRent;
    case "asgari_ustu":
      return i.turnoverRent == null ? null : Math.max(0, i.turnoverRent - i.minRent);
    case "toplam_kira":
      return i.payableRent;
    case "net_ciro":
      return i.netTurnover;
  }
}

export function latePenalty(t: PenaltyTerms, i: PenaltyInput): PenaltyResult {
  const daysLate = Math.max(0, Math.floor(i.daysLate));
  const none = (note: string): PenaltyResult => ({ amount: 0, daysLate, chargedDays: 0, base: null, capped: false, note });
  if (t.method === "yok") return none("Sözleşmede geç beyan cezası yok");
  if (daysLate === 0) return none("Zamanında");
  if (daysLate <= t.graceDays) return none(`${t.graceDays} günlük hoşgörü süresi içinde`);

  const daily = t.method === "gunluk_oran" || t.method === "gunluk_sabit";
  const chargedDays = daily ? daysLate - t.graceDays : 1;
  let raw: number;
  let base: number | null = null;
  if (t.method === "sabit" || t.method === "gunluk_sabit") {
    raw = (t.amount ?? 0) * chargedDays;
  } else {
    base = penaltyBase(t.basis, i);
    if (base == null) return { amount: null, daysLate, chargedDays, base: null, capped: false, note: "Matrah beyan gelince hesaplanır" };
    raw = base * (t.rate ?? 0) * chargedDays;
  }
  const capped = t.cap != null && raw > t.cap;
  const amount = r2(capped ? t.cap! : raw);
  return { amount, daysLate, chargedDays, base, capped, note: capped ? "Üst sınır uygulandı" : daily ? `${chargedDays} gün` : "Tek sefer" };
}

/** Sözleşme maddesi gibi okunan kısa açıklama: "Asgari kiranın %5'i, tek sefer; 3 gün hoşgörü". */
export function describePenalty(t: PenaltyTerms): string {
  if (t.method === "yok") return "Yok";
  const parts: string[] = [];
  const basis = PENALTY_BASIS_LABELS[t.basis].toLocaleLowerCase("tr-TR");
  if (t.method === "oran") parts.push(`${basis} üzerinden ${formatRate(t.rate ?? 0)}, tek sefer`);
  if (t.method === "gunluk_oran") parts.push(`${basis} üzerinden gecikilen her gün için ${formatRate(t.rate ?? 0)}`);
  if (t.method === "sabit") parts.push(`${formatTL(t.amount ?? 0)}, tek sefer`);
  if (t.method === "gunluk_sabit") parts.push(`gecikilen her gün için ${formatTL(t.amount ?? 0)}`);
  if (t.graceDays > 0) parts.push(`${t.graceDays} gün hoşgörü`);
  if (t.cap != null) parts.push(`dönem başına en fazla ${formatTL(t.cap)}`);
  const s = parts.join("; ");
  return s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
}

/** Matrah ciroya bağlıysa beyan gelmeden tutar çıkmaz. */
export function needsTurnover(t: PenaltyTerms): boolean {
  return (t.method === "oran" || t.method === "gunluk_oran") && TURNOVER_BASED.includes(t.basis);
}

/** Gün farkı (YYYY-AA-GG). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
