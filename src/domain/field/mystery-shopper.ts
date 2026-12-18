/**
 * Gizli müşteri ziyareti: denetçi müşteri gibi alışveriş yapar, fiş verme alışkanlığını, kasa sayısını,
 * POS slibindeki işyeri bilgisini ve stok takibini gözlemler. Gözlemler kurallarla bulguya çevrilir.
 */
import { withPeriod } from "@/lib/tr";
import type { Certainty } from "@/domain/analytics/types";

export const PAYMENT_METHODS = { nakit: "Nakit", kart: "Kredi / banka kartı", yemek_karti: "Yemek kartı / hediye çeki", diger: "Diğer" } as const;
export const RECEIPT_GIVEN = { verildi: "Kendiliğinden verildi", istenince: "İstenince verildi", verilmedi: "Verilmedi" } as const;
export const RECEIPT_TYPES = {
  okc_fisi: "ÖKC (yazarkasa) fişi",
  e_arsiv: "e-Arşiv fatura",
  bilgi_fisi: "Bilgi fişi / sipariş fişi (mali değeri yok)",
  el_yazisi: "El yazısı belge",
  yok: "Belge yok",
} as const;
export const STOCK_TRACKING = { barkod: "Barkodlu sistem", manuel: "Elle / defter", yok: "Takip yok", bilinmiyor: "Gözlemlenemedi" } as const;

export type MysteryVisitInput = {
  visitDate: string;
  visitTime: string;
  purchaseAmount: number; // ödenen tutar (KDV dahil)
  paymentMethod: keyof typeof PAYMENT_METHODS;
  receiptGiven: keyof typeof RECEIPT_GIVEN;
  receiptType: keyof typeof RECEIPT_TYPES;
  receiptAmount: number | null; // fişte yazan tutar
  receiptTitleMatches: boolean | null; // fiş/faturadaki unvan kiracıyla aynı mı
  receiptTitle: string | null;
  posSlipTaxNo: string | null; // POS slibindeki VKN
  posSlipTitle: string | null;
  registersObserved: number | null; // kullanılan kasa (ÖKC) sayısı
  posObserved: number | null; // kullanılan POS cihazı sayısı
  unregisteredDevice: boolean; // kayıtsız yazarkasa, POS veya bilgisayarlı kasa görüldü
  stockTracking: keyof typeof STOCK_TRACKING;
  staffCount: number | null;
  customersInStore: number | null;
  notes: string;
};

export type FieldFinding = { code: string; certainty: Certainty; severity: number; title: string; message: string; gap?: number };

export const MYSTERY_RULES: Record<string, { title: string; certainty: Certainty; weight: number }> = {
  GM01: { title: "Satış fişi verilmedi", certainty: "kesin", weight: 1 },
  GM02: { title: "Fiş ancak istenince verildi", certainty: "guclu", weight: 0.4 },
  GM03: { title: "Mali değeri olmayan belge verildi", certainty: "kesin", weight: 0.9 },
  GM04: { title: "Fiş tutarı ödenen tutardan düşük", certainty: "kesin", weight: 1 },
  GM05: { title: "Fiş/fatura başka unvanla düzenlendi", certainty: "kesin", weight: 0.9 },
  GM06: { title: "POS başka vergi numarasına kayıtlı", certainty: "kesin", weight: 1 },
  GM07: { title: "Kayıtlı olmayan kasa veya POS", certainty: "guclu", weight: 0.5 },
  GM08: { title: "Stok takibi yok veya elle", certainty: "zayif", weight: 0.1 },
};

const onlyDigits = (s: string | null) => (s ?? "").replace(/\D/g, "");

