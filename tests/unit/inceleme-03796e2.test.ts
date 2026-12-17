/**
 * 03796e2 GPT kod incelemesi (17.12.2026) kabul testleri, veritabanı gerektirmeyenler.
 * K03 ayrı faturalar, K04 döviz, K08 dönüş adresi, K09 yükleme sınırı, K10 Türkçe kodlama, K12 açılış sayfası SSS bağlantıları.
 * Veritabanı senaryoları (K01, K05, K06, K07, K11) tests/integration/inceleme-03796e2.test.ts içinde.
 */
import { describe, expect, it } from "vitest";
import { safeReturnPath } from "@/lib/auth/return-path";
import { parseBankCsv, parseBankFile, parseMt940, statementSummary } from "@/domain/reconciliation/bank";
import { normalizeDocumentNo, type AuditDoc } from "@/domain/reconciliation/documents";
import { recalculate, selectMonthDocs } from "@/domain/reconciliation/recalc";
import { decodeTurkishText, TextEncodingError } from "@/lib/text-decode";
import { BANK_UPLOAD_LIMITS, checkBankUpload } from "@/lib/upload-limits";

const def = { kdvHaric: true, iadeDusulur: true, indirimDusulur: true, hediyeKartiDahil: false, onlineSatisDahil: false, personelSatisiDahil: false };

describe("K08 · dönüş adresi nihai yolda da doğrulanır", () => {
  it("normalleşince başka siteye dönen yollar reddedilir", () => {
    for (const bad of ["/a/..//evil.com", "/.//evil.com", "/%2e%2e//evil.com", "/x/%2E%2E//evil.com/yol", "/a/../..//evil.com", "/\\evil.com", "/%5cevil.com", "/%09/evil.com"]) {
      expect(safeReturnPath(bad), bad).toBeNull();
    }
  });

  it("site içi yollar korunur, nokta bölümleri çözülür", () => {
    expect(safeReturnPath("/vakalar/3?sekme=karar#not")).toBe("/vakalar/3?sekme=karar#not");
    expect(safeReturnPath("/magazalar/../vakalar")).toBe("/vakalar");
    expect(safeReturnPath("/beyanlar?ay=2026-11-01")).toBe("/beyanlar?ay=2026-11-01");
  });
});

describe("K04 · döviz hareketi TL ile toplanmaz", () => {
  it("TRY ve EUR satırlı CSV hata verir, hiçbir satır alınmaz", () => {
    const out = parseBankCsv("Tarih;Açıklama;Tutar;Para birimi\n05.11.2026;POS TAHSILAT;100,00;TRY\n05.11.2026;POS TAHSILAT;100,00;EUR\n");
    expect(out.lines).toHaveLength(0);
    expect(out.errorCount).toBe(1);
    expect(out.errors[0]).toMatch(/TRY dışında.*EUR: 1 satır/);
    expect(statementSummary(out.lines).net).toBe(0);
  });

  it("boş para birimi hücresi belirsizdir ve dosyayı durdurur", () => {
    const out = parseBankCsv("Tarih;Tutar;Döviz\n05.11.2026;100,00;TL\n06.11.2026;50,00;\n");
    expect(out.lines).toHaveLength(0);
    expect(out.errors[0]).toMatch(/boş: 1 satır/);
  });

  it("yalnız TL (TRY, TL, ₺) satırlar okunur", () => {
    const out = parseBankCsv("Tarih;Tutar;Para birimi\n05.11.2026;100,00;TRY\n06.11.2026;50,00;TL\n07.11.2026;25,00;₺\n");
    expect(out.errors).toEqual([]);
    expect(statementSummary(out.lines).net).toBe(175);
  });

  it("döviz cinsinden tutar sütunu reddedilir", () => {
    const out = parseBankCsv("Tarih;Tutar (EUR)\n05.11.2026;100,00\n");
    expect(out.lines).toHaveLength(0);
    expect(out.errors[0]).toMatch(/döviz cinsinden/);
  });

  it("MT940 bakiye satırı TRY değilse hareketler alınmaz", () => {
    const eur = parseMt940(":20:X\n:25:TR1\n:60F:C261101EUR1000,00\n:61:2611061105C2000,00NTRF//A\n:86:POS TAHSILAT\n:62F:C261130EUR3000,00\n");
    expect(eur.lines).toHaveLength(0);
    expect(eur.errors[0]).toMatch(/EUR/);
    const tl = parseBankFile(":20:X\n:25:TR1\n:60F:C261101TRY1000,00\n:61:2611061105C2000,00NTRF//A\n:86:POS TAHSILAT\n:62F:C261130TRY3000,00\n");
    expect(tl.format).toBe("MT940");
    expect(tl.lines).toHaveLength(1);
  });
});

