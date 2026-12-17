/**
 * 0c4bf49 kod ve test raporu (17.12.2026) kabul senaryoları, veritabanı gerektirmeyenler: B02 kanal istisnası,
 * B03 koşul dönemi, B04 hesap bağlamında tekilleştirme, B05 katı ayrıştırma, B07 beyan dönemi ve vade sınırı,
 * B08 onay parmak izi, B09 kısmi kabul listesi, B13 dizin uyarı metni.
 */
import { describe, expect, it } from "vitest";
import { annualRent } from "@/domain/rent";
import { recalculate, type MonthDeclared, type MonthZ } from "@/domain/reconciliation/recalc";
import type { AuditDoc } from "@/domain/reconciliation/documents";
import type { TurnoverDefinition } from "@/db/schema";
import { accountRefOf, classify, dedupeStatementLines, parseAmount, parseBankCsv, parseDate, parseMt940, statementSummary, type BankLine } from "@/domain/reconciliation/bank";
import { declarationSchema } from "@/domain/ingest/schemas";
import { isLateSubmission } from "@/server/services/ingest";
import { approvalFingerprint } from "@/server/services/approval-check";
import { partialRejection } from "@/server/services/erp";
import { describeIndexChecks } from "../../scripts/dizin-kontrol";

const DEF: TurnoverDefinition = { kdvHaric: true, iadeDusulur: true, indirimDusulur: true, hediyeKartiDahil: false, onlineSatisDahil: false, personelSatisiDahil: false };

describe("B02 · mutabakat sözleşmenin kanal hükmünü uygular", () => {
  const month = "2026-10-01";
  const run = (definition: TurnoverDefinition & { kanallar?: Record<string, boolean> }) => {
    const declared = new Map<string, MonthDeclared>([[month, { net: 100_000, refunds: 0, discounts: 0, vat: 20_000, cash: 0, card: 120_000, other: 0 }]]);
    const z = new Map<string, MonthZ>([[month, { net: 100_000, card: 120_000, cash: 0, other: 0, days: 31, openDays: 31 }]]);
    const docs: AuditDoc[] = [{ id: 1, kind: "paket_servis", month, amount: 5_000, rate: null, vatIncluded: false, outsideOkc: true, counterparty: "Platform A" }];
    return recalculate({
      months: [month], declared, z, docs, bank: new Map(), receiptFlags: new Map(), structuring: new Map(), vatRate: 0.2,
      definition, termsFor: () => ({ minRent: 0, tiers: [{ from: 0, rate: 0.1 }] }),
    }).months[0];
  };

  it("aynı platform belgesi kanal dahil sözleşmede 500 TL, hariç sözleşmede 0 TL ek kira üretir", () => {
    const included = run({ ...DEF, kanallar: { paket_servis: true } });
    expect(included.additionalTurnover).toBe(5_000);
    expect(included.additionalRent).toBe(500);
    const excluded = run({ ...DEF, kanallar: { paket_servis: false } });
    expect(excluded.additionalTurnover).toBe(0);
    expect(excluded.additionalRent).toBe(0);
    expect(excluded.excluded).toHaveLength(1);
    expect(excluded.excluded[0].reason).toMatch(/ciroya dahil değil/);
    // Kapsam dışı satış "beyana girmemiş" bulgusu da üretmez.
    expect(excluded.findings.some((f) => f.code === "M09")).toBe(false);
  });

  it("açık hüküm yoksa omnikanal ekranıyla aynı varsayılan geçerlidir (paket servis mağaza mutfağından çıkar, dahil)", () => {
    expect(run(DEF).additionalRent).toBe(500);
  });
});

describe("B03 · ayı bilinen fark kendi koşul döneminin oranıyla fiyatlanır", () => {
  // Oca–Haz %5, Tem–Ara %10; her yarıda 600.000 TL beyan; asgari kira 0.
  const segments = [
    { months: 6, tiers: [{ from: 0, rate: 0.05 }], weight: 600_000 },
    { months: 6, tiers: [{ from: 0, rate: 0.1 }], weight: 600_000 },
  ];
  const payable = (jan: number, jul: number) =>
    annualRent(1_200_000 + jan + jul, 0, [{ ...segments[0], extra: jan }, { ...segments[1], extra: jul }]).payableRent;

  it("100.000 TL ek ciro Ocak'ta 5.000 TL, Temmuz'da 10.000 TL etki üretir", () => {
    const base = payable(0, 0);
    expect(base).toBe(90_000);
    expect(payable(100_000, 0) - base).toBe(5_000);
    expect(payable(0, 100_000) - base).toBe(10_000);
  });

  it("iki karar birlikte ya da ayrı girildiğinde net tutar aynıdır", () => {
    const base = payable(0, 0);
    const together = payable(100_000, 100_000) - base;
    const julyFirst = payable(0, 100_000) - base;
    const thenJanuary = payable(100_000, 100_000) - payable(0, 100_000);
    expect(together).toBe(15_000);
    expect(julyFirst + thenJanuary).toBe(together);
  });

  it("ayı bilinmeyen yıllık tutar eskisi gibi ağırlıkla dağıtılır", () => {
    expect(annualRent(1_300_000, 0, segments).payableRent).toBe(97_500);
  });
});

