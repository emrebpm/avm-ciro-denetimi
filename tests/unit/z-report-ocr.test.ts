import { describe, expect, it } from "vitest";
import { matchSerial, moneyText, normalizeZRead, simulateZRead, type ZRead } from "@/domain/ocr/z-report";
import { parseAmount } from "@/lib/number";
import { zReportSchema } from "@/domain/ingest/schemas";

const base: ZRead = {
  z_raporu_mu: true,
  cihaz_seri_no: "FT 40012345",
  tarih: "2026-12-15",
  z_no: 412,
  fis_adedi: 96,
  kumulatif_toplam: 1_250_400.5,
  toplam_kdv_dahil: 36_000,
  kdv_haric_toplam: 30_000,
  kdv_toplam: 6_000,
  nakit: 8_000,
  kart: 27_500,
  diger: 500,
  iade: 120,
  iptal_adedi: 1,
  not: null,
};
const ctx = { serials: ["FT40012345", "JH0201234567"], today: "2026-12-16" };

describe("Z raporu fotoğraf okuma denetimi", () => {
  it("tutarlı raporda uyarı vermez ve formu doldurur", () => {
    const r = normalizeZRead(base, ctx);
    expect(r.isZReport).toBe(true);
    expect(r.warnings).toEqual([]);
    expect(r.values).toMatchObject({ cihazSeriNo: "FT40012345", isGunu: "2026-12-15", zNo: "412", kdvHaricToplam: "30.000,00", kumulatifToplam: "1.250.400,50" });
  });

  it("form değerleri kayıt şemasından geçer", () => {
    const r = normalizeZRead(base, ctx);
    const p = zReportSchema.safeParse(r.values);
    expect(p.success).toBe(true);
    if (p.success) expect(p.data.kumulatifToplam).toBe(1_250_400.5);
  });

  it("ödeme toplamı satıştan farklıysa uyarır", () => {
    const r = normalizeZRead({ ...base, kart: 26_000 }, ctx);
    expect(r.warnings.map((w) => w.text)).toContain("Nakit + kart + diğer ({a}) KDV dahil satıştan ({b}) {d} farklı.");
  });

  it("okunamayan zorunlu alanları listeler, KDV hariç toplamı türetir", () => {
    const r = normalizeZRead({ ...base, z_no: null, kdv_haric_toplam: null }, ctx);
    expect(r.values.kdvHaricToplam).toBe("30.000,00");
    expect(r.warnings[0]).toEqual({ text: "Okunamadı, elle girin: {f}", vars: { f: "Z no" } });
  });

  it("gelecek tarihi forma yazmaz, GG.AA.YYYY tarihi çevirir", () => {
    expect(normalizeZRead({ ...base, tarih: "2026-12-20" }, ctx).values.isGunu).toBeUndefined();
    expect(normalizeZRead({ ...base, tarih: "15.12.2026" }, ctx).values.isGunu).toBe("2026-12-15");
  });

  it("cihaz eşleşmesi: tam, rakam kuyruğu, eşleşmeyen", () => {
    expect(matchSerial("ft 4001-2345", ctx.serials)).toBe("FT40012345");
    expect(matchSerial("0201234567", ctx.serials)).toBe("JH0201234567");
    expect(matchSerial("ZZ999", ctx.serials)).toBeNull();
    const r = normalizeZRead({ ...base, cihaz_seri_no: "AB 77777777" }, ctx);
    expect(r.values.cihazSeriNo).toBeUndefined();
    expect(r.warnings[0].text).toContain("eşleşmedi");
  });

  it("cihazın önceki raporuyla sırayı denetler", () => {
    const same = normalizeZRead(base, { ...ctx, previous: { zNo: 412, date: "2026-12-14", cumulative: 1_214_400 } });
    expect(same.warnings.map((w) => w.text)).toContain("Z no {z} bu cihaz için zaten kayıtlı.");
    const gap = normalizeZRead(base, { ...ctx, previous: { zNo: 405, date: "2026-12-14", cumulative: 1_000_000 } });
    expect(gap.warnings.map((w) => w.text)).toContain("Son kayıtlı Z no {p}; arada {n} rapor eksik görünüyor.");
    const back = normalizeZRead(base, { ...ctx, previous: { zNo: 411, date: "2026-12-14", cumulative: 2_000_000 } });
    expect(back.warnings.map((w) => w.text)).toContain("Kümülatif toplam, cihazın önceki raporundakinden ({b}) küçük.");
  });

  it("Z raporu olmayan fotoğrafı reddeder", () => {
    const r = normalizeZRead({ ...base, z_raporu_mu: false }, ctx);
    expect(r.isZReport).toBe(false);
    expect(r.values).toEqual({});
  });

  it("demo benzetimi sıradaki tutarlı raporu üretir", () => {
    let i = 0;
    const rnd = () => [0.5, 0.3, 0.9, 0.1, 0.6, 0.2][i++ % 6];
    const last = { zNo: 411, date: "2026-12-14", cumulative: 1_214_400, net: 30_000, vat: 6_000, receipts: 90, serial: "FT40012345" };
    const read = simulateZRead(last, { today: "2026-12-16", serial: "FT40012345" }, rnd);
    expect(read.z_no).toBe(412);
    expect(read.tarih).toBe("2026-12-15");
    const r = normalizeZRead(read, { ...ctx, previous: { zNo: 411, date: "2026-12-14", cumulative: 1_214_400 } });
    expect(r.warnings).toEqual([]);
    expect(zReportSchema.safeParse(r.values).success).toBe(true);
    // Boş veritabanı (pilot): önceki rapor yoksa da çalışır.
    expect(simulateZRead(null, { today: "2026-12-16", serial: "FT40012345" }, rnd).z_no).toBe(1);
  });

  it("tutar metni Türkçe okuyucuyla aynı sayıya döner", () => {
    for (const n of [0, 5.5, 999.99, 1234.5, 1_000_000, 98_765_432.1]) expect(parseAmount(moneyText(n))).toBe(n);
  });
});
