import { describe, expect, it } from "vitest";
import { daysBetween, describePenalty, latePenalty, needsTurnover, termsOf, type PenaltyTerms } from "@/domain/penalty";

const base: PenaltyTerms = { method: "oran", basis: "asgari_kira", rate: 0.05, amount: null, graceDays: 0, cap: null };
const input = { daysLate: 4, minRent: 100_000, turnoverRent: 160_000, payableRent: 160_000, netTurnover: 2_000_000 };

describe("geç beyan cezası", () => {
  it("zamanında beyanda ve ceza maddesi yoksa sıfır", () => {
    expect(latePenalty(base, { ...input, daysLate: 0 }).amount).toBe(0);
    expect(latePenalty(base, { ...input, daysLate: -3 }).amount).toBe(0);
    expect(latePenalty({ ...base, method: "yok" }, input).amount).toBe(0);
  });

  it("matraha göre tek seferlik yüzde", () => {
    expect(latePenalty(base, input).amount).toBe(5_000); // asgari kiranın %5'i
    expect(latePenalty({ ...base, basis: "ciro_kirasi", rate: 0.1 }, input).amount).toBe(16_000);
    expect(latePenalty({ ...base, basis: "asgari_ustu" }, input).amount).toBe(3_000); // (160 − 100) bin × %5
    expect(latePenalty({ ...base, basis: "toplam_kira" }, input).amount).toBe(8_000);
    expect(latePenalty({ ...base, basis: "net_ciro", rate: 0.001 }, input).amount).toBe(2_000);
  });

  it("günlük yöntemlerde gün sayısı hoşgörüden sonra başlar", () => {
    const daily = { ...base, method: "gunluk_oran" as const, basis: "toplam_kira" as const, rate: 0.001, graceDays: 2 };
    const r = latePenalty(daily, { ...input, daysLate: 7 });
    expect(r.chargedDays).toBe(5);
    expect(r.amount).toBe(800); // 160.000 × binde 1 × 5 gün
    expect(latePenalty(daily, { ...input, daysLate: 2 }).amount).toBe(0); // hoşgörü içinde
    expect(latePenalty({ ...base, method: "gunluk_sabit", amount: 750 }, { ...input, daysLate: 6 }).amount).toBe(4_500);
  });

  it("sabit tutar ve üst sınır", () => {
    expect(latePenalty({ ...base, method: "sabit", amount: 5_000, graceDays: 3 }, { ...input, daysLate: 3 }).amount).toBe(0);
    expect(latePenalty({ ...base, method: "sabit", amount: 5_000, graceDays: 3 }, { ...input, daysLate: 4 }).amount).toBe(5_000);
    const capped = latePenalty({ ...base, method: "gunluk_sabit", amount: 750, cap: 15_000 }, { ...input, daysLate: 30 });
    expect(capped.amount).toBe(15_000);
    expect(capped.capped).toBe(true);
  });

  it("ciroya bağlı matrah beyan gelmeden hesaplanmaz, asgari kira hesaplanır", () => {
    const missing = { ...input, turnoverRent: null, payableRent: null, netTurnover: null };
    expect(latePenalty({ ...base, basis: "ciro_kirasi" }, missing).amount).toBeNull();
    expect(latePenalty(base, missing).amount).toBe(5_000);
    expect(needsTurnover({ ...base, basis: "toplam_kira" })).toBe(true);
    expect(needsTurnover({ ...base, method: "sabit" })).toBe(false);
  });

  it("açıklama ve veritabanı satırı", () => {
    expect(describePenalty(base)).toBe("Asgari (sabit) kira üzerinden %5, tek sefer");
    expect(describePenalty({ ...base, method: "gunluk_oran", basis: "toplam_kira", rate: 0.001, graceDays: 2 })).toBe("Ödenecek toplam kira üzerinden gecikilen her gün için %0,1; 2 gün hoşgörü");
    expect(termsOf({ pen_method: "bilinmeyen", pen_basis: "x", pen_rate: null, pen_amount: null, pen_grace: null, pen_cap: null }).method).toBe("yok");
    expect(daysBetween("2026-12-10", "2026-12-16")).toBe(6);
  });
});
