/**
 * Kontrol sinyali: her denetim modülünün (kural motoru, istatistik, mutabakat, saha, omnikanal, hukuk)
 * bulgularını kiracı karnesine taşıyan ortak biçim. Karne bu sinyalleri sözleşme (mağaza) başına toplar,
 * tek skora çevirir ve karar önerisi üretir.
 *
 * Yeni bir modül sinyal eklemek için src/server/signals/index.ts dosyasındaki SIGNAL_PROVIDERS listesine
 * kendi sağlayıcısını ekler. Sonuçları `findings` tablosuna kural kodu ile yazılan kontroller ayrıca
 * bir şey yapmaz: kural motoru sağlayıcısı onları zaten okur.
 */

/** Sinyalin geldiği modül. Karnede gruplama ve etiket için kullanılır. */
export type SignalSource = "kural" | "istatistik" | "mutabakat" | "saha" | "omnikanal" | "odeme" | "hukuk" | "sozlesme";

export type SignalCertainty = "kesin" | "guclu" | "zayif";

/** Karnenin önerdiği eylem; en ağır sinyalin eylemi karar önerisine dönüşür. */
export type SignalAction = "izle" | "gorusme" | "belge_iste" | "yerinde_denetim" | "tam_denetim" | "ihtar" | "kiralama";

export type ControlSignal = {
  source: SignalSource;
  /** Kontrol kodu: R01, R31, OMN-1, ODM-1 … */
  code: string;
  /** Kısa ad: "Banka POS beyanı aşıyor". */
  title: string;
  mallId: number;
  tenantId: number;
  unitId: number;
  leaseId: number;
  /** Sinyalin ait olduğu dönem (YYYY-MM-DD). */
  periodStart: string;
  periodEnd: string;
  certainty: SignalCertainty;
  /** 0–1 arası şiddet. */
  severity: number;
  /** Tahmini ciro etkisi (TL, KDV hariç); pozitif değer eksik beyan demektir. Tutar yoksa null. */
  turnoverEffect: number | null;
  /** Tahmini kira etkisi (TL); bilinmiyorsa null. */
  rentEffect: number | null;
  message: string;
  /** Ayrıntı sayfası (vaka, mağaza analizi, mutabakat ekranı …). */
  href?: string;
  /** Modülün önerdiği eylem. Boşsa kesinlik ve şiddetten türetilir. */
  action?: SignalAction;
};

export const SIGNAL_SOURCE_LABELS: Record<SignalSource, string> = {
  kural: "Kural motoru",
  istatistik: "İstatistik",
  mutabakat: "Mutabakat",
  saha: "Saha denetimi",
  omnikanal: "Omnikanal",
  odeme: "Ödeme davranışı",
  hukuk: "Hukuki takip",
  sozlesme: "Sözleşme",
};

export const SIGNAL_ACTION_LABELS: Record<SignalAction, string> = {
  izle: "İzlemeye devam",
  gorusme: "Kiracıyla görüş",
  belge_iste: "Belge iste",
  yerinde_denetim: "Yerinde denetim",
  tam_denetim: "Tam kapsamlı ciro denetimi",
  ihtar: "İhtar gönder",
  kiralama: "Kiralama ekibine ilet",
};