describe("K10 · Türkçe kodlama", () => {
  /** "İşlem tarihi;Açıklama;Tutar" Windows-1254 baytlarıyla (İ=0xDD, ş=0xFE, ı=0xFD, ğ=0xF0, Ş=0xDE). */
  const cp1254 = (text: string) => {
    const map: Record<string, number> = { İ: 0xdd, ş: 0xfe, ı: 0xfd, ğ: 0xf0, Ş: 0xde, Ğ: 0xd0, ü: 0xfc, ö: 0xf6, ç: 0xe7, Ü: 0xdc, Ö: 0xd6, Ç: 0xc7 };
    return Buffer.from([...text].map((c) => map[c] ?? c.charCodeAt(0)));
  };

  it("Windows-1254 ekstre başlığı Türkçe harfleriyle okunur ve sütun tanınır", () => {
    const text = decodeTurkishText(cp1254("İşlem tarihi;Açıklama;Tutar\n05.11.2026;POS TAHSİLAT ŞUBE;1.000,00\n"));
    expect(text.startsWith("İşlem tarihi")).toBe(true);
    const out = parseBankCsv(text);
    expect(out.errors).toEqual([]);
    expect(out.lines[0]).toMatchObject({ txnDate: "2026-11-05", amount: 1000, description: "POS TAHSİLAT ŞUBE" });
  });

  it("UTF-8 (BOM'lu ve BOM'suz) ve UTF-16 okunur", () => {
    const s = "İşlem tarihi;Tutar\n";
    expect(decodeTurkishText(Buffer.from(s, "utf8"))).toBe(s);
    expect(decodeTurkishText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s, "utf8")]))).toBe(s);
    expect(decodeTurkishText(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, "utf16le")]))).toBe(s);
  });

  it("ikili ya da tanınmayan içerik açık hatayla reddedilir", () => {
    expect(() => decodeTurkishText(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]))).toThrow(TextEncodingError);
    expect(() => decodeTurkishText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from([0x41, 0xfe, 0x42])]))).toThrow(TextEncodingError);
  });
});

describe("K09 · toplu banka yüklemesinde ortak toplam sınır", () => {
  const MB = 1024 * 1024;
  const files = (n: number, size: number) => Array.from({ length: n }, (_, i) => ({ name: `e${i}.sta`, size }));

  it("sınırda kabul, üstünde 413", () => {
    expect(BANK_UPLOAD_LIMITS.maxTotalBytes).toBeLessThan(25 * MB);
    expect(checkBankUpload(files(4, 5 * MB)).ok).toBe(true); // tam 20 MB
    expect(checkBankUpload(files(3, 5 * MB)).ok).toBe(true);
    const over = checkBankUpload([...files(4, 5 * MB), { name: "fazla.sta", size: 1 }]);
    expect(over).toMatchObject({ ok: false, status: 413 });
    if (!over.ok) expect(over.error).toMatch(/toplamı 20 MB/);
  });

  it("dosya başına ve dosya sayısı sınırı 400", () => {
    expect(checkBankUpload([{ name: "buyuk.sta", size: 5 * MB + 1 }])).toMatchObject({ ok: false, status: 400 });
    expect(checkBankUpload(files(31, 1000))).toMatchObject({ ok: false, status: 400 });
  });
});

describe("K03 · aynı alıcıya kesilen ayrı faturalar", () => {
  const month = "2026-10-01";
  const doc = (id: number, amount: number, documentNo: string | null, extra: Partial<AuditDoc> = {}): AuditDoc => ({
    id, kind: "e_fatura", month, amount, rate: null, vatIncluded: false, outsideOkc: true, counterparty: "Kurumsal Alıcı A.Ş.", documentNo, ...extra,
  });
  const run = (docs: AuditDoc[], bank = new Map<string, { posOver: number; cashExcess: number; foreignPos: number }>()) =>
    recalculate({
      months: [month],
      declared: new Map([[month, { net: 100_000, refunds: 0, discounts: 0, vat: 0, cash: 0, card: 0, other: 0 }]]),
      z: new Map([[month, { net: 100_000, card: 0, cash: 0, other: 0, days: 31, openDays: 31 }]]),
      docs,
      bank,
      receiptFlags: new Map(),
      structuring: new Map(),
      vatRate: 0.1,
      definition: def,
      termsFor: () => ({ minRent: 0, tiers: [{ from: 0, rate: 0.1 }] }),
    }).months[0];

  it("farklı numaralı iki 2.500 TL fatura 5.000 TL ek satış olur", () => {
    const m = run([doc(1, 2_500, "ABC2026000000001"), doc(2, 2_500, "ABC2026000000002")]);
    expect(m.additions.reduce((s, a) => s + a.net, 0)).toBe(5_000);
    expect(m.recalculated).toBe(105_000);
  });

  it("aynı faturanın yeniden yüklenmesi tek sayılır (son yükleme geçerli)", () => {
    const m = run([doc(1, 2_500, "abc 2026 000000001"), doc(2, 2_600, "ABC2026000000001")]);
    expect(m.recalculated).toBe(102_600);
  });

  it("numarasız belge aylık toplamdır: ikinci yükleme öncekinin yerine geçer", () => {
    expect(run([doc(1, 2_500, null), doc(2, 3_000, null)]).recalculated).toBe(103_000);
  });

  it("numaralı faturalar ile numarasız aylık toplam birlikteyse büyüğü alınır, toplanmaz", () => {
    const docs = [doc(1, 2_500, "F1"), doc(2, 2_500, "F2"), doc(3, 4_000, null)];
    expect(selectMonthDocs(docs, 0.1).map((d) => d.id)).toEqual([1, 2]);
    expect(run(docs).recalculated).toBe(105_000);
    expect(selectMonthDocs([...docs.slice(0, 2), doc(3, 6_000, null)], 0.1).map((d) => d.id)).toEqual([3]);
  });

  it("belge numarası boşluk ve harf farkına duyarsız", () => {
    expect(normalizeDocumentNo(" abc 123 ")).toBe("ABC123");
    expect(normalizeDocumentNo("")).toBeNull();
    expect(normalizeDocumentNo(42)).toBeNull();
  });

  it("ayrıştırılamayan kaynaklarda belirsiz tutar gösterilir, kiraya girmez", () => {
    const m = run([doc(1, 30_000, "F1")], new Map([[month, { posOver: 22_000, cashExcess: 0, foreignPos: 0 }]]));
    expect(m.recalculated).toBe(130_000);
    const m19 = m.findings.find((f) => f.code === "M19");
    expect(m19?.message).toMatch(/20\.000\u00a0₺ ayrı satış olduğu kanıtlanırsa eklenir/);
  });
});
