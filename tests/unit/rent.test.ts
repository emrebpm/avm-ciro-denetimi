import { describe, expect, it } from "vitest";
import { breakpoint, calculateRent, contractTurnover, rentLoss, turnoverRent } from "@/domain/rent";

const flat = [{ from: 0, rate: 0.08 }];
const tiered = [
  { from: 0, rate: 0.06 },
  { from: 1_000_000, rate: 0.08 },
  { from: 2_000_000, rate: 0.1 },
];

describe("ciro kirası", () => {
  it("tek oranda ciro × oran hesaplar", () => {
    expect(turnoverRent(1_250_000, flat)).toBe(100_000);
  });

  it("kademeleri marjinal uygular", () => {
    // 1 mn × %6 + 1 mn × %8 + 0,5 mn × %10
    expect(turnoverRent(2_500_000, tiered)).toBe(60_000 + 80_000 + 50_000);
    expect(turnoverRent(800_000, tiered)).toBe(48_000);
  });

  it("yıllık hesapta kademe sınırlarını ölçekler", () => {
    expect(turnoverRent(12_000_000, tiered, 12)).toBe(12_000_000 * 0.06);
  });

  it("ilk kademe sıfırdan başlamazsa hata verir", () => {
    expect(() => turnoverRent(10, [{ from: 100, rate: 0.1 }])).toThrow();
  });

  it("ödenecek kira asgari kira ile ciro kirasının büyüğüdür", () => {
    const low = calculateRent(500_000, 60_000, flat);
    expect(low.payableRent).toBe(60_000);
    expect(low.additionalRent).toBe(0);
    const high = calculateRent(1_000_000, 60_000, flat);
    expect(high.turnoverRent).toBe(80_000);
    expect(high.payableRent).toBe(80_000);
    expect(high.additionalRent).toBe(20_000);
  });

  it("negatif ciroyu sıfır kabul eder", () => {
    expect(calculateRent(-5, 1000, flat).turnoverRent).toBe(0);
  });

  it("eşik cironun kirası asgari kiraya eşittir", () => {
    const z = breakpoint(60_000, flat);
    expect(z).toBe(750_000);
    const zt = breakpoint(100_000, tiered);
    expect(turnoverRent(zt, tiered)).toBeCloseTo(100_000, 2);
    expect(zt).toBe(1_500_000);
  });

  it("sözleşme tanımına göre iade ve indirimi matraha ekler", () => {
    const row = { net: 1000, refunds: 50, discounts: 20 };
    expect(contractTurnover(row, { iadeDusulur: true, indirimDusulur: true } as never)).toBe(1000);
    expect(contractTurnover(row, { iadeDusulur: false, indirimDusulur: true } as never)).toBe(1050);
    expect(contractTurnover(row, { iadeDusulur: false, indirimDusulur: false } as never)).toBe(1070);
  });

  it("kira kaybı eşiğin altında sıfır, üstünde marjinal kiradır", () => {
    expect(rentLoss(300_000, 100_000, 60_000, flat)).toBe(0);
    expect(rentLoss(900_000, 100_000, 60_000, flat)).toBe(8_000);
    expect(rentLoss(900_000, -5, 60_000, flat)).toBe(0);
  });
});
