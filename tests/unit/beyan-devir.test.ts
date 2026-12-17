/**
 * B10 · ay ortası sözleşme devrinde beyan: gün sayıları, kuruş hassasiyetinde bölme ve parçaların toplamı.
 * Kural (Emre, 17.12.2026): kiracı değişirse her kiracı kendi günlerini ayrı beyan eder; aynı kiracı yenilerse tek beyan
 * sözleşmelere gün oranıyla bölünür.
 */
import { describe, expect, it } from "vitest";
import { allocate, leaseDays, overlapDays, splitDeclaration, splitNote, sumDeclarations } from "@/domain/declaration-split";

describe("B10 · devir ayında beyanın bölünmesi", () => {
  it("kesişen gün sayısı iki ucu da sayar, kesişme yoksa 0", () => {
    expect(overlapDays("2026-01-01", "2026-03-15", "2026-03-01", "2026-03-31")).toBe(15);
    expect(overlapDays("2026-03-16", "2027-12-31", "2026-03-01", "2026-03-31")).toBe(16);
    expect(overlapDays("2026-04-01", "2027-12-31", "2026-03-01", "2026-03-31")).toBe(0);
    expect(overlapDays("2026-03-31", "2026-03-31", "2026-03-01", "2026-03-31")).toBe(1);
  });

  it("sözleşmeler en çok gün kapsayan önce sıralanır, eşitlikte sonra başlayan önce gelir", () => {
    const r = leaseDays(
      [
        { leaseId: 1, start: "2025-01-01", end: "2026-03-15" },
        { leaseId: 2, start: "2026-03-16", end: "2027-12-31" },
        { leaseId: 3, start: "2027-01-01", end: "2027-12-31" },
      ],
      "2026-03-01",
      "2026-03-31",
    );
    expect(r.map((x) => [x.leaseId, x.days])).toEqual([[2, 16], [1, 15]]);
    const tie = leaseDays([{ leaseId: 7, start: "2026-02-01", end: "2026-02-14" }, { leaseId: 8, start: "2026-02-15", end: "2026-12-31" }], "2026-02-01", "2026-02-28");
    expect(tie.map((x) => x.leaseId)).toEqual([8, 7]);
  });

  it("tutar kuruş hassasiyetinde bölünür ve parçaların toplamı tam olarak tutardır", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
    expect(allocate(310_000, [15, 16])).toEqual([150_000, 160_000]);
    const odd = allocate(1234.57, [15, 16]);
    expect(Math.round(odd.reduce((s, x) => s + x, 0) * 100)).toBe(123457);
    expect(allocate(-50.01, [1, 1])).toEqual([-25.01, -25]);
    expect(allocate(7, [15, 16], 1)).toEqual([3, 4]);
    expect(allocate(5, [0, 0])).toEqual([5, 0]);
  });

  it("tek beyan her alanıyla bölünür; parçaların toplamı kiracının beyanına eşittir", () => {
    const v = { gross: 341_000.01, refunds: 1_000, discounts: 0.03, net: 339_999.98, vat: 68_000, cash: 120_000.5, card: 287_999.49, other: 0, receiptCount: 3_101 };
    const parts = splitDeclaration(v, [{ leaseId: 2, days: 16 }, { leaseId: 1, days: 15 }]);
    expect(parts.map((p) => p.leaseId)).toEqual([2, 1]);
    expect(sumDeclarations(parts)).toEqual(v);
    expect(parts[0].net).toBeGreaterThan(parts[1].net);
    expect(parts[0].receiptCount + parts[1].receiptCount).toBe(3_101);
    expect(splitNote([{ leaseId: 2, days: 16 }, { leaseId: 1, days: 15 }])).toBe("Tek beyan 2 sözleşmeye gün oranıyla bölündü (#2: 16 gün, #1: 15 gün).");
  });
});
