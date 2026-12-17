import { describe, expect, it } from "vitest";
import { csvMatrix, identifyByHeader, identifyEvidenceSheet, parseEvidenceWorkbook } from "@/domain/import/evidence";

const Z_HEAD = ["ÖKC seri no", "İş günü", "Z no", "Kümülatif toplam", "KDV hariç toplam", "KDV toplam", "Kart toplam", "Nakit toplam", "Fiş adedi"];

describe("Z raporu ve POS gün sonu toplu aktarımı: okuma", () => {
  it("sayfa adını ve başlığı tanır", () => {
    expect(identifyEvidenceSheet("Z raporları")).toBe("z");
    expect(identifyEvidenceSheet("z raporu (kasım)")).toBe("z");
    expect(identifyEvidenceSheet("POS gün sonu")).toBe("pos");
    expect(identifyEvidenceSheet("Sayfa1")).toBeNull();
    expect(identifyByHeader([Z_HEAD])).toBe("z");
    expect(identifyByHeader([["Terminal no", "Tarih", "Kart toplam", "İşlem adedi"]])).toBe("pos");
    expect(identifyByHeader([["Ad", "Soyad"]])).toBeNull();
  });

  it("CSV ayırıcısını bulur, Türkçe tutar ve GG.AA.YYYY tarih okur", () => {
    const text = "\uFEFF" + [Z_HEAD.join(";"), "ji 2001 2345;15.11.2026;1452;48.250.310,40;41.230,50;4.123,05;38.900;6.453,55;212"].join("\r\n");
    const m = csvMatrix(text);
    expect(identifyByHeader(m)).toBe("z");
    const p = parseEvidenceWorkbook({ z: m });
    expect(p.issues).toEqual([]);
    expect(p.z).toHaveLength(1);
    expect(p.z[0]).toMatchObject({
      row: 2,
      input: { cihazSeriNo: "JI20012345", isGunu: "2026-11-15", zNo: 1452, kumulatifToplam: 48250310.4, kdvHaricToplam: 41230.5, kdvToplam: 4123.05, kartToplam: 38900, digerToplam: 0, iptalAdedi: 0, fisAdedi: 212 },
    });
  });

  it("Excel hücrelerini (tarih ve sayı) okur; eksik alan ve dosya içi tekrar satır hatası verir", () => {
    const d = new Date(Date.UTC(2026, 10, 14));
    const p = parseEvidenceWorkbook({
      z: [Z_HEAD, ["JI1", d, 10, 1000, 100, 10, 110, 0, 5], ["JI20012345", d, 11, 1000, 100, 10, 110, 0, 5], ["JI20012345", "15.11.2026", 11, 1110, 100, 10, 110, 0, 5], ["JI20012345", "16.11.2026", 12, 1220, "", 10, 110, 0, 5]],
      pos: [["Terminal no", "İş günü", "Kart toplam", "İşlem adedi"], ["TRM 001", d, "38.900,00", 175], ["TRM001", "14.11.2026", 1, 1]],
    });
    expect(p.sheets).toEqual([
      { id: "z", name: "Z raporları", rows: 4 },
      { id: "pos", name: "POS gün sonu", rows: 2 },
    ]);
    expect(p.z.map((r) => r.row)).toEqual([3]);
    expect(p.pos).toHaveLength(1);
    expect(p.pos[0].input).toMatchObject({ terminalId: "TRM001", isGunu: "2026-11-14", kartToplam: 38900, islemAdedi: 175, iadeToplam: 0 });
    const msgs = p.issues.map((i) => `${i.sheet}:${i.row}:${i.message}`);
    expect(msgs).toContain("Z raporları:2:ÖKC seri numarası gerekli");
    expect(msgs.some((m) => m.startsWith("Z raporları:4:") && m.includes("2. satırda") === false && m.includes("3. satırda"))).toBe(true);
    expect(msgs).toContain("Z raporları:5:KDV hariç toplam gerekli");
    expect(msgs.some((m) => m.startsWith("POS gün sonu:3:") && m.includes("2. satırda"))).toBe(true);
  });

  it("zorunlu sütun yoksa sayfa okunmaz; satır sınırı aşılırsa dosya reddedilir", () => {
    const p = parseEvidenceWorkbook({ pos: [["Terminal no", "İş günü"], ["T1", "01.11.2026"]] });
    expect(p.pos).toEqual([]);
    expect(p.issues[0].message).toMatch(/Eksik sütun: Kart toplam, İşlem adedi/);
    const big = parseEvidenceWorkbook({ z: Array.from({ length: 12 }, () => Z_HEAD) }, { rows: 10 });
    expect(big.issues[0].message).toMatch(/en fazla 10 satır/);
  });
});
