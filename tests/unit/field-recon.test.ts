import { describe, expect, it } from "vitest";
import { evaluateMysteryVisit, type MysteryVisitInput } from "@/domain/field/mystery-shopper";
import { evaluateInterview } from "@/domain/field/interview";
import { projectObservation } from "@/domain/field/observation";
import { analyzeReceipts, parseReceiptCsv } from "@/domain/reconciliation/receipts";
import { parseAmount, parseBankCsv, parseMt940, reconcileCash, reconcilePos } from "@/domain/reconciliation/bank";
import { docNet } from "@/domain/reconciliation/documents";
import { recalculate } from "@/domain/reconciliation/recalc";

const def = { kdvHaric: true, iadeDusulur: true, indirimDusulur: true, hediyeKartiDahil: false, onlineSatisDahil: false, personelSatisiDahil: false };

describe("gizli müşteri", () => {
  const v: MysteryVisitInput = {
    visitDate: "2026-12-12",
    visitTime: "15:20",
    purchaseAmount: 450,
    paymentMethod: "nakit",
    receiptGiven: "verildi",
    receiptType: "okc_fisi",
    receiptAmount: 450,
    receiptTitleMatches: true,
    receiptTitle: null,
    posSlipTaxNo: null,
    posSlipTitle: null,
    registersObserved: 2,
    posObserved: 1,
    unregisteredDevice: false,
    stockTracking: "barkod",
    staffCount: 4,
    customersInStore: 12,
    notes: "",
  };
  const ctx = { registeredRegisters: 2, registeredPos: 1, tenantTaxNo: "1234567890", tenantName: "Örnek A.Ş." };

  it("kurallara uygun ziyaret bulgu üretmez", () => {
    expect(evaluateMysteryVisit(v, ctx).findings).toHaveLength(0);
  });

  it("fiş verilmemesi, eksik tutar, başka VKN'li POS ve fazla kasa bulguya dönüşür", () => {
    expect(evaluateMysteryVisit({ ...v, receiptGiven: "verilmedi", receiptType: "yok" }, ctx).findings.map((f) => f.code)).toEqual(["GM01"]);
    expect(evaluateMysteryVisit({ ...v, receiptAmount: 300 }, ctx).findings[0]).toMatchObject({ code: "GM04", gap: 150, certainty: "kesin" });
    const r = evaluateMysteryVisit({ ...v, paymentMethod: "kart", posSlipTaxNo: "987 654 3210", registersObserved: 3 }, ctx);
    expect(r.findings.map((f) => f.code)).toEqual(["GM06", "GM07"]);
    expect(r.score).toBeGreaterThan(0.9);
  });
});

describe("kiracı görüşmesi", () => {
  it("riskli cevaplar bulguya dönüşür, kayıtlı kasadan fazla kasa beyanı işaretlenir", () => {
    const r = evaluateInterview({ G01: { answer: "evet" }, G02: { answer: "3" }, G05: { answer: "kayitsiz" }, G16: { answer: "barkod" } }, { registeredRegisters: 2, registeredPos: 1, franchise: false });
    expect(r.answered).toBe(4);
    expect(r.findings.map((f) => f.code)).toEqual(["G02", "G05"]);
    expect(r.findings[1].certainty).toBe("kesin");
  });
});

describe("tam gün satış gözlemi", () => {
  it("gözlenen gün cirosunu ziyaretçi ve TÜFE ile geçmiş aylara taşır", () => {
    // Her gün 10.000 ziyaretçi; gözlenen gün 50.000 TL → 30 günlük ay 1,5 mn TL. Beyan 1,0 mn TL.
    const r = projectObservation({
      observation: { date: "2026-12-12", observedNet: 50_000, fullDay: true, coverage: 1 },
      months: [{ month: "2026-11-01", declaredNet: 1_000_000, refunds: 0, discounts: 0, minRent: 50_000, tiers: [{ from: 0, rate: 0.1 }] }],
      footfall: () => 10_000,
      open: () => true,
      cpi: () => 100,
      elasticity: 0.85,
      dailySigma: 0.1,
      definition: def,
      zOfDay: 35_000,
      lastDataDate: "2026-12-15",
    });
    expect(r.months[0].reEstimate).toBeCloseTo(1_500_000, 0);
    // Tek ayda model yayılımı ölçülemez: σ_model = 0,10 → σ = √(0,1² + 0,1²)
    expect(r.sigma).toBeCloseTo(Math.SQRT2 * 0.1, 3);
    expect(r.months[0].lower).toBeCloseTo(1_500_000 * Math.exp(-1.6449 * Math.SQRT2 * 0.1), -2);
    expect(r.ratio).toBeCloseTo(1.5, 2);
    // z = ln 1,5 / (√2 · 0,1) ≈ 2,87 → tek yönlü p ≈ 0,002
    expect(r.pValue!).toBeCloseTo(1 - 0.99795, 3);
    // Ek kira: %10 × (alt tahmin − beyan); asgari kira beyanla zaten aşılmış
    expect(r.totalAdditionalRent).toBeCloseTo((r.months[0].lower - 1_000_000) * 0.1, 0);
  });
});

