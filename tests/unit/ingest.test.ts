import { describe, expect, it } from "vitest";
import { declarationSchema, EXCEL_COLUMNS, parsePeriodStart, parsePeriodType, validateRows, zReportSchema } from "@/domain/ingest/schemas";
import { isLateSubmission } from "@/server/services/ingest";
import { parseAmount } from "@/lib/number";

const ok = {
  birimKodu: "Z-014",
  donemTuru: "aylik",
  donem: "2026-11",
  brut: "3.375.000,00",
  iade: "75.000",
  indirim: 0,
  net: 3300000,
  kdv: 660000,
  nakit: 360000,
  kart: 3600000,
  diger: 0,
  fisAdedi: 9300,
};

describe("dönem beyanı doğrulaması", () => {
  it("Türkçe para biçimini ve dönemi çözer", () => {
    const p = declarationSchema.parse(ok);
    expect(p.brut).toBe(3375000);
    expect(p.iade).toBe(75000);
    expect(p.donem).toBe("2026-11-01");
    expect(p.donemTuru).toBe("aylik");
  });

  it("dönem türü verilmezse aylık sayılır; Türkçe adları tanır", () => {
    const { donemTuru: _omit, ...rest } = ok;
    void _omit;
    expect(declarationSchema.parse(rest).donemTuru).toBe("aylik");
    expect(parsePeriodType("3 aylık")).toBe("uc_aylik");
    expect(parsePeriodType("Çeyreklik")).toBe("uc_aylik");
    expect(parsePeriodType("YILLIK")).toBe("yillik");
  });

  it("dönem biçimlerini çözer, geçersiz ayı reddeder", () => {
    expect(parsePeriodStart("11.2026")).toBe("2026-11-01");
    expect(parsePeriodStart("2026-07-01")).toBe("2026-07-01");
    expect(parsePeriodStart("2025")).toBe("2025-01-01");
    expect(parsePeriodStart("2026-13")).toBeUndefined();
    expect(declarationSchema.safeParse({ ...ok, donem: "2026-13" }).success).toBe(false);
  });

  it("3 aylık beyan çeyreğin ilk ayıyla, yıllık beyan Ocak ile başlamalı", () => {
    expect(declarationSchema.safeParse({ ...ok, donemTuru: "uc_aylik", donem: "2026-07" }).success).toBe(true);
    const r = declarationSchema.safeParse({ ...ok, donemTuru: "uc_aylik", donem: "2026-08" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path[0]).toBe("donem");
    expect(declarationSchema.safeParse({ ...ok, donemTuru: "yillik", donem: "2025" }).success).toBe(true);
    expect(declarationSchema.safeParse({ ...ok, donemTuru: "yillik", donem: "2025-03" }).success).toBe(false);
  });

  it("brüt − iade − indirim net ciroya eşit olmalı", () => {
    const r = declarationSchema.safeParse({ ...ok, net: 3000000 });
    expect(r.success).toBe(false);
    expect(r.error?.issues.some((i) => i.path[0] === "net")).toBe(true);
  });

  it("tahsilat toplamı net + KDV ile uyuşmalı (%1 tolerans)", () => {
    expect(declarationSchema.safeParse({ ...ok, kart: 3590000 }).success).toBe(true);
    const r = declarationSchema.safeParse({ ...ok, kart: 3000000 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path[0]).toBe("kart");
  });

  it("satış varken fiş adedi sıfır olamaz, KDV oranı sınırlıdır", () => {
    expect(declarationSchema.safeParse({ ...ok, fisAdedi: 0 }).success).toBe(false);
    expect(declarationSchema.safeParse({ ...ok, kdv: 900000, kart: 3840000 }).success).toBe(false);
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
      row({ ...ok, donemTuru: "3 aylık", donem: "07.2026" }),
      row({ ...ok, donem: "2026-10", net: 1 }),
      [],
      row(ok),
      row({ ...ok, donem: new Date("2026-09-01T00:00:00Z") }),
    ]);
    expect(res.valid.map((v) => `${v.donemTuru}|${v.donem}`)).toEqual(["aylik|2026-11-01", "uc_aylik|2026-07-01", "aylik|2026-09-01"]);
    expect([...new Set(res.errors.map((e) => e.row))]).toEqual([4, 6]);
    expect(res.errors.find((e) => e.row === 4)?.field).toBe("net");
    expect(res.errors.find((e) => e.row === 6)?.message).toMatch(/birden fazla/);
  });

  it("zorunlu sütun eksikse dosyayı reddeder", () => {
    const res = validateRows(["Birim kodu", "Dönem türü"], []);
    expect(res.valid).toHaveLength(0);
    expect(res.errors[0].message).toMatch(/Eksik sütun/);
  });

  it("başlıkları büyük/küçük harf ve noktalamadan bağımsız eşler", () => {
    const res = validateRows(header.map((h) => h.toLocaleUpperCase("tr-TR") + " "), [row(ok)]);
    expect(res.valid).toHaveLength(1);
  });
});