describe("B04 · banka tekilleştirmesi hesap bağlamında", () => {
  const line = (documentId: number, accountRef: string | null, amount = 2_000): BankLine & { bank: string; documentId: number } => ({
    txnDate: "2026-11-05", valueDate: "2026-11-06", kind: "pos", amount, commission: 0, terminalId: null, merchantTaxNo: null,
    description: "POS TAHSILAT", transactionRef: null, accountRef, bank: "Örnek Bank", documentId,
  });
  const total = (xs: BankLine[]) => xs.reduce((s, l) => s + l.amount, 0);

  it("iki ayrı hesabın aynı hareketi korunur (toplam 4.000 TL)", () => {
    const a = accountRefOf("TR12 0001 0000 0000 0000 0000 01");
    const b = accountRefOf("TR12 0001 0000 0000 0000 0000 02");
    expect(a).not.toBe(b);
    const out = dedupeStatementLines([line(1, a), line(2, b)]);
    expect(total(out.lines)).toBe(4_000);
    expect(out.duplicates).toBe(0);
  });

  it("aynı hesabın aynı hareketi ikinci ekstrede toplamı değiştirmez; dosya içindeki eşit iki hareket korunur", () => {
    const a = accountRefOf("TR120001000000000000000001");
    const out = dedupeStatementLines([line(1, a), line(1, a), line(2, a), line(2, a)]);
    expect(total(out.lines)).toBe(4_000);
    expect(out.duplicates).toBe(2);
  });

  it("hesap kimliği olmayan eşleşme tek sayılır ve incelemeye işaretlenir", () => {
    const out = dedupeStatementLines([line(1, accountRefOf("TR120001000000000000000001")), line(2, null)]);
    expect(total(out.lines)).toBe(2_000);
    expect(out.ambiguous).toBe(1);
    expect(out.ambiguousAmount).toBe(2_000);
  });

  it("hesap izi açık numarayı saklamaz", () => {
    const ref = accountRefOf("TR12 0001 0000 0000 0000 0012 34")!;
    expect(ref.startsWith("…1234#")).toBe(true);
    expect(ref).not.toContain("0001");
  });

  it("CSV hesap sütunu ve MT940 :25: alanı okunur", () => {
    const csv = parseBankCsv("Tarih;Açıklama;Tutar;IBAN\n05.11.2026;POS TAHSILAT;2.000,00;TR120001000000000000000001\n");
    expect(csv.lines[0].accountRef).toBe(accountRefOf("TR120001000000000000000001"));
    const mt = parseMt940(":20:X\n:25:TR120001000000000000000002\n:61:2611061105C2000,00NTRFREF1//B1\n:86:POS TAHSILAT\n");
    expect(mt.lines[0].accountRef).toBe(accountRefOf("TR120001000000000000000002"));
  });
});

describe("B05 · banka ayrıştırıcısı katı", () => {
  it("takvimde olmayan tarih ve dilbilgisine uymayan tutar hataya gider", () => {
    expect(parseDate("30.02.2026")).toBeNull();
    expect(parseDate("29.02.2028")).toBe("2028-02-29");
    expect(parseAmount("1-2")).toBeNaN();
    expect(parseAmount("1,2,3")).toBeNaN();
    expect(parseAmount("12a")).toBeNaN();
    const csv = parseBankCsv("Tarih;Açıklama;Tutar\n30.02.2026;POS;100,00\n05.11.2026;POS;1-2\n06.11.2026;POS TAHSILAT;150,00\n");
    expect(csv.lines).toHaveLength(1);
    expect(csv.lines[0].amount).toBe(150);
    expect(csv.errorCount).toBe(2);
    expect(csv.errors.join(" ")).toMatch(/tarih geçersiz/);
    expect(csv.errors.join(" ")).toMatch(/tutar okunamadı/);
  });

  it("geçerli Türkçe ve İngilizce yazımlar okunmaya devam eder", () => {
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("1,234.56")).toBe(1234.56);
    expect(parseAmount("-1 234,56")).toBe(-1234.56);
    expect(parseAmount("1.234,56-")).toBe(-1234.56);
    expect(parseAmount("(1.234,56)")).toBe(-1234.56);
    expect(parseAmount("2.500")).toBe(2500);
    expect(parseAmount("12,5")).toBe(12.5);
    expect(parseAmount("1.234.567")).toBe(1234567);
    expect(parseAmount("₺ 99,90")).toBe(99.9);
  });

  it("MT940 '1,2,3' tutarlı kayıt sonuçlara girmez", () => {
    const mt = parseMt940(":20:X\n:25:TR1\n:61:2611061105C1,2,3NTRF//A\n:86:POS\n:61:2611061105C500,00NTRF//B\n:86:POS TAHSILAT\n");
    expect(mt.lines).toHaveLength(1);
    expect(mt.lines[0].amount).toBe(500);
    expect(mt.errorCount).toBe(1);
  });

  it("açıklamasında komisyon bilgisi olan pozitif POS tahsilatı POS sayılır; işlem kodu açıklamadan önce gelir", () => {
    expect(classify("POS TAHSILAT UYE ISYERI KOMISYON 10,00 TL", 1_000)).toBe("pos");
    expect(classify("POS KOMISYON", -10)).toBe("komisyon");
    expect(classify("UYE ISYERI POS", 1_000, "CHG")).toBe("komisyon");
    const mt = parseMt940(":20:X\n:25:TR1\n:61:2611061105C1000,00NTRF//A\n:86:POS TAHSILAT KOM 10,00\n");
    expect(mt.lines[0].kind).toBe("pos");
    expect(mt.lines[0].commission).toBe(10);
  });

  it("önizleme özeti alacak, borç ve net toplamı verir", () => {
    const csv = parseBankCsv("Tarih;Açıklama;Tutar\n05.11.2026;POS TAHSILAT;1.000,00\n05.11.2026;KOMISYON;-10,00\n");
    expect(statementSummary(csv.lines)).toMatchObject({ credit: 1000, debit: -10, net: 990 });
  });
});

