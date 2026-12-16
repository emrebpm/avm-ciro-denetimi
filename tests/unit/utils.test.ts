import { describe, expect, it } from "vitest";
import { toId } from "@/lib/utils";
import { isoDate } from "@/domain/ingest/schemas";
import { formatCompact, formatPercent, formatTL, formatTaxId } from "@/lib/format";

describe("girdi doğrulama yardımcıları", () => {
  it("toId yalnız pozitif 32 bitlik tam sayıları kabul eder", () => {
    expect(toId("42")).toBe(42);
    expect(toId(7)).toBe(7);
    for (const bad of ["abc", "-1", "0", "1.5", "", " ", "99999999999", "1e3", null, undefined, NaN]) expect(toId(bad)).toBeNull();
  });

  it("isoDate var olmayan günü reddeder", () => {
    expect(isoDate.safeParse("2026-02-28").success).toBe(true);
    expect(isoDate.safeParse("2028-02-29").success).toBe(true);
    expect(isoDate.safeParse("2026-02-30").success).toBe(false);
    expect(isoDate.safeParse("2026-13-01").success).toBe(false);
    expect(isoDate.safeParse("15.12.2026").success).toBe(false);
  });
});

describe("Türkçe biçimlendirme", () => {
  it("para, yüzde ve kısa gösterim", () => {
    expect(formatTL(1234567)).toMatch(/^₺1\.234\.567$/);
    expect(formatPercent(0.059)).toBe("%5,9");
    expect(formatCompact(600_000_000)).toBe("600 mn");
    expect(formatTL(null)).toBe("—");
  });
});

describe("vergi kimliği gösterimi", () => {
  it("11 haneli numara TCKN olarak maskelenir, VKN açık kalır", () => {
    expect(formatTaxId("12345678901")).toBe("TCKN 123••••••01");
    expect(formatTaxId("1234567890")).toBe("VKN 1234567890");
  });
});
