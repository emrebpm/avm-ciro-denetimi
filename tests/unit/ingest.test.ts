import { describe, expect, it } from "vitest";
import { dailySalesSchema, EXCEL_COLUMNS, validateRows, zReportSchema } from "@/domain/ingest/schemas";
import { isLateSubmission } from "@/server/services/ingest";

const ok = {
  birimKodu: "Z-014",
  isGunu: "2026-12-15",
  brut: "112.500,00",
  iade: "2.500",
  indirim: 0,
  net: 110000,
  kdv: 22000,
  nakit: 12000,
  kart: 120000,
  diger: 0,
  fisAdedi: 310,
};

describe("günlük beyan doğrulaması", () => {
  it("Türkçe para biçimini çözer", () => {
    const p = dailySalesSchema.parse(ok);
    expect(p.brut).toBe(112500);
    expect(p.iade).toBe(2500);
  });

  it("brüt − iade − indirim net ciroya eşit olmalı", () => {
    const r = dailySalesSchema.safeParse({ ...ok, net: 100000 });
    expect(r.success).toBe(false);
    expect(r.error?.issues.some((i) => i.path[0] === "net")).toBe(true);
  });

  it("tahsilat toplamı net + KDV ile uyuşmalı (%1 tolerans)", () => {
    expect(dailySalesSchema.safeParse({ ...ok, kart: 119500 }).success).toBe(true);
    const r = dailySalesSchema.safeParse({ ...ok, kart: 100000 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path[0]).toBe("kart");
  });

  it("satış varken fiş adedi sıfır olamaz, KDV oranı sınırlıdır", () => {
    expect(dailySalesSchema.safeParse({ ...ok, fisAdedi: 0 }).success).toBe(false);
    expect(dailySalesSchema.safeParse({ ...ok, kdv: 30000, kart: 128000 }).success).toBe(false);
  });

  it("Z raporu şeması negatif tutarı reddeder", () => {
    const z = { cihazSeriNo: "YNDEF0001", isGunu: "2026-12-15", zNo: 412, kumulatifToplam: 1, kdvHaricToplam: -1, kdvToplam: 0, fisAdedi: 1 };
    expect(zReportSchema.safeParse(z).success).toBe(false);
  });
});

describe("Excel satır doğrulaması", () => {
  const header = EXCEL_COLUMNS.map((c) => c.header);
  const row = (o: Record<string, unknown>) => EXCEL_COLUMNS.map((c) => o[c.key] ?? null);

  it("geçerli satırları alır, hatalıları satır numarasıyla bildirir", () => {
    const res = validateRows(header, [
      row(ok),
      row({ ...ok, isGunu: "16.12.2026" }),
      row({ ...ok, isGunu: "2026-12-17", net: 1 }),
      [],
      row(ok),
    ]);
    expect(res.valid.map((v) => v.isGunu)).toEqual(["2026-12-15", "2026-12-16"]);
    expect([...new Set(res.errors.map((e) => e.row))]).toEqual([4, 6]);
    expect(res.errors.find((e) => e.row === 4)?.field).toBe("net");
    expect(res.errors.find((e) => e.row === 6)?.message).toMatch(/birden fazla/);
  });

  it("zorunlu sütun eksikse dosyayı reddeder", () => {
    const res = validateRows(["Birim kodu", "İş günü"], []);
    expect(res.valid).toHaveLength(0);
    expect(res.errors[0].message).toMatch(/Eksik sütun/);
  });

  it("başlıkları büyük/küçük harf ve noktalamadan bağımsız eşler", () => {
    const res = validateRows(header.map((h) => h.toLocaleUpperCase("tr-TR") + " "), [row(ok)]);
    expect(res.valid).toHaveLength(1);
  });
});

describe("geç beyan", () => {
  it("ertesi gün sözleşme saatine kadar zamanında sayılır (İstanbul saati)", () => {
    expect(isLateSubmission("2026-12-15", 12, new Date("2026-12-16T08:59:00Z"))).toBe(false); // 11:59 TRT
    expect(isLateSubmission("2026-12-15", 12, new Date("2026-12-16T09:01:00Z"))).toBe(true); // 12:01 TRT
  });
});