describe("banka ekstresi", () => {
  it("Türkçe tutar biçimleri", () => {
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("1234.56")).toBe(1234.56);
    expect(parseAmount("-2.500")).toBe(-2500);
  });

  it("CSV okur, POS ve nakit mutabakatı yapar, başka VKN'yi yakalar", () => {
    const csv = [
      "İşlem Tarihi;Valör;Açıklama;Tutar;Komisyon;Terminal;Üye İşyeri VKN",
      "01.11.2026;02.11.2026;POS üye işyeri tahsilatı;9.800,00;200,00;T1;1234567890",
      "02.11.2026;03.11.2026;POS üye işyeri tahsilatı;4.900,00;100,00;T9;5555555555",
      "03.11.2026;03.11.2026;Nakit para yatırma;48.000,00;;;",
      "03.11.2026;03.11.2026;Nakit para yatırma;47.500,00;;;",
    ].join("\n");
    const { lines, errors } = parseBankCsv(csv);
    expect(errors).toEqual([]);
    expect(lines.map((l) => l.kind)).toEqual(["pos", "pos", "nakit", "nakit"]);
    const z = [
      { date: "2026-11-01", card: 10_000, cash: 30_000, other: 0 },
      { date: "2026-11-02", card: 0, cash: 30_000, other: 0 },
      { date: "2026-11-03", card: 0, cash: 20_000, other: 0 },
    ];
    const pos = reconcilePos(lines, z, { ownTaxNo: "1234567890" });
    expect(pos.overDays).toBe(0); // kendi terminalindeki tahsilat Z kart satışıyla eşleşiyor
    expect(pos.foreign).toEqual([{ taxNo: "5555555555", amount: 5000, days: 1, terminals: ["T9"] }]);
    const cash = reconcileCash(lines, z);
    expect(cash.excess.map((m) => m.month)).toEqual(["2026-11-01"]);
    expect(cash.structuring).toHaveLength(1);
  });

  it("Z raporu olmayan günün kartlı tahsilatı fazla sayılmaz, ayrıca raporlanır", () => {
    const csv = [
      "İşlem Tarihi;Valör;Açıklama;Tutar;Komisyon;Terminal;Üye İşyeri VKN",
      "01.11.2026;02.11.2026;POS üye işyeri tahsilatı;9.800,00;200,00;T1;1234567890",
      "02.11.2026;03.11.2026;POS üye işyeri tahsilatı;7.840,00;160,00;T1;1234567890",
      "03.11.2026;04.11.2026;POS üye işyeri tahsilatı;14.700,00;300,00;T1;1234567890",
    ].join("\n");
    const { lines } = parseBankCsv(csv);
    // 2 Kasım için Z raporu yok; 3 Kasım'da bankaya Z kartlıdan 5.000 TL fazla geçmiş
    const z = [
      { date: "2026-11-01", card: 10_000, cash: 0, other: 0 },
      { date: "2026-11-03", card: 10_000, cash: 0, other: 0 },
    ];
    const all = reconcilePos(lines, z, { ownTaxNo: "1234567890" });
    expect(all.overAmount).toBe(13_000); // eski davranış: Z'siz gün de fazla sayılırdı
    const pos = reconcilePos(lines, z, { ownTaxNo: "1234567890", onlyZDays: true });
    expect(pos.overDays).toBe(1);
    expect(pos.overAmount).toBe(5_000);
    expect(pos.days.find((d) => d.date === "2026-11-02")?.covered).toBe(false);
    expect(pos.months).toEqual([{ month: "2026-11-01", zCard: 20_000, bank: 33_000, over: 5_000, days: 3, uncovered: 8_000 }]);
  });

  it("MT940 okur", () => {
    const mt = [":20:EKSTRE", ":25:TR000000000000000000000000", ":61:2611021102C9800,00NTRFPOS", ":86:POS UYE ISYERI TAHSILAT TERM T1 VKN 1234567890 KOM 200,00", ":61:2611031103D500,00NTRF", ":86:HAVALE"].join("\n");
    const { lines } = parseMt940(mt);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ txnDate: "2026-11-02", kind: "pos", amount: 9800, commission: 200, merchantTaxNo: "1234567890", terminalId: "T1" });
    expect(lines[1].amount).toBe(-500);
  });
});

