/**
 * Belge mutabakatı: denetçinin kiracıdan topladığı belgeler ve bunlardan ciroya ulaşma yolu.
 *
 * Rol:
 *   kaynak     → bağımsız bir ciro tutarı verir; beyanla kıyaslanır ve "denetim cirosu" adayıdır.
 *   tahmin     → ciroyu dolaylı tahmin eder (alış ve brüt kâr); yalnız sinyal üretir.
 *   alt_sinir  → ciro en az bu kadar olmalıdır (Form Bs).
 *   ek_satis   → ÖKC dışında kalan satış; yeniden hesaplanan ciroya eklenir.
 *   kontrol    → bir ödeme veya iade kırılımını doğrular.
 *   bilgi      → testlere girdi (SGK çalışan sayısı).
 */
export type DocRole = "kaynak" | "tahmin" | "alt_sinir" | "ek_satis" | "kontrol" | "bilgi";

export type DocKindSpec = {
  label: string;
  group: string;
  role: DocRole;
  amountLabel: string;
  rateLabel?: string;
  rateHint?: string;
  vatIncluded: boolean; // tutar varsayılan olarak KDV dahil mi
  counterpartyLabel?: string;
  description: string;
};

export const DOC_KINDS = {
  muhasebe_600: {
    label: "e-Defter / mizan: 600 Yurt İçi Satışlar",
    group: "Muhasebe",
    role: "kaynak",
    amountLabel: "Mağazanın 600 hesap bakiyesi (aylık, KDV hariç)",
    vatIncluded: false,
    description: "Mağaza bazlı 600 hesap hareketi beyanla kıyaslanır; mağaza kırılımı yoksa mizan oranlanır.",
  },
  muhasebe_610: {
    label: "e-Defter / mizan: 610 Satıştan İadeler",
    group: "Muhasebe",
    role: "kontrol",
    amountLabel: "610 hesap bakiyesi (aylık, KDV hariç)",
    vatIncluded: false,
    description: "İadelerin 600 hesaba oranı ve beyandaki iadelerle tutarlılığı sınanır.",
  },
  kdv_beyannamesi: {
    label: "KDV beyannamesi matrahı",
    group: "Vergi",
    role: "kaynak",
    amountLabel: "Teslim ve hizmetlerin matrahı (KDV hariç)",
    rateLabel: "Mağazanın payı",
    rateHint: "Tek mağazalı kiracıda 1. Çok mağazada mizan, m² veya POS payı ile oranlanır.",
    vatIncluded: false,
    description: "Beyannamedeki matrah × mağaza payı, beyan edilen ciroyu karşılamalıdır.",
  },
  ba_bs: {
    label: "Form Bs (mal ve hizmet satışları)",
    group: "Vergi",
    role: "alt_sinir",
    amountLabel: "Bs formundaki toplam (KDV hariç)",
    rateLabel: "Mağazanın payı",
    rateHint: "Faturası mağazadan kesilen kurumsal satışların payı; bilinmiyorsa 1.",
    vatIncluded: false,
    description: "Bs, 5.000 TL'yi aşan faturalı satışları gösterir; mağaza cirosu bu tutarın altında olamaz.",
  },
  franchise_raporu: {
    label: "Franchise veren satış raporu",
    group: "Franchise",
    role: "kaynak",
    amountLabel: "Franchise verenin merkez POS'undaki mağaza satışı",
    vatIncluded: true,
    counterpartyLabel: "Franchise veren",
    description: "Franchise veren aynı ciroyu kendi sisteminden izler; aylık beyanla birebir eşleşmelidir.",
  },
  royalty: {
    label: "Royalty faturası",
    group: "Franchise",
    role: "kaynak",
    amountLabel: "Royalty faturası tutarı (KDV hariç)",
    rateLabel: "Royalty oranı",
    rateHint: "Franchise sözleşmesindeki oran, ör. 0,06.",
    vatIncluded: false,
    counterpartyLabel: "Franchise veren",
    description: "Royalty ÷ oran = franchise verene bildirilen ciro. AVM beyanından yüksekse iki taraftan birine eksik bildirim vardır.",
  },
  reklam_fonu: {
    label: "Reklam fonu katkısı",
    group: "Franchise",
    role: "kaynak",
    amountLabel: "Reklam fonu faturası (KDV hariç)",
    rateLabel: "Reklam fonu oranı",
    rateHint: "Ör. 0,02.",
    vatIncluded: false,
    counterpartyLabel: "Franchise veren",
    description: "Ciro yüzdesiyle ödenen reklam fonu, royalty'den bağımsız ikinci bir çapraz kontroldür.",
  },
  alis_faturasi: {
    label: "Alış faturaları (brüt kâr testi)",
    group: "Alış",
    role: "tahmin",
    amountLabel: "Satılan malın maliyeti: dönem alımları ± stok değişimi (KDV hariç)",
    rateLabel: "Sektör brüt kâr marjı",
    rateHint: "Ör. giyim 0,55; yeme-içme 0,65; elektronik 0,18; market 0,22.",
    vatIncluded: false,
    description: "Beklenen ciro = maliyet ÷ (1 − marj). Beyan bunun çok altındaysa satışın bir kısmı kayda girmemiş olabilir.",
  },
  e_fatura: {
    label: "ÖKC dışı e-Arşiv / e-fatura satışları",
    group: "Satış kanalı",
    role: "ek_satis",
    amountLabel: "Mağaza adına ÖKC dışında kesilen satış faturaları (KDV hariç)",
    vatIncluded: false,
    description: "Fatura ile yapılan ve Z raporuna girmeyen satışlar yeniden hesaplanan ciroya eklenir.",
  },
  paket_servis: {
    label: "Paket servis platform hakedişi",
    group: "Satış kanalı",
    role: "ek_satis",
    amountLabel: "Platformdaki brüt sipariş tutarı (KDV dahil)",
    vatIncluded: true,
    counterpartyLabel: "Platform (Yemeksepeti, Getir, Trendyol Yemek…)",
    description: "Platform hakediş raporundaki satışlar ÖKC'den geçmiyorsa ciroya eklenir; geçiyorsa Z ile kıyaslanır.",
  },
  yemek_karti: {
    label: "Yemek kartı / hediye çeki tahsilatı",
    group: "Satış kanalı",
    role: "kontrol",
    amountLabel: "Sağlayıcı mutabakatındaki tahsilat (KDV dahil)",
    vatIncluded: true,
    counterpartyLabel: "Sağlayıcı (Sodexo/Pluxee, Multinet, Edenred, Setcard…)",
    description: "Bu tahsilatlar banka POS'unda görünmez; Z raporundaki 'diğer' ödemeleri karşılamalıdır. ÖKC dışındaysa ciroya eklenir.",
  },
  baska_unvan_fatura: {
    label: "Başka unvanla kesilen mağaza satışları",
    group: "Satış kanalı",
    role: "ek_satis",
    amountLabel: "Online şirketi, depo veya başka şube adına kesilen, mağazada teslim edilen satışlar (KDV hariç)",
    vatIncluded: false,
    counterpartyLabel: "Faturayı kesen şirket",
    description: "Ciro kaydırma: mağazadan teslim edilen ürünün faturası başka bir şirketten kesilmiştir; mağaza cirosuna eklenir.",
  },
  manuel_liste: {
    label: "Manuel ciro takip listesi",
    group: "Diğer",
    role: "kaynak",
    amountLabel: "Listedeki aylık toplam (KDV hariç)",
    vatIncluded: false,
    description: "Mağazanın kendi tuttuğu liste; çoğu zaman en dürüst kaynaktır.",
  },
  banka_ekstresi: {
    label: "Banka ekstresi (POS ve nakit)",
    group: "Banka",
    role: "bilgi",
    amountLabel: "Ekstredeki POS tahsilatı ve nakit yatırma toplamı",
    vatIncluded: true,
    description: "MT940 veya CSV olarak yüklenir; satırları POS ve nakit mutabakatında kullanılır.",
  },
  fis_dokumu: {
    label: "ÖKC fiş dökümü (EKÜ)",
    group: "Kasa",
    role: "bilgi",
    amountLabel: "Dökümdeki fişlerin toplamı",
    vatIncluded: true,
    description: "Fiş bazında saat ve iptal bilgisi; satış sonrası iptal analizi için yüklenir.",
  },
  sgk_personel: {
    label: "SGK bildirgesi: çalışan sayısı",
    group: "Operasyon",
    role: "bilgi",
    amountLabel: "Mağazada çalışan sigortalı sayısı",
    vatIncluded: false,
    description: "Operasyonel gösterge testinde ciro/çalışan oranı için kullanılır.",
  },
} as const satisfies Record<string, DocKindSpec>;

