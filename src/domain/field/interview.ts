/**
 * Kiracı görüşmesi: satış, indirim, iade ve kayıt süreçlerini anlamak için hazır soru listesi.
 * Bazı cevaplar kontrol zaafı ya da doğrudan risk işaretidir; bunlar bulguya çevrilir ve vaka dosyasına girer.
 */
import type { Certainty } from "@/domain/analytics/types";
import type { FieldFinding } from "./mystery-shopper";

export type QuestionType = "secim" | "sayi" | "metin";

export type Question = {
  code: string;
  section: string;
  text: string;
  type: QuestionType;
  options?: Record<string, string>;
  /** Riskli cevaplar: seçenek → bulgu. Sayı sorularında `numeric` ile değerlendirilir. */
  risk?: Record<string, { certainty: Certainty; severity: number; finding: string }>;
  numeric?: (value: number, ctx: InterviewContext) => { certainty: Certainty; severity: number; finding: string } | null;
  hint?: string;
};

export type InterviewContext = { registeredRegisters: number; registeredPos: number; franchise: boolean };

const YN = { evet: "Evet", kismen: "Kısmen", hayir: "Hayır" };

export const INTERVIEW_SECTIONS = ["Satış ve kasa", "Satış kanalları", "İndirim", "İade ve iptal", "Kayıt ve raporlama", "Stok ve nakit"] as const;

