/**
 * İstatistiksel denetim testleri: her test bir mağaza için belirli bir dönemi değerlendirir ve
 * "normal / izle / şüpheli" sonucu üretir. Sonuçlar analiz çalıştırmasıyla birlikte test_results
 * tablosuna yazılır; kural motorundaki bulgulardan ayrıdır ve risk skoruna doğrudan eklenmez
 * (regresyon testi hariç: o, R30 kuralı olarak bulguya da dönüşür).
 */
export type TestStatus = "normal" | "izle" | "supheli" | "yetersiz_veri";

export const STAT_TESTS = {
  regresyon: {
    label: "Regresyon güven aralığı",
    short: "Regresyon",
    description:
      "Beklenen ciro; ziyaretçi, AYD endeksi, kategori TÜFE'si, takvim ve hava ile kurulan sabit etkili log-log regresyondan gelir. Beyan %95 tahmin aralığının altında kalan aylar sayılır.",
  },
  korelasyon: {
    label: "Ziyaretçi–ciro korelasyonu",
    short: "Korelasyon",
    description:
      "Günlük Z raporu cirosu ile AVM ziyaretçisi arasındaki korelasyon ve esneklik, ay içi sapmalar üzerinden (enflasyon ve mevsim etkisi ayrılarak) hesaplanır ve aynı kategorideki mağazalarla kıyaslanır.",
  },
  egilim: {
    label: "Sektör eğilimi (AYD) kıyası",
    short: "Eğilim",
    description:
      "Son 6 ayın beyanı geçen yılın aynı aylarına göre büyümesi; AYD m² ciro endeksi, AVM ziyaretçisi ve kategori TÜFE'sindeki değişimle ve kategori emsalleriyle kıyaslanır.",
  },
  iade_iptal: {
    label: "İade, iptal ve indirim analizi",
    short: "İade/iptal",
    description: "Son 12 ayın iade ve indirim oranı (beyan) ile fiş iptal oranı (Z raporu) kategori emsalleriyle kıyaslanır; son 3 aydaki sıçrama ayrıca aranır.",
  },
  benford: {
    label: "Benford ve tutar örüntüsü",
    short: "Benford",
    description:
      "Z raporu tutarlarında ilk basamak (Benford) ve son iki basamak dağılımı, yuvarlak tutar sıklığı ve serinin 'fazla düzgün' olup olmadığı istatistiksel olarak sınanır.",
  },
  operasyonel: {
    label: "Operasyonel göstergeler",
    short: "Operasyonel",
    description: "Ciro / elektrik tüketimi, ciro / kayıtlı kasa (ÖKC) ve ciro / SGK'lı çalışan oranları kategori emsalleriyle kıyaslanır.",
  },
  esik_yigilma: {
    label: "Kira eşiği altında yığılma",
    short: "Eşik",
    description: "Sözleşme cirosunun ciro kirası eşiğinin (ve kademe sınırlarının) hemen altında toplanıp toplanmadığı binom testiyle sınanır.",
  },
  risk_gecmisi: {
    label: "Kiracı risk geçmişi",
    short: "Geçmiş",
    description: "Kiracının son 24 aydaki kesin bulguları, doğrulanan vakaları, geç beyanları; diğer AVM'lerdeki mağazaları ve aynı ortaklık grubundaki şirketlerin sicili.",
  },
} as const;

export type StatTestCode = keyof typeof STAT_TESTS;
export const STAT_TEST_CODES = Object.keys(STAT_TESTS) as StatTestCode[];

export type TestResult = {
  unitId: number;
  code: StatTestCode;
  periodStart: string;
  periodEnd: string;
  status: TestStatus;
  /** 0–1 şiddet (şüpheli sonuçlar arasında sıralama için). */
  score: number;
  metric: number | null;
  metrics: Record<string, unknown>;
  message: string;
};

export const STATUS_LABELS: Record<TestStatus, string> = {
  normal: "Normal",
  izle: "İzle",
  supheli: "Şüpheli",
  yetersiz_veri: "Veri yetersiz",
};

export const statusRank = (s: TestStatus) => ({ supheli: 3, izle: 2, normal: 1, yetersiz_veri: 0 })[s];

export const worst = (xs: TestStatus[]): TestStatus => xs.reduce<TestStatus>((a, b) => (statusRank(b) > statusRank(a) ? b : a), "yetersiz_veri");