describe("geç beyan", () => {
  it("aylık beyan izleyen ayın sözleşmedeki gününün sonuna kadar zamanında sayılır (İstanbul saati)", () => {
    expect(isLateSubmission("aylik", "2026-11-01", 10, new Date("2026-12-10T20:59:00Z"))).toBe(false); // 10.12 23:59 TRT
    expect(isLateSubmission("aylik", "2026-11-01", 10, new Date("2026-12-10T21:01:00Z"))).toBe(true); // 11.12 00:01 TRT
  });

  it("3 aylık beyan izleyen ay sonuna, yıllık beyan 30 Nisan'a kadar", () => {
    expect(isLateSubmission("uc_aylik", "2026-07-01", 10, new Date("2026-10-31T12:00:00Z"))).toBe(false);
    expect(isLateSubmission("uc_aylik", "2026-07-01", 10, new Date("2026-11-01T12:00:00Z"))).toBe(true);
    expect(isLateSubmission("yillik", "2025-01-01", 10, new Date("2026-04-30T12:00:00Z"))).toBe(false);
    expect(isLateSubmission("yillik", "2025-01-01", 10, new Date("2026-05-01T12:00:00Z"))).toBe(true);
  });
});

describe("tutar okuma ve boş alanlar", () => {
  it("Türkçe ve düz yazımı okur, belirsiz yazımı reddeder", () => {
    expect(parseAmount("1.250.000,50")).toBe(1250000.5);
    expect(parseAmount("12.500")).toBe(12500);
    expect(parseAmount("14841794.5")).toBe(14841794.5);
    expect(parseAmount("₺ 1.200")).toBe(1200);
    expect(parseAmount("12,500.50")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("boş isteğe bağlı alan 0, boş zorunlu alan 'gerekli' hatası olur", () => {
    const p = declarationSchema.parse({ ...ok, iade: "", indirim: "", nakit: "", diger: "", brut: "3.300.000", kart: "3.960.000" });
    expect(p.iade).toBe(0);
    expect(p.nakit).toBe(0);
    const bad = declarationSchema.safeParse({ birimKodu: "Z-014", donem: "2026-11", brut: "", net: "", kdv: "", fisAdedi: "" });
    expect(bad.success).toBe(false);
    const msgs = bad.success ? [] : bad.error.issues.map((i) => i.message);
    expect(msgs).toContain("Brüt satış gerekli");
    expect(msgs).toContain("Fiş adedi gerekli");
  });

  it("negatif ve kesirli fiş adedini reddeder", () => {
    expect(declarationSchema.safeParse({ ...ok, fisAdedi: "-5" }).success).toBe(false);
    expect(declarationSchema.safeParse({ ...ok, fisAdedi: "10,5" }).success).toBe(false);
    expect(declarationSchema.safeParse({ ...ok, nakit: "-1" }).success).toBe(false);
  });
});
