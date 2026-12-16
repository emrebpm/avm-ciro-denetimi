import { describe, expect, it } from "vitest";
import { checkZReport, type ZCheckInput } from "@/domain/ingest/z-check";

const base: ZCheckInput = { isGunu: "2026-12-10", zNo: 101, kumulatifToplam: 1_120_000, kdvHaricToplam: 100_000, kdvToplam: 20_000, kartToplam: 90_000, nakitToplam: 30_000, digerToplam: 0, fisAdedi: 120 };
const prev = { businessDate: "2026-12-09", zNo: 100, cumulative: 1_000_000 };

describe("Z raporu iç tutarlılığı", () => {
  it("tutarlı rapor geçer", () => {
    expect(checkZReport(base, prev)).toEqual([]);
  });
  it("KDV %20'yi aşamaz, kümülatif günün satışından küçük olamaz", () => {
    const r = checkZReport({ ...base, kdvToplam: 90_000, kumulatifToplam: 100, kartToplam: 190_000, nakitToplam: 0 }, null);
    expect(r.map((x) => x.field)).toEqual(expect.arrayContaining(["kdvToplam", "kumulatifToplam"]));
    expect(r.every((x) => !x.warning)).toBe(true);
  });
  it("ödeme kırılımı KDV dahil satışla uyuşmalı", () => {
    expect(checkZReport({ ...base, kartToplam: 50_000 }, prev).map((x) => x.field)).toContain("kartToplam");
  });
  it("Z no ve kümülatif geri gidemez", () => {
    const r = checkZReport({ ...base, zNo: 99, kumulatifToplam: 900_000 }, prev);
    expect(r.filter((x) => !x.warning).map((x) => x.field)).toEqual(expect.arrayContaining(["zNo", "kumulatifToplam"]));
  });
  it("ardışık Z'de kümülatif artış farkı engellenmez, uyarı olur (R05 bulgusu)", () => {
    const r = checkZReport({ ...base, kumulatifToplam: 1_300_000 }, prev);
    expect(r).toHaveLength(1);
    expect(r[0].warning).toBe(true);
  });
});