export type DocKind = keyof typeof DOC_KINDS;
export const DOC_KIND_CODES = Object.keys(DOC_KINDS) as DocKind[];
/** Elle tutar girilen belge türleri (banka ekstresi ve fiş dökümü dosya yüklemesiyle gelir). */
export const MANUAL_DOC_KINDS = DOC_KIND_CODES.filter((k) => k !== "banka_ekstresi" && k !== "fis_dokumu");

export type AuditDoc = {
  id: number;
  kind: DocKind;
  month: string; // dönem başı (ay)
  amount: number;
  rate: number | null;
  vatIncluded: boolean;
  outsideOkc: boolean;
  counterparty: string | null;
  /**
   * Fatura numarası ya da e-fatura ETTN (K03). Aynı numara yeniden yüklenirse öncekinin yerine geçer, farklı numaralı
   * belgeler toplanır. Numarasız belge o tür ve karşı taraf için aylık toplam sayılır.
   */
  documentNo?: string | null;
};

/** Belge numarasının karşılaştırma biçimi: boşluk ve büyük/küçük harf farkı aynı belgeyi ayırmaz. */
export const normalizeDocumentNo = (raw: unknown) => (typeof raw === "string" ? raw.replace(/\s+/g, "").toLocaleUpperCase("tr-TR").slice(0, 80) : "") || null;

/** Belgenin ima ettiği KDV hariç ciro (veya ek satış). */
export function docNet(doc: AuditDoc, vatRate: number): number | null {
  const spec = DOC_KINDS[doc.kind];
  const net = doc.vatIncluded ? doc.amount / (1 + vatRate) : doc.amount;
  switch (doc.kind) {
    case "kdv_beyannamesi":
    case "ba_bs":
      return net * (doc.rate ?? 1);
    case "royalty":
    case "reklam_fonu":
      return doc.rate && doc.rate > 0 ? net / doc.rate : null;
    case "alis_faturasi":
      return doc.rate != null && doc.rate < 1 ? net / (1 - doc.rate) : null;
    case "sgk_personel":
      return null;
    default:
      return spec.role === "bilgi" ? null : net;
  }
}
