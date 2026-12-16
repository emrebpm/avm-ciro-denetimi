/** Ekranlarda kullanılan Türkçe etiketler (veritabanı enum değerleri → görünen ad). */

export const CASE_STATUS_LABELS = {
  acik: "Açık",
  belge_istendi: "Belge istendi",
  yerinde_denetim: "Yerinde denetim",
  karar: "Karar aşamasında",
  kapandi: "Kapandı",
} as const;
export type CaseStatus = keyof typeof CASE_STATUS_LABELS;
export const CASE_STATUS_ORDER: CaseStatus[] = ["acik", "belge_istendi", "yerinde_denetim", "karar", "kapandi"];

export const CASE_EVENT_LABELS: Record<string, string> = {
  olusturuldu: "Vaka açıldı",
  not: "Not",
  belge_talebi: "Belge talebi gönderildi",
  kiraci_yaniti: "Kiracı yanıtı",
  yerinde_denetim: "Yerinde denetim",
  karar: "Karar",
  durum: "Durum değişikliği",
};

export const CASE_DECISION_LABELS = {
  dogrulandi: "Fark doğrulandı",
  kismen_dogrulandi: "Kısmen doğrulandı",
  dogrulanmadi: "Fark doğrulanmadı",
} as const;
export type CaseDecision = keyof typeof CASE_DECISION_LABELS;

export const CASE_ORIGIN_LABELS = {
  risk_skoru: "Risk puanı",
  rastgele_orneklem: "Rastgele örneklem",
  manuel: "Manuel",
} as const;

export const SALES_SOURCE_LABELS = { portal: "Portal", excel: "Excel", api: "API", duzeltme: "Düzeltme" } as const;
export const SALES_STATUS_LABELS = { taslak: "Taslak", gonderildi: "Gönderildi", kilitli: "Kilitli" } as const;

export const EVIDENCE_KIND_LABELS: Record<string, string> = {
  z_raporu: "Z raporu",
  pos_gun_sonu: "Banka POS gün sonu",
  e_arsiv_ozet: "e-Arşiv özeti",
  mali_hafiza: "Mali hafıza raporu",
  kdv_beyannamesi: "KDV beyannamesi",
  yerinde_denetim: "Yerinde denetim tutanağı",
};
export const EVIDENCE_SOURCE_LABELS: Record<string, string> = { yukleme: "Yükleme", api: "API", ocr: "OCR", denetci: "Denetçi" };

export const ACCRUAL_KIND_LABELS = { aylik: "Aylık", yil_sonu: "Yıl sonu mutabakatı", denetim_farki: "Denetim farkı", duzeltme: "Düzeltme / ters kayıt" } as const;
export const ACCRUAL_STATUS_LABELS = { taslak: "Taslak", onaylandi: "Onaylandı", aktarildi: "ERP'ye aktarıldı", iptal: "İptal" } as const;
export const CORRECTION_STATUS_LABELS = { beklemede: "Onay bekliyor", onaylandi: "Onaylandı", reddedildi: "Reddedildi" } as const;

export const LOCATION_LABELS: Record<string, string> = {
  ana_giris: "Ana giriş",
  food_court: "Yemek katı",
  capa: "Çapa mağaza",
  standart: "Standart",
};

export const CLOSURE_REASON_LABELS: Record<string, string> = {
  tadilat: "Tadilat",
  kapali_gun: "Kapalı gün",
  sayac_arizasi: "Sayaç arızası",
  onayli_kampanya: "Onaylı kampanya",
};

export const CALENDAR_KIND_LABELS: Record<string, string> = {
  resmi_tatil: "Resmî tatil",
  bayram: "Bayram",
  arefe: "Arefe",
  okul_tatili: "Okul tatili",
  kampanya: "Kampanya",
  maas_gunu: "Maaş günü",
  avm_etkinligi: "AVM etkinliği",
};

export const floorLabel = (f: number) => (f === 0 ? "Zemin kat" : f < 0 ? `${-f}. bodrum` : `${f}. kat`);