describe("B07 · beyan dönemi ve vade sınırı", () => {
  const base = { birimKodu: "L-101", donemTuru: "aylik", brut: 100, net: 100, kdv: 20, fisAdedi: 5 };
  it("0. ve 13. ay alan hatası olarak döner (500 değil)", () => {
    for (const donem of ["2025-13-01", "2025-00-01", "2025-13"]) {
      const r = declarationSchema.safeParse({ ...base, donem });
      expect(r.success, donem).toBe(false);
      if (!r.success) expect(r.error.issues.some((i) => i.path[0] === "donem"), donem).toBe(true);
    }
    expect(declarationSchema.safeParse({ ...base, donem: "2025-12" }).success).toBe(true);
  });

  it("son günün son milisaniyesi zamanında, ertesi günün ilk anı geç", () => {
    // Kasım 2026 aylık beyanı, vade günü 10 → 10 Aralık 2026 (İstanbul).
    expect(isLateSubmission("aylik", "2026-11-01", 10, new Date("2026-12-10T23:59:59.000+03:00"))).toBe(false);
    expect(isLateSubmission("aylik", "2026-11-01", 10, new Date("2026-12-10T23:59:59.999+03:00"))).toBe(false);
    expect(isLateSubmission("aylik", "2026-11-01", 10, new Date("2026-12-11T00:00:00.000+03:00"))).toBe(true);
  });
});

describe("B08 · onay teyidi satır kümesine bağlı", () => {
  const line = (id: number, billable: number, penalty = 0) => ({ id, billable, turnover: 1, alreadyInvoiced: 0, penalty });
  it("adet ve toplam aynı kalsa da satır tutarı değişince parmak izi değişir", () => {
    expect(approvalFingerprint([line(1, 10_000), line(2, 20_000)])).not.toBe(approvalFingerprint([line(1, 12_000), line(2, 18_000)]));
  });
  it("geç beyan cezası değişince parmak izi değişir; satır sırası önemli değildir", () => {
    expect(approvalFingerprint([line(1, 10_000, 0)])).not.toBe(approvalFingerprint([line(1, 10_000, 250)]));
    expect(approvalFingerprint([line(1, 10_000), line(2, 20_000)])).toBe(approvalFingerprint([line(2, 20_000), line(1, 10_000)]));
  });
});

describe("B09 · ERP kısmi kabul listesi", () => {
  it("partide olmayan numarayı ve bütün satırları reddeden listeyi kabul etmez", () => {
    expect(partialRejection("11, 99", [11, 12, 13])).toEqual({ error: expect.stringMatching(/99/) });
    expect(partialRejection("11 12 13", [11, 12, 13])).toEqual({ error: expect.stringMatching(/Ret/) });
    expect(partialRejection("", [11, 12])).toEqual({ error: expect.stringMatching(/numaralarını yazın/) });
    expect(partialRejection("12;12", [11, 12, 13])).toEqual({ ids: [12] });
  });
});

describe("B13 · tekillik dizini uyarısı", () => {
  it("dizin yoksa tekrar sayısıyla uyarır, kurulduysa bildirir", () => {
    const lines = describeIndexChecks([
      { name: "evidence_z_tekil", present: false, duplicates: 3, created: false },
      { name: "evidence_pos_gun_tekil", present: true, duplicates: 0, created: true },
    ]);
    expect(lines[0]).toMatch(/UYARI.*evidence_z_tekil.*3 tekrar/);
    expect(lines[1]).toMatch(/evidence_pos_gun_tekil.*oluşturuldu/);
  });
});