/** Ziyareti değerlendirir; kayıtlı cihaz sayıları ve kiracının vergi numarası sistemden gelir. */
export function evaluateMysteryVisit(
  v: MysteryVisitInput,
  ctx: { registeredRegisters: number; registeredPos: number; tenantTaxNo: string; tenantName: string },
): { findings: FieldFinding[]; score: number } {
  const out: FieldFinding[] = [];
  const add = (code: keyof typeof MYSTERY_RULES, severity: number, message: string, gap?: number) =>
    out.push({ code, certainty: MYSTERY_RULES[code].certainty, severity, title: MYSTERY_RULES[code].title, message, gap });
  const amount = v.purchaseAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  if (v.receiptGiven === "verilmedi" || v.receiptType === "yok") {
    add("GM01", 1, `${amount}\u00a0₺ tutarındaki ${PAYMENT_METHODS[v.paymentMethod].toLocaleLowerCase("tr-TR")} ödemesi için fiş veya fatura verilmedi.`, v.purchaseAmount);
  } else {
    if (v.receiptGiven === "istenince") add("GM02", 0.7, "Fiş kendiliğinden verilmedi, müşteri isteyince düzenlendi. Fiş istemeyen müşterilerin satışları kayda girmiyor olabilir.");
    if (v.receiptType === "bilgi_fisi" || v.receiptType === "el_yazisi")
      add("GM03", 1, `Ödeme karşılığında ${RECEIPT_TYPES[v.receiptType].toLocaleLowerCase("tr-TR")} verildi; satış ÖKC'ye girmedi.`, v.purchaseAmount);
    if (v.receiptAmount != null && v.receiptAmount < v.purchaseAmount - 0.5) {
      const gap = v.purchaseAmount - v.receiptAmount;
      add("GM04", 1, `Ödenen ${amount}\u00a0₺, fişte ${v.receiptAmount.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}\u00a0₺ yazıyor (fark ${gap.toLocaleString("tr-TR", { minimumFractionDigits: 2 })}\u00a0₺).`, gap);
    }
    if (v.receiptTitleMatches === false)
      add("GM05", 1, `Belge "${v.receiptTitle || "başka bir unvan"}" adına düzenlendi; kiracı ${withPeriod(ctx.tenantName)} Ciro başka şirkete (online şirketi, depo, başka şube) kaydırılıyor olabilir.`, v.purchaseAmount);
  }
  const slip = onlyDigits(v.posSlipTaxNo);
  if (v.paymentMethod === "kart" && slip.length >= 10 && slip !== onlyDigits(ctx.tenantTaxNo))
    add("GM06", 1, `POS slibindeki vergi numarası (${slip}${v.posSlipTitle ? `, ${v.posSlipTitle}` : ""}) kiracınınkiyle (${ctx.tenantTaxNo}) eşleşmiyor: kartlı tahsilat başka şirketin hesabına akıyor.`, v.purchaseAmount);
  const extraRegisters = (v.registersObserved ?? 0) - ctx.registeredRegisters;
  const extraPos = (v.posObserved ?? 0) - ctx.registeredPos;
  if (v.unregisteredDevice || extraRegisters > 0 || extraPos > 0) {
    const parts = [
      extraRegisters > 0 ? `${v.registersObserved} kasa kullanılıyor, sistemde ${ctx.registeredRegisters} ÖKC kayıtlı` : null,
      extraPos > 0 ? `${v.posObserved} POS kullanılıyor, sistemde ${ctx.registeredPos} kayıtlı` : null,
      v.unregisteredDevice ? "kayıtsız cihaz gözlendi" : null,
    ].filter(Boolean);
    add("GM07", Math.min(1, 0.6 + 0.2 * Math.max(extraRegisters, extraPos, 0)), `${parts.join("; ")}. Kayıtsız cihazdan geçen satış Z raporuna ve beyana girmez.`);
  }
  if (v.stockTracking === "yok" || v.stockTracking === "manuel") add("GM08", v.stockTracking === "yok" ? 1 : 0.6, `Stok takibi: ${STOCK_TRACKING[v.stockTracking].toLocaleLowerCase("tr-TR")}. Satış ile stok çıkışı mutabık kılınamaz.`);

  const score = 1 - out.reduce((p, f) => p * (1 - MYSTERY_RULES[f.code].weight * f.severity), 1);
  return { findings: out, score: Math.round(score * 1000) / 1000 };
}