export const QUESTIONS: Question[] = [
  {
    code: "G01",
    section: "Satış ve kasa",
    text: "Her satışta ÖKC fişi veya e-Arşiv fatura düzenleniyor mu?",
    type: "secim",
    options: YN,
    risk: {
      kismen: { certainty: "guclu", severity: 0.8, finding: "Kiracı her satışta belge düzenlenmediğini kabul etti." },
      hayir: { certainty: "kesin", severity: 1, finding: "Kiracı satışların bir kısmının belgesiz yapıldığını kabul etti." },
    },
  },
  {
    code: "G02",
    section: "Satış ve kasa",
    text: "Mağazada kaç ÖKC (yazarkasa) kullanılıyor?",
    type: "sayi",
    numeric: (v, c) => (v > c.registeredRegisters ? { certainty: "guclu", severity: 0.8, finding: `Kiracı ${v} kasa kullandığını söyledi; sistemde ${c.registeredRegisters} ÖKC kayıtlı.` } : null),
  },
  {
    code: "G03",
    section: "Satış ve kasa",
    text: "Kaç banka POS cihazı kullanılıyor, hangi şirket adına kayıtlı?",
    type: "secim",
    options: { kiraci: "Hepsi kiracı adına", baska: "Bir kısmı başka şirket adına (grup şirketi, merkez, şahıs)", bilinmiyor: "Bilmiyor" },
    risk: {
      baska: { certainty: "kesin", severity: 1, finding: "Mağazada başka şirket adına kayıtlı POS kullanılıyor: kartlı tahsilat kiracının cirosuna girmiyor." },
      bilinmiyor: { certainty: "zayif", severity: 0.4, finding: "POS cihazlarının kime kayıtlı olduğu bilinmiyor." },
    },
  },
  {
    code: "G04",
    section: "Satış kanalları",
    text: "Online, telefon veya mağazadan teslim siparişler nasıl faturalanıyor?",
    type: "secim",
    options: { magaza: "Mağazanın ÖKC'si / faturasıyla", merkez: "Merkez e-fatura, mağaza kodlu", online_sirket: "Online satış şirketi adına", depo: "Depo veya başka şube adına", yok: "Bu tür satış yok" },
    risk: {
      online_sirket: { certainty: "guclu", severity: 0.9, finding: "Mağazadan teslim edilen siparişler online şirketi adına faturalanıyor (ciro kaydırma riski)." },
      depo: { certainty: "guclu", severity: 0.9, finding: "Mağaza satışları depo veya başka şube adına faturalanıyor (ciro kaydırma riski)." },
    },
  },
  {
    code: "G05",
    section: "Satış kanalları",
    text: "Paket servis platformlarından (Yemeksepeti, Getir, Trendyol Yemek vb.) satış var mı, nasıl kayda alınıyor?",
    type: "secim",
    options: { yok: "Platform satışı yok", okc: "Her sipariş ÖKC'den geçiyor", e_arsiv: "e-Arşiv fatura ile", kayitsiz: "Ayrıca kayda alınmıyor" },
    risk: { kayitsiz: { certainty: "kesin", severity: 1, finding: "Paket servis platform satışları kayda alınmıyor; hakediş raporları beyana eklenmeli." } },
    hint: "Platform hakediş raporlarını isteyin.",
  },
  {
    code: "G06",
    section: "Satış kanalları",
    text: "Yemek kartı ve hediye çeki tahsilatları nasıl kaydediliyor?",
    type: "secim",
    options: { okc: "ÖKC'de ayrı ödeme tipi", ayri: "Ayrı listede, ÖKC dışında", yok: "Kabul edilmiyor" },
    risk: { ayri: { certainty: "guclu", severity: 0.8, finding: "Yemek kartı / hediye çeki tahsilatları ÖKC dışında tutuluyor; banka POS'unda da görünmez." } },
  },
  {
    code: "G07",
    section: "İndirim",
    text: "İndirim yetkisi kimde, her indirim için onay kaydı tutuluyor mu?",
    type: "secim",
    options: YN,
    risk: { hayir: { certainty: "zayif", severity: 0.6, finding: "İndirimler onay kaydı olmadan uygulanıyor." }, kismen: { certainty: "zayif", severity: 0.3, finding: "İndirim onay kaydı kısmen tutuluyor." } },
  },
  {
    code: "G08",
    section: "İndirim",
    text: "Personel satışları, ikramlar ve kampanya hediyeleri ÖKC'ye giriyor mu?",
    type: "secim",
    options: YN,
    risk: { hayir: { certainty: "zayif", severity: 0.5, finding: "Personel satışları ve ikramlar kayda girmiyor." } },
  },
  {
    code: "G09",
    section: "İade ve iptal",
    text: "İadelerde ÖKC'de iade belgesi veya gider pusulası düzenleniyor mu?",
    type: "secim",
    options: YN,
    risk: { hayir: { certainty: "guclu", severity: 0.8, finding: "İadeler belgesiz yapılıyor; beyandaki iadeler doğrulanamaz." }, kismen: { certainty: "zayif", severity: 0.4, finding: "İadelerin bir kısmı belgesiz." } },
  },
  {
    code: "G10",
    section: "İade ve iptal",
    text: "Fiş iptalini kim yapıyor, yönetici onayı gerekiyor mu?",
    type: "secim",
    options: { yonetici: "Yalnız yönetici onayıyla", kasiyer: "Kasiyer kendisi yapabiliyor" },
    risk: { kasiyer: { certainty: "zayif", severity: 0.5, finding: "Kasiyer onaysız fiş iptal edebiliyor (satış sonrası iptal riski)." } },
  },
  {
    code: "G11",
    section: "İade ve iptal",
    text: "Gün sonunda iptal ve iade listesi kontrol ediliyor mu?",
    type: "secim",
    options: YN,
    risk: { hayir: { certainty: "zayif", severity: 0.4, finding: "İptal ve iade listesi gün sonunda kontrol edilmiyor." } },
  },
  {
    code: "G12",
    section: "Kayıt ve raporlama",
    text: "AVM'ye verilen aylık beyan hangi kaynaktan hazırlanıyor?",
    type: "secim",
    options: { z: "Z raporları toplamından", muhasebe: "Muhasebe kayıtlarından", pos: "Banka POS toplamından", tahmin: "Tahmini / yuvarlanmış tutar" },
    risk: {
      pos: { certainty: "guclu", severity: 0.7, finding: "Beyan banka POS toplamından hazırlanıyor: nakit ve yemek kartı satışları beyana girmiyor olabilir." },
      tahmin: { certainty: "guclu", severity: 0.9, finding: "Beyan belgeye dayanmadan, tahmini tutarla hazırlanıyor." },
    },
  },
  {
    code: "G13",
    section: "Kayıt ve raporlama",
    text: "Mağazada elle tutulan bir ciro takip listesi var mı?",
    type: "secim",
    options: { evet: "Var", hayir: "Yok" },
    hint: "Varsa bir kopyasını isteyin ve ciro yeniden hesaplama ekranında mağazanın belgelerine ekleyin.",
  },
  {
    code: "G14",
    section: "Kayıt ve raporlama",
    text: "Muhasebede satışlar mağaza bazında ayrı izleniyor mu (600 hesabın mağaza kırılımı)?",
    type: "secim",
    options: YN,
    risk: { hayir: { certainty: "zayif", severity: 0.5, finding: "Satışlar muhasebede mağaza bazında ayrışmıyor; e-Defter mutabakatı için oranlama gerekecek." } },
  },
  {
    code: "G15",
    section: "Kayıt ve raporlama",
    text: "Franchise verene ciro raporu gönderiliyor mu, royalty hangi ciro üzerinden ödeniyor?",
    type: "secim",
    options: { ayni: "AVM beyanıyla aynı ciro", farkli: "Farklı bir ciro (ör. KDV dahil, online dahil)", degil: "Franchise değil" },
    risk: { farkli: { certainty: "guclu", severity: 0.6, finding: "Franchise verene bildirilen ciro AVM beyanından farklı tanımda; royalty faturalarıyla mutabakat gerekli." } },
  },
  {
    code: "G16",
    section: "Stok ve nakit",
    text: "Stok takibi nasıl yapılıyor?",
    type: "secim",
    options: { barkod: "Barkodlu sistem", manuel: "Elle / defter", yok: "Takip yok" },
    risk: { yok: { certainty: "zayif", severity: 0.6, finding: "Stok takibi yapılmıyor; alış–satış mutabakatı kurulamaz." }, manuel: { certainty: "zayif", severity: 0.3, finding: "Stok takibi elle yapılıyor." } },
  },
  {
    code: "G17",
    section: "Stok ve nakit",
    text: "Nakit hasılat bankaya hangi sıklıkla yatırılıyor?",
    type: "secim",
    options: { gunluk: "Her gün", haftalik: "Haftalık", duzensiz: "Düzensiz / yatırılmıyor" },
    risk: { duzensiz: { certainty: "zayif", severity: 0.5, finding: "Nakit hasılat düzenli yatırılmıyor; nakit izi sürülemez." } },
  },
  {
    code: "G18",
    section: "Stok ve nakit",
    text: "Görüşmede dikkat çeken diğer hususlar",
    type: "metin",
  },
];

export type InterviewAnswers = Record<string, { answer: string; note?: string }>;

export function evaluateInterview(answers: InterviewAnswers, ctx: InterviewContext): { findings: FieldFinding[]; score: number; answered: number } {
  const findings: FieldFinding[] = [];
  let answered = 0;
  for (const q of QUESTIONS) {
    const a = answers[q.code];
    if (!a || a.answer === "") continue;
    answered++;
    let hit: { certainty: Certainty; severity: number; finding: string } | null | undefined = null;
    if (q.type === "secim") hit = q.risk?.[a.answer];
    if (q.type === "sayi" && q.numeric && Number.isFinite(Number(a.answer))) hit = q.numeric(Number(a.answer), ctx);
    if (q.code === "G15" && !ctx.franchise && a.answer === "degil") hit = null;
    if (hit) findings.push({ code: q.code, certainty: hit.certainty, severity: hit.severity, title: q.text, message: a.note ? `${hit.finding} Not: ${a.note}` : hit.finding });
  }
  const w = { kesin: 1, guclu: 0.4, zayif: 0.12 } as const;
  const score = 1 - findings.reduce((p, f) => p * (1 - w[f.certainty] * f.severity), 1);
  return { findings, score: Math.round(score * 1000) / 1000, answered };
}
