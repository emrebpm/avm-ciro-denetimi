import { describe, expect, it } from "vitest";
import { addMonths, dayOfWeek, eachMonth, isoWeek, lastYearAligned, monthEnd, periodFromKey, periodOf, shiftPeriod } from "@/lib/dates";

describe("tarih ve dönem hesapları", () => {
  it("haftanın günü pazartesiden başlar", () => {
    expect(dayOfWeek("2026-12-14")).toBe(0); // Pazartesi
    expect(dayOfWeek("2026-12-20")).toBe(6); // Pazar
  });

  it("ay sonu ve ay ekleme artık yılı bilir", () => {
    expect(monthEnd("2028-02-10")).toBe("2028-02-29");
    expect(monthEnd("2026-02-01")).toBe("2026-02-28");
    expect(addMonths("2026-11-01", 3)).toBe("2027-02-01");
    expect(eachMonth("2026-10-01", "2026-12-31")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
  });

  it("ISO hafta numarası yıl sınırında doğru", () => {
    expect(isoWeek("2026-01-01")).toEqual({ year: 2026, week: 1 });
    expect(isoWeek("2027-01-01")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2026-12-16")).toEqual({ year: 2026, week: 51 });
  });

  it("dönemler günlükten yıllığa türetilir", () => {
    expect(periodOf("ay", "2026-11-17")).toMatchObject({ key: "2026-11", from: "2026-11-01", to: "2026-11-30", label: "Kasım 2026" });
    expect(periodOf("ceyrek", "2026-11-17")).toMatchObject({ key: "2026-C4", from: "2026-10-01", to: "2026-12-31" });
    expect(periodOf("hafta", "2026-12-16")).toMatchObject({ key: "2026-H51", from: "2026-12-14", to: "2026-12-20" });
    expect(periodOf("yil", "2026-05-05")).toMatchObject({ from: "2026-01-01", to: "2026-12-31" });
  });

  it("anahtardan dönem ve kaydırma tutarlı", () => {
    for (const [g, d] of [["hafta", "2026-03-11"], ["ay", "2026-03-11"], ["ceyrek", "2026-03-11"], ["yil", "2026-03-11"]] as const) {
      const p = periodOf(g, d);
      expect(periodFromKey(g, p.key)).toEqual(p);
      expect(shiftPeriod(shiftPeriod(p, -1), 1)).toEqual(p);
    }
  });

  it("geçen yıl karşılaştırması haftanın gününü korur", () => {
    const ly = lastYearAligned("2026-12-01", "2026-12-15");
    expect(ly).toEqual({ from: "2025-12-02", to: "2025-12-16" });
    expect(dayOfWeek(ly.from)).toBe(dayOfWeek("2026-12-01"));
  });
});