describe("fiş dökümü", () => {
  it("satış sonrası hızlı iptal ve kapanışa yakın iptal yoğunluğu", () => {
    const rows = ["Fiş No;Tarih;Saat;Tutar;Durum;İptal Saati"];
    for (let i = 0; i < 200; i++) rows.push(`${i};05.11.2026;${String(10 + (i % 11)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")};${100 + (i % 7) * 10};satış;`);
    for (let i = 0; i < 5; i++) rows.push(`X${i};05.11.2026;21:1${i};2500;iptal;21:1${i + 3}`);
    const { receipts, errors } = parseReceiptCsv(rows.join("\n"));
    expect(errors).toEqual([]);
    const a = analyzeReceipts(receipts);
    expect(a.cancelled).toBe(5);
    expect(a.quickHighCancels).toBe(5);
    expect(a.flags.length).toBeGreaterThanOrEqual(2);
  });
});

describe("ciro yeniden hesaplama", () => {
  it("royalty geri hesabı, ÖKC dışı satış ve banka farkı denetim cirosunu ve ek kirayı belirler", () => {
    const month = "2026-10-01";
    expect(docNet({ id: 1, kind: "royalty", month, amount: 60_000, rate: 0.06, vatIncluded: false, outsideOkc: false, counterparty: null }, 0.1)).toBe(1_000_000);
    const res = recalculate({
      months: [month],
      declared: new Map([[month, { net: 800_000, refunds: 0, discounts: 0, vat: 80_000, cash: 100_000, card: 780_000, other: 0 }]]),
      z: new Map([[month, { net: 820_000, card: 800_000, cash: 100_000, other: 2_000, days: 31, openDays: 31 }]]),
      docs: [
        { id: 1, kind: "royalty", month, amount: 60_000, rate: 0.06, vatIncluded: false, outsideOkc: false, counterparty: "Marka A.Ş." },
        { id: 2, kind: "e_fatura", month, amount: 30_000, rate: null, vatIncluded: false, outsideOkc: true, counterparty: null },
      ],
      bank: new Map([[month, { posOver: 22_000, cashExcess: 0, foreignPos: 0 }]]),
      receiptFlags: new Map(),
      structuring: new Map(),
      vatRate: 0.1,
      definition: def,
      termsFor: () => ({ minRent: 40_000, tiers: [{ from: 0, rate: 0.08 }] }),
    });
    const m = res.months[0];
    expect(m.recalculated).toBe(850_000); // Ayrı satışları kanıtlanmadıkça fatura ve banka tutarı toplanmaz.
    expect(m.audited).toBe(1_000_000); // royalty geri hesabı en yüksek
    expect(m.gap).toBe(200_000);
    expect(m.additionalRent).toBe(16_000);
    expect(m.findings.map((f) => f.code).sort()).toEqual(["M05", "M11", "M17", "M19"]);
    const basis = recalculate({ ...{ months: [month], declared: new Map([[month, { net: 800_000, refunds: 0, discounts: 0, vat: 0, cash: 0, card: 0, other: 0 }]]), z: new Map(), docs: [], bank: new Map(), receiptFlags: new Map(), structuring: new Map(), vatRate: 0.1, definition: def, termsFor: () => ({ minRent: 0, tiers: [{ from: 0, rate: 0.08 }] }) }, basis: "yeniden_hesaplama" });
    expect(basis.months[0].audited).toBeNull();
    expect(basis.totals.gap).toBe(0);
  });

  it("Z kapsamı eksik olsa da hesap Z toplamından başlar; Z beyandan düşükse beyan esas alınır", () => {
    const month = "2026-10-01";
    const run = (zNet: number) =>
      recalculate({
        months: [month],
        declared: new Map([[month, { net: 4_229_216, refunds: 0, discounts: 0, vat: 0, cash: 0, card: 0, other: 0 }]]),
        z: new Map([[month, { net: zNet, card: 0, cash: 0, other: 0, days: 24, openDays: 31 }]]),
        docs: [],
        bank: new Map(),
        receiptFlags: new Map(),
        structuring: new Map(),
        vatRate: 0.1,
        definition: def,
        termsFor: () => ({ minRent: 0, tiers: [{ from: 0, rate: 0.11 }] }),
        basis: "yeniden_hesaplama",
      }).months[0];
    const high = run(4_423_120);
    expect(high.recalculated).toBe(4_423_120);
    expect(high.zMissingDays).toBe(7);
    expect(high.gap).toBe(193_904);
    const low = run(3_000_000);
    expect(low.recalcBase?.net).toBe(4_229_216);
    expect(low.gap).toBe(0);
  });
});
