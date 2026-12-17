/**
 * AI denetim sihirbazı: rol bazlı görünümler. Sihirbaz bir ciro denetçisinin işini adım adım yürütür;
 * her rol yalnız kendi işine yarayan adımları görür (denetçi tüm denetim akışını, AVM yönetimi yönetici
 * özetini ve kararları, finans/hukuk tahsilat ve ihtarı, analist veri ve modeli).
 *
 * Adım listesi ekranda soldaki adım çubuğudur; her adımın anahtarı URL'de ?adim= olarak tutulur.
 */
import type { Role } from "@/lib/auth/rbac";

export const WIZARD_STEPS = {
  ozet: { title: "Yönetici özeti", short: "Tek sayfada durum, kayıp ve karar önerileri" },
  veri: { title: "Kapsam ve veri kontrolü", short: "Beyan, Z raporu, POS ve sözleşme eksikleri" },
  analiz: { title: "Hızlı analiz", short: "Tüm testler tek tıkta: risk sırası ve nedenleri" },
  derin: { title: "Derin denetim", short: "Mağaza dosyası: ciro köprüsü, kira farkı, karar" },
  simulasyon: { title: "Senaryo ve simülasyon", short: "Kira yapısı ve düzeltme senaryoları" },
  soru: { title: "Soru-cevap", short: "Verilere Türkçe soru sorun" },
  plan: { title: "Denetim planı önerisi", short: "Saha, belge ve tam denetim sırası, adam-gün" },
  hukuk: { title: "Tahsilat ve hukuk", short: "İhtar adayları, faiz ve cezai şart" },
  yazisma: { title: "Yazışma taslakları", short: "Belge talebi, bulgu bildirimi, tutanak" },
  rapor: { title: "Rapor ve sunum", short: "Denetim raporu (PDF, Word), sunum (PowerPoint)" },
  onay: { title: "Gönderim ve onay", short: "E-posta taslakları, onay ve gönderim kaydı" },
} as const;

export type WizardStep = keyof typeof WIZARD_STEPS;
export const STEP_KEYS = Object.keys(WIZARD_STEPS) as WizardStep[];

export type Persona = {
  key: "denetci" | "yonetim" | "finans" | "analist" | "yonetici";
  label: string;
  /** Görünümün bir cümlelik amacı (sayfa başlığının altında). */
  focus: string;
  steps: WizardStep[];
  /** "Bu görünümde sihirbaz neler yapar" listesi. */
  capabilities: string[];
  /** E-postayı kendisi onaylayıp gönderebilir mi (yoksa onaya sunar). */
  canApprove: boolean;
};

const DENETCI: Persona = {
  key: "denetci",
  label: "Denetçi",
  focus: "Veriyi kontrol eder, tüm testleri çalıştırır, şüpheli mağazayı derinlemesine inceler; bulguları rapor, sunum ve e-posta taslağına çevirir.",
  steps: ["veri", "analiz", "derin", "simulasyon", "soru", "plan", "yazisma", "rapor", "onay"],
  capabilities: [
    "Eksik beyan, Z raporu ve belge listesi; belge talebi taslağı",
    "Tüm kontrollerin tek ekranda risk sırası ve sade dille nedenleri",
    "Mağaza dosyası: ciro köprüsü, kira farkı, geç beyan cezası, karar önerisi",
    "Denetim programı ve kiracı görüşme soruları",
    "Risk bazlı denetim planı ve adam-gün tahmini",
    "Denetim raporu, yönetim sunumu ve çalışma kâğıdı",
    "Müşteriye bulgu e-postası: sizin onayınızla gider",
  ],
  canApprove: true,
};

