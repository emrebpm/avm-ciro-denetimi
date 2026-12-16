import { describe, expect, it } from "vitest";
import { identifySheet, norm, parseDate, parseFloor, parseLocation, parseRate, parseTaxNo, parseWorkbook, tiersOf } from "@/domain/import/sheets";

describe("veri aktarımı: hücre okuyucular", () => {
  it("Türkçe harfleri katlayarak anahtar üretir", () => {
    expect(norm("Ana giriş")).toBe("anagiris");
    expect(norm("İSTANBUL")).toBe("istanbul");
    expect(norm("Kiralanabilir alan (m²)")).toBe("kiralanabiliralanm");
  });

  it("sayfa adlarını tanır", () => {
    expect(identifySheet("AVM'ler")).toBe("avm");
    expect(identifySheet("Mağazalar")).toBe("birim");
    expect(identifySheet("Birimler (2026)")).toBe("birim");
    expect(identifySheet("Kira sözleşmeleri")).toBe("sozlesme");
    expect(identifySheet("Beyanlar")).toBe("beyan");
    expect(identifySheet("Açıklama")).toBeNull();
  });

  it("tarihleri okur", () => {
    expect(parseDate("01.03.2024")).toBe("2024-03-01");
    expect(parseDate("1/3/2024")).toBe("2024-03-01");
    expect(parseDate("2024-03-01")).toBe("2024-03-01");
    expect(parseDate(new Date(Date.UTC(2024, 2, 1)))).toBe("2024-03-01");
    expect(parseDate(45352)).toBe("2024-03-01"); // Excel seri numarası
    expect(parseDate("31.02.2024")).toBeUndefined();
    expect(parseDate("")).toBeUndefined();
  });

  it("oranı yüzde ya da kesir olarak okur", () => {
    expect(parseRate(8)).toBeCloseTo(0.08);
    expect(parseRate("8,5")).toBeCloseTo(0.085);
    expect(parseRate("%12")).toBeCloseTo(0.12);
    expect(parseRate(0.05)).toBeCloseTo(0.05);
    expect(parseRate("abc")).toBeNaN();
    expect(parseRate(null)).toBeUndefined();
  });

  it("vergi numarası, kat ve konum", () => {
    expect(parseTaxNo(123456789)).toBe("0123456789");
    expect(parseTaxNo("123 456 78 90")).toBe("1234567890");
    expect(parseFloor("Zemin")).toBe(0);
    expect(parseFloor("B1")).toBe(-1);
    expect(parseFloor("2. kat")).toBe(2);
    expect(parseFloor("-1")).toBe(-1);
    expect(parseFloor("üst kat")).toBeNaN();
    expect(parseLocation("Çapa mağaza")).toBe("capa");
    expect(parseLocation("Yemek katı")).toBe("food_court");
    expect(parseLocation(null)).toBe("standart");
    expect(parseLocation("bilinmiyor")).toBeUndefined();
  });
});

describe("veri aktarımı: çalışma kitabı", () => {
  it("geçerli satırları okur, hatalıları satır numarasıyla bildirir", () => {
    const p = parseWorkbook({
      birim: [
        ["AVM kodu", "Birim kodu", "Kat", "Net alan (m²)", "Brüt alan (m²)", "Konum"],
        ["ank", "Z-101", "Zemin", 240, 265, "Ana giriş"],
        [null, "Z-102", 0, 120, null, null],
        ["ANK", "Z-103", "üst", 100, 90, "Standart"],
        ["ANK", "z-101", 1, 50, null, null],
      ],
      kiraci: [
        ["Vergi no", "Ticari unvan", "Vergi dairesi"],
        [123456789, "Deneme A.Ş.", "Kavaklıdere"],
        ["12345678901", "Ali Veli", "Çankaya"],
        ["12", "Kısa", "Çankaya"],
      ],
    });
    expect(p.units.map((u) => [u.birimKodu, u.avmKodu, u.kat, u.konum, u.brutM2])).toEqual([
      ["Z-101", "ANK", 0, "ana_giris", 265],
      ["Z-102", undefined, 0, "standart", undefined],
    ]);
    expect(p.tenants.map((t) => [t.vergiNo, t.tur])).toEqual([
      ["0123456789", "tuzel_kisi"],
      ["12345678901", "sahis_sirketi"],
    ]);
    const msgs = p.issues.map((i) => `${i.sheet}:${i.row}:${i.message}`);
    expect(msgs.some((m) => m.startsWith("Mağazalar:4:") && m.includes("Kat"))).toBe(true);
    expect(msgs.some((m) => m.startsWith("Mağazalar:5:") && m.includes("2. satırda da var"))).toBe(true);
    expect(msgs.some((m) => m.startsWith("Kiracılar:4:") && m.includes("10 (VKN)"))).toBe(true);
  });

  it("eksik zorunlu sütunu bildirir", () => {
    const p = parseWorkbook({ kiraci: [["Vergi no", "Ticari unvan"], ["1234567890", "X A.Ş."]] });
    expect(p.tenants).toHaveLength(0);
    expect(p.issues[0].message).toContain("Vergi dairesi");
  });

  it("sözleşmede varsayılanları ve kademeleri uygular", () => {
    const p = parseWorkbook({
      sozlesme: [
        ["Sözleşme no", "Birim kodu", "Kiracı vergi no", "Marka", "Kategori", "Başlangıç", "Bitiş", "Asgari kira (aylık, TL)", "Ciro kirası oranı (%)", "2. kademe eşiği (aylık ciro, TL)", "2. kademe oranı (%)", "Mutabakat"],
        ["S-1", "Z-101", "1234567890", "Marka", "Giyim", "01.03.2024", "28.02.2029", "150.000", 8, 2000000, 10, "Yıllık"],
        ["S-2", "Z-102", "1234567890", "Marka", "Giyim", "01.03.2024", "01.01.2024", 1000, 8, 2000000, null, null],
      ],
    });
    expect(p.leases).toHaveLength(1);
    const l = p.leases[0];
    expect(l).toMatchObject({ asgariKira: 150000, mutabakat: "yillik", beyanGunu: 10, iadeDusulur: true, onlineSatisDahil: false, denetimHakki: true });
    expect(tiersOf(l)).toEqual([
      { from: 0, rate: 0.08 },
      { from: 2000000, rate: 0.1 },
    ]);
    const msgs = p.issues.map((i) => i.message);
    expect(msgs).toContain("Bitiş tarihi başlangıçtan sonra olmalı");
  });

  it("beyan satırlarını portal kurallarıyla doğrular", () => {
    const head = ["AVM kodu", "Birim kodu", "Dönem türü", "Dönem", "Brüt satış (KDV hariç)", "İade", "İndirim", "Net ciro (KDV hariç)", "KDV", "Nakit tahsilat", "Kart tahsilat", "Diğer tahsilat", "Fiş adedi"];
    const p = parseWorkbook({
      beyan: [head, ["ANK", "Z-101", "Aylık", "2026-10", 1050, 50, 0, 1000, 100, 100, 1000, 0, 10], ["ANK", "Z-101", "Aylık", "2026-11", 1000, 0, 0, 900, 90, 0, 0, 0, 3], ["ANK", "Z-101", "aylık", "10.2026", 1000, 0, 0, 1000, 100, 0, 0, 0, 3]],
    });
    expect(p.declarations).toHaveLength(1);
    expect(p.declarations[0]).toMatchObject({ avmKodu: "ANK", donem: "2026-10-01", net: 1000 });
    expect(p.issues.map((i) => i.row)).toEqual([3, 4]);
  });
});