const PERSONAS: Record<Role, Persona | null> = {
  denetci: DENETCI,
  sistem_yoneticisi: {
    key: "yonetici",
    label: "Sistem yöneticisi",
    focus: "Tüm adımlar açık: denetim akışı, yönetici özeti, tahsilat ve hukuk, gönderim onayı.",
    steps: ["ozet", "veri", "analiz", "derin", "simulasyon", "soru", "plan", "hukuk", "yazisma", "rapor", "onay"],
    capabilities: [...DENETCI.capabilities, "İhtar adayları, faiz ve cezai şart hesabı"],
    canApprove: true,
  },
  avm_yonetimi: {
    key: "yonetim",
    label: "AVM yönetimi",
    focus: "Durumu tek sayfada görür: tahmini kira kaybı, riskli kiracılar, ne yapılmalı. Sunumu hazırlar, gönderilecek e-postaları onaylar.",
    steps: ["ozet", "analiz", "simulasyon", "soru", "rapor", "onay"],
    capabilities: [
      "Yönetici özeti: ciro, beyan uyumu, tahmini kira kaybı",
      "Riskli kiracılar ve ayrılma riski yüksek mağazalar",
      "“Ne yapmalıyız” karar önerileri, önceliğe göre",
      "Kira yapısı senaryosu: oran ve asgari kira değişirse gelir",
      "Yönetim sunumu (PowerPoint) ve rapor (PDF, Word)",
      "Denetçinin hazırladığı e-postaları onaylama",
    ],
    canApprove: true,
  },
  finans: {
    key: "finans",
    label: "Finans ve hukuk",
    focus: "Vadesi geçen kira, geç beyan cezası ve doğrulanmış eksik beyan için ihtar adaylarını, faiz ve ceza hesabıyla hazırlar.",
    steps: ["ozet", "hukuk", "simulasyon", "soru", "rapor", "onay"],
    capabilities: [
      "İhtar adayları: ödeme, beyan ve eksik beyan ihtarı",
      "Basit faiz ve sözleşmedeki cezai şart hesabı",
      "İhtarname ön yazısı ve kiracıya bildirim taslağı",
      "Kira yapısı senaryosu ve tahsilat etkisi",
      "Raporlar ve onaylı e-posta gönderimi",
    ],
    canApprove: true,
  },
  analist: {
    key: "analist",
    label: "Analist",
    focus: "Veri kalitesini ve model sonuçlarını inceler, analiz ve rapor taslağı hazırlar. Müşteriye gidecek e-postayı onaya sunar.",
    steps: ["veri", "analiz", "derin", "simulasyon", "soru", "rapor", "onay"],
    capabilities: [
      "Veri kalitesi puanı ve eksikler",
      "Tüm testlerin sonucu ve kontrol kaynağı kırılımı",
      "Mağaza dosyası ve ciro köprüsü",
      "Senaryo analizi ve soru-cevap",
      "Rapor ve sunum taslağı; e-postayı denetçi veya yönetimin onayına sunar",
    ],
    canApprove: false,
  },
  kiraci_magaza: null,
  kiraci_merkez: null,
  dis_denetci: null,
};

/** Rolün sihirbaz görünümü; kiracı ve dış denetçi için null (kiracı "Beyan asistanı"nı kullanır). */
export function personaFor(role: Role): Persona | null {
  return PERSONAS[role] ?? null;
}

/** İstenen adım görünümde yoksa ilk adım. */
export function resolveStep(persona: Persona, raw: string | null | undefined): WizardStep {
  const s = raw as WizardStep;
  return persona.steps.includes(s) ? s : persona.steps[0];
}

/** Adımlar mağaza seçimi ister mi (derin denetim, mağaza bazlı yazışma). */
export const STEP_NEEDS_STORE: Partial<Record<WizardStep, boolean>> = { derin: true };

/** E-posta alıcı grupları. */
export const AUDIENCES = {
  yonetim: "AVM yönetimi (müşteri)",
  kiraci: "Kiracı",
  hukuk: "Hukuk / avukat",
  ic: "İç ekip",
} as const;
export type Audience = keyof typeof AUDIENCES;

export const DRAFT_KINDS = {
  yonetim_ozeti: "Yönetime denetim sonuçları",
  bulgu_bildirimi: "Kiracıya bulgu bildirimi",
  belge_talebi: "Kiracıdan belge talebi",
  ihtar_on_yazisi: "Avukata ihtar ön yazısı",
  toplanti: "Kapanış toplantısı daveti",
  serbest: "Serbest e-posta",
} as const;
export type DraftKind = keyof typeof DRAFT_KINDS;

export const ATTACHMENTS = {
  rapor_docx: "Denetim raporu (Word)",
  sunum_pptx: "Yönetim sunumu (PowerPoint)",
  calisma_xlsx: "Çalışma kâğıdı (Excel)",
  magaza_docx: "Mağaza denetim notu (Word)",
} as const;
export type AttachmentKind = keyof typeof ATTACHMENTS;

export const DRAFT_STATUS = {
  taslak: { label: "Taslak", tone: "neutral" },
  onay_bekliyor: { label: "Onay bekliyor", tone: "warn" },
  gonderildi: { label: "Gönderildi", tone: "good" },
  hata: { label: "Gönderilemedi", tone: "critical" },
  reddedildi: { label: "Düzeltme istendi", tone: "serious" },
  iptal: { label: "İptal", tone: "neutral" },
} as const;
export type DraftStatus = keyof typeof DRAFT_STATUS;

/** Taslak düzenlenebilir mi (gönderilmiş veya iptal edilmiş taslak değişmez). */
export const isEditable = (s: string) => s === "taslak" || s === "onay_bekliyor" || s === "reddedildi" || s === "hata";
