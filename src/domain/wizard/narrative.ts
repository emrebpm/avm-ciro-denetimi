/**
 * Sihirbazın metinleri (demo modu): bilgi föyündeki rakamlardan kurallarla yazılan Türkçe denetçi dili.
 * Claude bağlıysa aynı föy modele gider ve metni o yazar (src/server/wizard/ai.ts); bu dosyadaki metinler
 * hem demo cevabıdır hem de yapay zekâ yanıt vermezse yedektir. Rakam yalnız föyden alınır.
 */
import { DOC_LABEL, suggestDocuments } from "@/domain/case-flow";
import { GRADE_LABEL } from "@/domain/scorecard";
import { SIGNAL_ACTION_LABELS, SIGNAL_SOURCE_LABELS } from "@/domain/signals/types";
import { addMonths, addDays } from "@/lib/dates";
import { formatDate, formatMonth, formatPercent, formatTL } from "@/lib/format";
import { possessive, withPeriod } from "@/lib/tr";
import type { PortfolioFacts, SignalLite, StoreDossier, StoreLine } from "./facts";

const tl = (v: number) => formatTL(Math.round(v));
const pct = (v: number | null, d: 0 | 1 = 1) => formatPercent(v, d);
const spct = (v: number | null) => formatPercent(v, 1, true);
const cap = (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);
export const storeName = (s: Pick<StoreLine, "brand" | "unit" | "mall">) => `${s.brand} (${s.mall} ${s.unit})`;

/* ------------------------------------------------------------------ */
/* Kontrol kodu rehberi: neden şüpheli, ne kontrol edilmeli             */
/* ------------------------------------------------------------------ */

type Guide = { why: string; check: string[]; ask: string[] };

/** Kontrol kodunun sade dille açıklaması, denetim adımları ve kiracıya sorulacaklar. */
const CODE_GUIDE: Record<string, Guide> = {
  R01: {
    why: "Bankanın POS cihazından geçen kartlı satış, kiracının beyan ettiği toplam cirodan yüksek. Kartlı satış toplam satışın yalnız bir parçası olduğuna göre beyan en az bu tutar kadar olmalıydı.",
    check: ["Banka POS ekstresini aylık beyanla gün gün karşılaştırın", "Ekstredeki üye işyeri numaralarının (VKN) kiracıya ait olduğunu doğrulayın"],
    ask: ["Ekstrede görünen ve beyana girmeyen kart tahsilatları hangi satışlara ait?", "Mağazada başka bir şirkete ait POS cihazı kullanılıyor mu?"],
  },
  R02: {
    why: "Yazar kasanın (ÖKC) gün sonu Z raporlarının toplamı beyandan yüksek. Z raporu mali belgedir; aradaki fark beyana girmemiş satış demektir.",
    check: ["Eksik günlerin Z raporlarını isteyin", "Z toplamını beyanla ay ay mutabık edin"],
    ask: ["Z raporu toplamıyla beyan arasındaki fark neyden kaynaklanıyor?", "Beyanda düşülen ve Z raporunda olmayan bir kalem (iade, indirim) var mı?"],
  },
  R03: {
    why: "Bankadaki POS tahsilatı, Z raporunda kart olarak gösterilen tutardan yüksek. Bir kısım kartlı satış yazar kasadan geçirilmemiş olabilir.",
    check: ["POS ekstresi ile Z raporu kart kırılımını gün gün eşleştirin", "Kasadan geçmeyen POS işlemlerinin fişlerini isteyin"],
    ask: ["Kasa dışında POS ile alınan ödeme (kapora, paket, etkinlik) var mı?"],
  },
  R04: {
    why: "Z raporu sıra numaralarında boşluk ya da tekrar var. Atlanan numaralar raporu iletilmeyen günlere işaret eder.",
    check: ["ÖKC mali hafıza raporunu isteyin", "Eksik sıra numaralarına ait günleri belirleyin"],
    ask: ["Eksik Z numaralarına ait günlerde kasa çalıştı mı, raporlar nerede?"],
  },
  R05: {
    why: "Z raporundaki kümülatif toplamın artışı, günlük toplamla uyuşmuyor. Bazı günlerin satışı ayrı bir raporla ya da hiç bildirilmemiş olabilir.",
    check: ["Mali hafıza raporuyla kümülatif toplamı doğrulayın"],
    ask: ["Kasa sıfırlama ya da servis işlemi yapıldı mı?"],
  },
  R06: {
    why: "Beyandaki fiş adedi Z raporlarıyla uyuşmuyor. Fiş sayısı ile ciro birlikte düşüyorsa satış kayıt dışı kalıyor olabilir.",
    check: ["Z raporlarındaki fiş adetlerini toplayın ve beyanla karşılaştırın"],
    ask: ["Fiş adedi hangi kaynaktan beyan edildi?"],
  },
  R07: {
    why: "Mağaza faal olduğu hâlde aylık beyan süresi geçmesine karşın verilmedi. Beyan gelmediği için ciro kirası hesaplanamıyor ve yalnız asgari kira tahakkuk ediyor.",
    check: ["Beyanı yazılı olarak isteyin", "Z raporlarıyla ciroyu belgeden yeniden hesaplayın", "Sözleşmedeki geç beyan cezasını uygulayın"],
    ask: ["Beyan neden verilmedi, ne zaman verilecek?"],
  },
  R08: {
    why: "Nakit tahsilatın payı kategorideki emsallerin çok altında. Nakit satışın bir kısmının beyana girmediği durumda tipik görünüm budur.",
    check: ["Tam gün satış gözlemi planlayın", "Gizli müşteri ile nakit alışverişte fiş verilip verilmediğini test edin"],
    ask: ["Nakit satışlar hangi kasadan geçiyor?", "Kasada nakit indirimi ya da fişsiz satış uygulaması var mı?"],
  },
  R25: {
    why: "Kartlı tahsilattan ve emsal nakit payından geri hesaplanan ciro, beyanı aşıyor.",
    check: ["POS ekstresini ve Z raporlarını birlikte isteyin"],
    ask: ["Kart dışı ödemelerin (nakit, yemek kartı) toplamı ne kadar?"],
  },
  R09: {
    why: "Beyan, mağazanın geçmişi, mevsim etkisi ve emsallerine göre beklenen aralığın altında kaldı.",
    check: ["Belge talebiyle Z raporlarını isteyin", "Ziyaretçi sayacı ve hava/takvim etkisini kontrol edin"],
    ask: ["Bu ayda satışları düşüren bir olay (tadilat, stok, personel) oldu mu?"],
  },
  R14: {
    why: "İade oranı kategori emsalinin belirgin üzerinde. Hayali iade, ciroyu kâğıt üzerinde düşürmenin bilinen yoludur.",
    check: ["İade fişlerini ve iade edilen ürünlerin stoğa girişini örnekleyin", "Satıştan hemen sonra yapılan iadeleri listeleyin"],
    ask: ["İade politikası ne, iadeler hangi onayla yapılıyor?"],
  },
  R16: {
    why: "Brüt satış eksi iade ve indirim, beyan edilen net ciroyla tutmuyor. Beyandaki kalemler kendi içinde tutarsız.",
    check: ["Beyanın dayandığı muhasebe dökümünü isteyin"],
    ask: ["Net ciroyu hesaplarken başka hangi kalemleri düştünüz?"],
  },
  R17: {
    why: "Metrekare başına satış, kategorideki emsallerin çok altında. Ticari zayıflık ya da eksik beyan olabilir; iki durumda da yakından izlenmeli.",
    check: ["Ziyaretçi ve dönüşüm verisini karşılaştırın", "Kiralama ekibiyle mağaza performansını görüşün"],
    ask: ["Satışların düşük kalmasının ticari nedeni ne?"],
  },
  R20: {
    why: "Beyan tutarlarında yuvarlak sayılar beklenenden sık. Rakamların belgeden değil tahminle yazıldığına işaret edebilir.",
    check: ["Beyanların dayandığı Z raporlarını isteyin"],
    ask: ["Beyan tutarları hangi belgeden alınıyor?"],
  },
  R23: {
    why: "Beyanlar sık sık geç veriliyor ya da düzeltiliyor. Disiplin eksikliği hem ceza konusu hem de risk göstergesidir.",
    check: ["Geç beyan cezasını sözleşmeye göre hesaplayın", "Düzeltme taleplerinin gerekçelerini inceleyin"],
    ask: ["Beyanı kim hazırlıyor, gecikmenin nedeni ne?"],
  },
  R24: {
    why: "Üç aylık ya da yıllık dönem beyanı, aynı dönemin aylık beyanlarının toplamından farklı. Hangisinin doğru olduğu belgeyle gösterilmeli.",
    check: ["KDV beyannamelerini ve YMM raporunu isteyin", "Farkın hangi aya ait olduğunu belirleyin"],
    ask: ["Dönem beyanı ile aylık beyanlar arasındaki fark nereden geliyor?"],
  },
  R10: {
    why: "Ziyaretçi başına ciro kalıcı olarak düştü. Mağazaya gelen kişi sayısı aynıyken ciro düşüyorsa satışın bir kısmı beyan dışı kalıyor olabilir.",
    check: ["Mağaza girişinde sayım (tam gün gözlem) yapın"],
    ask: ["Sepet ya da dönüşüm oranında bilinen bir değişiklik var mı?"],
  },
  R11: {
    why: "Beyanlar ciro kirası eşiğinin hemen altında toplanıyor. Ciro kirası doğmasın diye beyanın eşik altında tutulduğu durumlarda görülür.",
    check: ["Eşik altında kalan ayların Z raporlarını isteyin", "Ay sonu ile sonraki ay başındaki satışları karşılaştırın (ciro kaydırma)"],
    ask: ["Ay sonunda satışları sonraki aya kaydırma uygulaması var mı?"],
  },
  R30: {
    why: "Mağazanın beyanı, istatistiksel modelin %95 güven aralığının altında kaldı. Model geçmiş, mevsim ve emsal etkilerini ayıklayarak beklenen ciroyu verir.",
    check: ["Belge talebiyle Z raporlarını isteyin", "Modelin beklediği ile beyan arasındaki farkı belgeyle açıklatın"],
    ask: ["Beklenenin altında kalan ayda mağazada olağandışı bir durum var mıydı?"],
  },
  R31: {
    why: "Gizli müşteri ya da saha testinde kesin bulgu var (fiş verilmeden satış, başka işletmenin POS cihazı gibi).",
    check: ["Saha test tutanağını vakaya ekleyin", "Bulgunun tekrarını ikinci bir ziyaretle doğrulayın"],
    ask: ["Test sırasında fiş neden verilmedi?"],
  },
  R32: {
    why: "Denetçinin tam gün yaptığı satış gözleminden hesaplanan ciro, beyandan yüksek.",
    check: ["Gözlem gününün Z raporuyla gözlem sayımını karşılaştırın"],
    ask: ["Gözlem günü Z raporunda neden daha düşük satış görünüyor?"],
  },
  R33: {
    why: "Belge ya da banka mutabakatında (Z, POS ekstresi, muhasebe kaydı) beyandan yüksek ciro bulundu. Bulgu belgeye dayanır.",
    check: ["Mutabakat çalışma kâğıdını vakaya ekleyin", "Farkın kira etkisini tahakkuk taslağına aktarın"],
    ask: ["Mutabakatta çıkan farkı kabul ediyor musunuz, düzeltme beyanı verecek misiniz?"],
  },
  R34: {
    why: "Muhasebe kayıtlarında (KDV matrahı, royalty, Ba/Bs) beyanla uyuşmayan güçlü bir işaret var.",
    check: ["İlgili muhasebe belgesini (KDV beyannamesi, royalty faturası) isteyin"],
    ask: ["Muhasebe kayıtlarındaki mağaza payı nasıl hesaplanıyor?"],
  },
  R50: {
    why: "Mağaza üzerinden yapılan omnikanal (online, paket servis, mağazadan teslim) satışlar beyana eklenmemiş. Sözleşme ciro tanımına göre bu satışlar ciroya dahildir.",
    check: ["Platform raporlarını (paket servis, e-ticaret) isteyin", "Sözleşmedeki kanal hükmünü kontrol edin"],
    ask: ["Mağazadan teslim edilen online siparişler beyana dahil mi?"],
  },
  "OMN-1": {
    why: "Mağazaya bağlı omnikanal satışlar sözleşmeye göre ciroya dahil, ama beyanda görünmüyor.",
    check: ["Kanal raporlarını isteyin ve beyanla karşılaştırın"],
    ask: ["Online siparişler hangi mağazaya kaydediliyor?"],
  },
};

const SOURCE_GUIDE: Record<string, Guide> = {
  istatistik: {
    why: "İstatistiksel test (Benford, eşik yığılması, regresyon, emsal) beyanın olağan dağılımdan saptığını gösteriyor. Tek başına kanıt değildir, belgeyle doğrulanmalıdır.",
    check: ["İlgili ayların Z raporlarını isteyin", "Testin işaretlediği ayları belgeyle karşılaştırın"],
    ask: ["İşaretlenen aylarda satışları etkileyen bir durum var mıydı?"],
  },
  saha: {
    why: "Saha kanıtında (fotoğraf, kasa kontrolü, gözlem) beyanla çelişen bir durum kaydedildi.",
    check: ["Saha kanıtını ve fotoğrafları vakaya ekleyin", "Gerekirse ikinci bir ziyaret planlayın"],
    ask: ["Saha ziyaretinde görülen durum için açıklamanız nedir?"],
  },
  mutabakat: CODE_GUIDE.R33,
  odeme: {
    why: "Kira ödemeleri vadesinde yapılmıyor ya da vadesi geçmiş bakiye var.",
    check: ["Açık faturaları ve tahsilat geçmişini çıkarın", "30 günü geçen tutarlar için ihtar sürecini değerlendirin"],
    ask: ["Ödeme gecikmesinin nedeni ne, ödeme planı önerebilir misiniz?"],
  },
  hukuk: {
    why: "Kiracı hakkında açık bir hukuki dosya (ihtar, dava, icra) var.",
    check: ["Dosyanın son durumunu hukuk birimiyle teyit edin"],
    ask: [],
  },
  sozlesme: {
    why: "Sözleşme maddelerinde denetimi zorlaştıran ya da riski artıran bir durum var.",
    check: ["Sözleşmenin ilgili maddesini kiralama ekibiyle gözden geçirin"],
    ask: [],
  },
  kural: {
    why: "Kural motorundaki kontrol, beyanla diğer veriler arasında tutarsızlık buldu.",
    check: ["İlgili ayların belgelerini isteyin"],
    ask: ["Beyan ile belgeler arasındaki fark için açıklamanız nedir?"],
  },
  omnikanal: CODE_GUIDE["OMN-1"],
};

export function guideFor(s: Pick<SignalLite, "code" | "source">): Guide {
  return CODE_GUIDE[s.code] ?? CODE_GUIDE[s.code.split("-")[0]] ?? SOURCE_GUIDE[s.source] ?? SOURCE_GUIDE.kural;
}

const CERTAINTY_TEXT = { kesin: "belgeye dayalı kesin bulgu", guclu: "güçlü işaret", zayif: "zayıf işaret" } as const;

/** Bir kontrol işaretinin sade dille açıklaması: ne bulundu, ne kadar kesin, ne tutar. */
export function explainSignal(s: SignalLite): string {
  const g = guideFor(s);
  const effect = s.rentEffect > 0 ? ` Bu işaretin tahmini kira etkisi ${tl(s.rentEffect)}.` : s.turnoverEffect > 0 ? ` Bu işaretin tahmini eksik beyanı ${tl(s.turnoverEffect)}.` : "";
  const months = s.months > 1 ? ` ${s.months} ayda tekrarladı.` : "";
  return `${g.why} Bu ${CERTAINTY_TEXT[s.certainty]} (${s.code}).${months}${effect}`;
}

/** Mağaza için "neden şüpheli" özeti: en güçlü 3 işaret, her biri bir cümle. */
export function whySuspicious(s: StoreLine): string[] {
  if (!s.signals.length) {
    const out: string[] = [];
    if (s.missing) out.push(`${s.missing} aylık beyan hiç verilmedi.`);
    if (s.oldestOverdueDays > 30) out.push(`${tl(s.overdue30)} kira 30 günden uzun süredir ödenmedi.`);
    if (s.churn >= 30) out.push(`Ayrılma olasılığı ${pct(s.churn / 100, 0)}: ${s.warnings[0] ?? "kira yükü ve ciro eğilimi zayıf"}.`);
    return out.length ? out : ["Kontrollerde işaret yok; finansal göstergeler kıyas aralığında."];
  }
  return s.signals.slice(0, 3).map((g) => `${g.code} ${g.title}: ${explainSignal(g)}`);
}

/** Mağaza denetim programı: işaretlere göre yapılacak işlemler (tekrarsız). */
export function auditProgram(s: StoreLine): { step: string; basis: string }[] {
  const out: { step: string; basis: string }[] = [];
  const seen = new Set<string>();
  for (const g of s.signals.slice(0, 6)) {
    for (const c of guideFor(g).check) {
      if (seen.has(c)) continue;
      seen.add(c);
      out.push({ step: c, basis: `${g.code} ${g.title}` });
    }
  }
  if (s.missing && !seen.has("Beyanı yazılı olarak isteyin")) out.push({ step: "Verilmeyen beyanları yazılı olarak isteyin", basis: `${s.missing} ay beyan yok` });
  if (s.late >= 2) out.push({ step: "Geç beyan cezasını sözleşmeye göre hesaplayıp tahakkuk taslağına ekleyin", basis: `${s.late} geç beyan` });
  if (s.oldestOverdueDays > 30) out.push({ step: "Vadesi geçen kira için ödeme ihtarı sürecini başlatın", basis: `${tl(s.overdue30)} açık bakiye` });
  out.push({ step: "Bulguları ve kira etkisini kapanış toplantısında kiracıyla paylaşın, tutanak alın", basis: "Denetim standardı" });
  return out;
}

/** Kiracı görüşmesinde sorulacaklar. */
export function interviewQuestions(s: StoreLine): string[] {
  const set = new Set<string>();
  for (const g of s.signals.slice(0, 5)) for (const q of guideFor(g).ask) set.add(q);
  if (s.yoy3 != null && s.yoy3 < -0.1) set.add(`Son üç ayda ciro geçen yıla göre ${spct(s.yoy3)} değişti. Bunun ticari nedeni ne?`);
  if (s.ocr != null && s.ocr > 0.15) set.add(`Kira/ciro oranınız ${pct(s.ocr)}. Kira yükü işletmeyi zorluyor mu?`);
  set.add("Satışlarınız hangi kasalardan ve hangi POS cihazlarından geçiyor? Listesini paylaşır mısınız?");
  set.add("Online, paket servis ya da kurumsal satışlar mağaza cirosuna nasıl yansıyor?");
  return [...set].slice(0, 8);
}

/** Mağaza için istenecek belgeler (vaka akışındaki belge listesiyle aynı). */
export function documentsFor(s: StoreLine): string[] {
  return suggestDocuments(s.signals.map((g) => g.code)).map((d) => DOC_LABEL.get(d) ?? d);
}

/** Mağaza kararı: tek paragraf. */
export function storeVerdict(d: StoreDossier): string {
  const s = d.line;
  const parts: string[] = [];
  parts.push(`${storeName(s)} karne notu ${s.grade} (${GRADE_LABEL[s.grade].toLocaleLowerCase("tr")}, ${s.score} puan); kategorisindeki ${d.peers} mağaza arasında ${d.rank}. sırada.`);
  if (s.signals.length) {
    const top = s.signals[0];
    parts.push(`En güçlü işaret ${top.code} ${top.title.toLocaleLowerCase("tr")} (${CERTAINTY_TEXT[top.certainty]}).`);
  } else parts.push("Kontrollerde beyanla çelişen işaret yok.");
  if (d.bridge && d.bridge.gap > 0.5) {
    parts.push(`Belge ve banka mutabakatına göre son 12 ayda beyan ${tl(d.bridge.declared)}, denetlenmiş ciro ${tl(d.bridge.audited)}; fark ${tl(d.bridge.gap)}, ek kira ${tl(d.bridge.additionalRent)}.`);
  } else if (s.rentEffect > 0) {
    parts.push(`Tahmini eksik beyan ${tl(s.turnoverEffect)}, kira etkisi ${tl(s.rentEffect)}.`);
  }
  const penalty = d.lateDetail.reduce((a, l) => a + l.penalty, 0);
  if (penalty > 0) parts.push(`Geç beyan cezası sözleşmeye göre ${tl(penalty)} (${d.lateDetail.length} ay).`);
  if (s.oldestOverdueDays > 30) parts.push(`Vadesi 30 günü geçen kira ${tl(s.overdue30)}.`);
  parts.push(`Öneri: ${s.action.toLocaleLowerCase("tr")}. ${withPeriod(s.reason)}`);
  return parts.join(" ");
}

/** Mağaza için sonuç kararı (kapat / belge iste / saha / tam denetim / hukuk). */
export function decisionFor(s: StoreLine): { key: "kapat" | "belge" | "saha" | "tam" | "hukuk"; label: string; tone: "good" | "warn" | "serious" | "critical" } {
  if (s.actionKey === "ihtar" || (s.oldestOverdueDays > 30 && s.overdue30 > 0)) return { key: "hukuk", label: "Hukuka aktar", tone: "critical" };
  if (s.actionKey === "tam_denetim") return { key: "tam", label: "Tam kapsamlı denetim", tone: "critical" };
  if (s.actionKey === "yerinde_denetim") return { key: "saha", label: "Saha denetimi yap", tone: "serious" };
  if (s.actionKey === "belge_iste" || s.actionKey === "ceza" || s.missing) return { key: "belge", label: "Belge iste", tone: "warn" };
  return { key: "kapat", label: "Kapat, izlemeye devam", tone: "good" };
}

/* ------------------------------------------------------------------ */
/* Portföy (AVM) düzeyi                                                 */
/* ------------------------------------------------------------------ */

const mallText = (f: PortfolioFacts) => (f.mallNames.length === 1 ? f.mallNames[0] : `${f.mallNames.length} AVM (${f.mallNames.join(", ")})`);

export function flaggedStores(f: PortfolioFacts) {
  return f.stores.filter((s) => s.certain || s.risk >= 30 || s.grade === "D" || s.grade === "E");
}

/** Yönetici özeti: başlık, paragraflar ve ilk beş eylem. */
export function executiveSummary(f: PortfolioFacts): { headline: string; paragraphs: string[]; bullets: string[] } {
  const flagged = flaggedStores(f);
  const certain = f.stores.filter((s) => s.certain).length;
  const headline = f.hasData
    ? `${formatMonth(f.month)}: ${f.totals.leases} sözleşmeden ${possessive(String(flagged.length))} müdahale gerektiriyor; tahmini kira etkisi ${tl(f.totals.rentEffect)}.`
    : "Henüz denetlenecek beyan verisi yok.";
  if (!f.hasData) return { headline, paragraphs: ["Kiracılar aylık beyan verdikçe sihirbaz analizleri çalıştırır. Önce sözleşmeleri ve beyanları içe aktarın."], bullets: [] };
  const p: string[] = [];
  p.push(
    `${mallText(f)} için son kapanan ay ${formatMonth(f.month)}. Net ciro ${tl(f.kpi.monthNet)}${f.kpi.monthYoy != null ? `, geçen yılın aynı ayına göre ${spct(f.kpi.monthYoy)}` : ""}. Beyan beklenen ${f.kpi.expected} sözleşmeden ${f.kpi.declared} beyan geldi; zamanında beyan oranı ${pct(f.kpi.onTimeShare, 0)}. Beyan edilen cironun ${possessive(pct(f.kpi.evidenceShare, 0))} Z raporu ya da banka POS kaydıyla destekleniyor.`,
  );
  const topSource = [...f.bySource].sort((a, b) => b.rentEffect - a.rentEffect)[0];
  p.push(
    `Kontroller ${flagged.length} mağazada işaret üretti; ${certain ? `${possessive(String(certain))} belgeye dayalı kesin bulgu taşıyor` : "hiçbirinde henüz kesin bulgu yok"}. Son 12 ayın tahmini kira etkisi ${tl(f.totals.rentEffect)}${topSource && topSource.rentEffect > 0 ? `; en büyük pay ${SIGNAL_SOURCE_LABELS[topSource.source].toLocaleLowerCase("tr")} kontrollerinden (${tl(topSource.rentEffect)})` : ""}.`,
  );
  if (f.totals.overdue > 0) {
    p.push(`Vadesi geçmiş kira bakiyesi ${tl(f.totals.overdue)}; bunun ${tl(f.totals.overdue30)} tutarındaki kısmı 30 günü aştı ve ödeme ihtarına konu olabilir.`);
  }
  const churn = f.stores.filter((s) => s.churn >= 30);
  if (churn.length) p.push(`${churn.length} mağazada önümüzdeki 12 ay için ayrılma olasılığı %30'un üzerinde; kiralama ekibinin konsept ve kira yapısını gözden geçirmesi önerilir.`);
  const bullets = portfolioActions(f).slice(0, 5).map((a) => `${a.title}: ${a.detail}`);
  return { headline, paragraphs: p, bullets };
}

export type PortfolioAction = { key: string; title: string; detail: string; count: number; amount: number; tone: "critical" | "serious" | "warn" | "neutral"; href: string };

/** "Ne yapmalıyız": önceliğe göre portföy eylemleri. */
export function portfolioActions(f: PortfolioFacts): PortfolioAction[] {
  const out: PortfolioAction[] = [];
  const certainAll = f.stores.filter((s) => s.certain && s.actionKey !== "izle");
  // Vakası açılmış kesin bulgular (kuyrukta olmayanlar) "vaka açın" yerine "sonuçlandırın" olarak gelir.
  const queued = new Set(f.certainQueue.map((q) => q.unit_id));
  const certain = certainAll.filter((s) => queued.has(s.unitId));
  const covered = certainAll.filter((s) => !queued.has(s.unitId));
  const names = (xs: StoreLine[]) => `${xs.slice(0, 3).map((s) => s.brand).join(", ")}${xs.length > 3 ? "…" : ""}`;
  if (certain.length) {
    const amount = certain.reduce((a, s) => a + s.rentEffect, 0);
    out.push({ key: "kesin", title: "Kesin bulgulu mağazalarda vaka açın", detail: `${certain.length} mağaza (${names(certain)}); kira etkisi ${tl(amount)}`, count: certain.length, amount, tone: "critical", href: "/denetim" });
  }
  if (covered.length) {
    const amount = covered.reduce((a, s) => a + s.rentEffect, 0);
    out.push({ key: "vaka", title: "Kesin bulgulu vakaları sonuçlandırın", detail: `${covered.length} mağaza (${names(covered)}); kira etkisi ${tl(amount)}`, count: covered.length, amount, tone: "critical", href: "/vakalar" });
  }
  const audit = f.stores.filter((s) => !s.certain && (s.actionKey === "tam_denetim" || s.actionKey === "yerinde_denetim"));
  if (audit.length) {
    const amount = audit.reduce((a, s) => a + s.rentEffect, 0);
    const gap = audit.reduce((a, s) => a + s.turnoverEffect, 0);
    const effect = amount > 0 ? `; tahmini kira etkisi ${tl(amount)}` : gap > 0 ? `; tahmini eksik beyan ${tl(gap)}` : "";
    out.push({ key: "saha", title: "Saha ve tam denetim planlayın", detail: `${audit.length} mağazada güçlü işaret var${effect}`, count: audit.length, amount, tone: "serious", href: "/sihirbaz?adim=plan" });
  }
  const docs = f.stores.filter((s) => s.actionKey === "belge_iste");
  if (docs.length) {
    const amount = docs.reduce((a, s) => a + s.rentEffect, 0);
    out.push({ key: "belge", title: "Belge talebi gönderin", detail: `${docs.length} mağazadan Z raporu ve POS ekstresi isteyin`, count: docs.length, amount, tone: "warn", href: "/sihirbaz?adim=yazisma" });
  }
  const legal = f.stores.filter((s) => s.oldestOverdueDays > 30 && s.overdue30 > 0);
  if (legal.length) {
    const amount = legal.reduce((a, s) => a + s.overdue30, 0);
    out.push({ key: "ihtar", title: "Vadesi geçen kira için ihtar hazırlayın", detail: `${legal.length} kiracı, ${tl(amount)} (30 günü aşan)`, count: legal.length, amount, tone: "critical", href: "/hukuki" });
  }
  const late = f.stores.filter((s) => s.missing > 0 || s.late >= 2);
  if (late.length) out.push({ key: "ceza", title: "Geç beyan cezasını uygulayın", detail: `${late.length} kiracıda geç ya da verilmeyen beyan var`, count: late.length, amount: 0, tone: "warn", href: "/beyanlar" });
  if (f.zMissing.length) out.push({ key: "z", title: "Z raporu gelmeyen mağazalarda protokolü işletin", detail: `${f.zMissing.length} mağaza belge protokolüne rağmen Z raporu göndermedi`, count: f.zMissing.length, amount: 0, tone: "warn", href: "/panel" });
  const churn = f.stores.filter((s) => s.churn >= 30);
  if (churn.length) out.push({ key: "kiralama", title: "Ayrılma riski yüksek kiracıları kiralama ekibine iletin", detail: `${churn.length} mağaza (${churn.slice(0, 3).map((s) => s.brand).join(", ")}${churn.length > 3 ? "…" : ""})`, count: churn.length, amount: 0, tone: "neutral", href: "/kiraci-karnesi" });
  const expiring = f.stores.filter((s) => s.monthsToExpiry <= 6);
  if (expiring.length) out.push({ key: "yenileme", title: "Bitişi yaklaşan sözleşmelerde yenileme kararını hazırlayın", detail: `${expiring.length} sözleşme 6 ay içinde bitiyor`, count: expiring.length, amount: 0, tone: "neutral", href: "/sozlesmeler" });
  const c = f.contracts;
  if (c.noPenalty || c.noProtocol) {
    const parts = [c.noPenalty ? `${c.noPenalty} sözleşmede geç beyan cezası` : "", c.noProtocol ? `${c.noProtocol} sözleşmede Z/POS belge protokolü` : ""].filter(Boolean);
    out.push({ key: "sozlesme", title: "Yeni ve yenilenen sözleşmelere denetim maddelerini ekleyin", detail: `${parts.join(", ")} maddesi yok`, count: c.noPenalty + c.noProtocol, amount: 0, tone: "neutral", href: "/sozlesmeler" });
  }
  return out;
}

/** Dönem karşılaştırması metni. */
export function periodComparison(f: PortfolioFacts): string[] {
  const cur = f.monthCompare.find((m) => m.key === "cur");
  const prev = f.monthCompare.find((m) => m.key === "prev");
  const ly = f.monthCompare.find((m) => m.key === "ly");
  if (!cur) return [];
  const ch = (a: number, b: number | undefined) => (b ? spct(a / b - 1) : "—");
  const out = [`${formatMonth(cur.month)} net ciro ${tl(cur.net)}: önceki aya göre ${ch(cur.net, prev?.net)}, geçen yılın aynı ayına göre ${ch(cur.net, ly?.net)}.`];
  const rate = (m: typeof cur) => (m.expected ? m.onTime / m.expected : null);
  if (prev) out.push(`Zamanında beyan oranı ${pct(rate(cur), 0)} (önceki ay ${pct(rate(prev), 0)}).`);
  if (cur.flagged != null && prev?.flagged != null) out.push(`Risk puanı 30 ve üstü mağaza sayısı ${cur.flagged} (önceki ay ${prev.flagged}); kesin bulgulu mağaza ${cur.certain ?? 0} (önceki ay ${prev.certain ?? 0}).`);
  return out;
}

/* ------------------------------------------------------------------ */
/* Yazışma taslakları                                                   */
/* ------------------------------------------------------------------ */

export type Letter = { subject: string; body: string };

const SIGN = (sender: { name: string; title?: string | null }, org: string) => `Saygılarımızla,\n\n${sender.name}${sender.title ? `\n${sender.title}` : ""}\n${org}`;

/** Belge talebinin dönemi: son 12 ay içindeki ilk işaret ayından son kapanan aya (işaret yoksa son 3 ay). */
export function requestMonths(s: Pick<StoreLine, "signals">, month: string): string[] {
  const from12 = addMonths(month, -11);
  const marked = s.signals.map((g) => g.lastPeriod?.slice(0, 7)).filter((m): m is string => !!m).map((m) => `${m}-01`).filter((m) => m >= from12 && m <= month).sort();
  return [marked[0] ?? addMonths(month, -2), month];
}

/** Kiracıdan belge talebi. */
export function documentRequestLetter(s: StoreLine, opts: { months: string[]; today: string; dueDays?: number; sender: { name: string; title?: string | null }; org: string }): Letter {
  const due = addDays(opts.today, opts.dueDays ?? 10);
  const docs = documentsFor(s);
  const period = opts.months.length ? (opts.months.length === 1 ? formatMonth(opts.months[0]) : `${formatMonth(opts.months[0])} – ${formatMonth(opts.months[opts.months.length - 1])}`) : "son 12 ay";
  return {
    subject: `${s.mall} ${s.unit} ${s.brand}: ciro denetimi için belge talebi (${period})`,
    body: [
      `Sayın ${s.tenant} yetkilisi,`,
      "",
      `${s.mall} ${s.unit} numaralı mağazanızın ${period} dönemine ait ciro beyanları, kira sözleşmesinin ciro kirası ve denetim hükümleri kapsamında incelenmektedir.`,
      "",
      `İncelemenin tamamlanabilmesi için aşağıdaki belgelerin ${formatDate(due)} tarihine kadar Ciro Beyan Portalı üzerinden (Belgeler > Talepler) iletilmesini rica ederiz:`,
      ...docs.map((d) => `- ${d} (${period})`),
      "",
      "Belgeler süresinde iletilmezse beyanlar mevcut verilerle değerlendirilecek ve gerekirse yerinde inceleme yapılacaktır.",
      "",
      SIGN(opts.sender, opts.org),
    ].join("\n"),
  };
}

/** Kiracıya bulgu bildirimi (açıklama ve düzeltme daveti). */
export function findingNoticeLetter(s: StoreLine, opts: { dossier?: StoreDossier | null; today: string; sender: { name: string; title?: string | null }; org: string }): Letter {
  const due = addDays(opts.today, 15);
  const b = opts.dossier?.bridge;
  const lines: string[] = [];
  for (const g of s.signals.slice(0, 3)) lines.push(`- ${g.title} (${formatMonth(g.lastPeriod)}${g.months > 1 ? `, ${g.months} ay` : ""})`);
  return {
    subject: `${s.mall} ${s.unit} ${s.brand}: ciro denetimi bulguları hakkında`,
    body: [
      `Sayın ${s.tenant} yetkilisi,`,
      "",
      `${s.mall} ${s.unit} numaralı mağazanızın ciro beyanları üzerinde yapılan denetimde aşağıdaki hususlar tespit edilmiştir:`,
      ...(lines.length ? lines : ["- Beyan ve belge kayıtları arasında açıklanması gereken farklar"]),
      "",
      b && b.gap > 0.5
        ? `Belge ve banka kayıtlarına göre son 12 ayda beyan edilen ciro ${tl(b.declared)}, belgelerle desteklenen ciro ${tl(b.audited)} olup aradaki fark ${tl(b.gap)} tutarındadır. Bu farkın sözleşmedeki ciro kirası hükümlerine göre kira karşılığı ${tl(b.additionalRent)} olarak hesaplanmıştır.`
        : s.rentEffect > 0
          ? `Ön değerlendirmeye göre farkın tahmini kira karşılığı ${tl(s.rentEffect)} tutarındadır. Tutar, belgelerin incelenmesinden sonra kesinleşecektir.`
          : "Tespitlerin kira etkisi, belgelerin incelenmesinden sonra hesaplanacaktır.",
      "",
      `Bulgulara ilişkin açıklamanızı ve varsa destekleyici belgeleri ${formatDate(due)} tarihine kadar iletmenizi; farkı kabul ediyorsanız ilgili aylar için düzeltme beyanı vermenizi rica ederiz. Bu yazı ihtarname niteliğinde değildir.`,
      "",
      SIGN(opts.sender, opts.org),
    ].join("\n"),
  };
}

/** Yönetime (müşteriye) denetim sonuçları e-postası. */
export function managementLetter(f: PortfolioFacts, opts: { sender: { name: string; title?: string | null }; org: string; attachments: string[] }): Letter {
  const sum = executiveSummary(f);
  const actions = portfolioActions(f).slice(0, 6);
  return {
    subject: `Ciro denetimi sonuçları: ${mallText(f)}, ${formatMonth(f.month)}`,
    body: [
      "Sayın Yetkili,",
      "",
      `${mallText(f)} için ${formatMonth(f.month)} dönemi ciro denetimi sonuçlarını bilgilerinize sunarız.`,
      "",
      sum.headline,
      "",
      ...sum.paragraphs.flatMap((p) => [p, ""]),
      "Önerilen eylemler (öncelik sırasıyla):",
      ...actions.map((a, i) => `${i + 1}. ${a.title}: ${a.detail}.`),
      "",
      opts.attachments.length ? `Ekte: ${opts.attachments.join(", ")}.` : "",
      "Tahmini tutarlar istatistiksel ve kurala dayalı kontrollerden hesaplanmıştır; kesin tutarlar belge incelemesi ve kiracı görüşmeleriyle netleşecektir.",
      "",
      SIGN(opts.sender, opts.org),
    ]
      .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
      .join("\n"),
  };
}

/** Avukata ihtar ön yazısı (taslak; avukat kontrolü olmadan gönderilmez). */
export function lawyerCoverLetter(s: StoreLine, opts: { dossier?: StoreDossier | null; sender: { name: string; title?: string | null }; org: string }): Letter {
  const d = opts.dossier;
  const penalty = d?.lateDetail.reduce((a, l) => a + l.penalty, 0) ?? 0;
  const items: string[] = [];
  if (s.overdue30 > 0) items.push(`- Vadesi 30 günü geçmiş kira: ${tl(s.overdue30)} (en eskisi ${s.oldestOverdueDays} gün)`);
  if (penalty > 0) items.push(`- Sözleşmeye göre geç beyan cezası: ${tl(penalty)} (${d!.lateDetail.length} ay)`);
  if (d?.bridge && d.bridge.additionalRent > 0.5) items.push(`- Belgeyle doğrulanan eksik beyanın kira farkı: ${tl(d.bridge.additionalRent)}`);
  if (s.missing) items.push(`- Verilmeyen aylık beyan: ${s.missing} ay`);
  return {
    subject: `${s.mall} ${s.unit} ${s.brand}: ihtarname hazırlığı`,
    body: [
      "Sayın Av. [Avukat adı],",
      "",
      `${s.tenant} (${s.mall} ${s.unit}, sözleşme no ${d?.contractNo ?? "—"}) hakkında aşağıdaki alacak ve aykırılıklar için ihtarname hazırlanmasını rica ederiz:`,
      ...(items.length ? items : ["- [Konu]"]),
      "",
      "Hesap dökümü, fatura listesi ve denetim çalışma kâğıdı ektedir. Faiz, ödeme ihtarında vade tarihinden itibaren basit faizle hesaplanmıştır; uygulanacak oranın güncelliğini teyit etmenizi rica ederiz.",
      "",
      "Taslak, avukat incelemesi ve onayı olmadan kiracıya gönderilmeyecektir.",
      "",
      SIGN(opts.sender, opts.org),
    ].join("\n"),
  };
}

/** Kapanış toplantısı daveti, gündem ve tutanak şablonu. */
export function meetingLetter(f: PortfolioFacts, opts: { sender: { name: string; title?: string | null }; org: string; date?: string }): Letter & { minutes: string } {
  const top = flaggedStores(f).slice(0, 5);
  const date = opts.date ?? addDays(f.today, 7);
  const agenda = [
    "1. Dönem özeti: ciro, beyan uyumu ve belge kapsamı",
    "2. Kesin ve güçlü bulgular, tahmini kira etkisi",
    "3. Mağaza bazında karar önerileri",
    "4. Tahsilat ve hukuki takip",
    "5. Sonraki dönem denetim planı ve sorumlular",
  ];
  return {
    subject: `Ciro denetimi kapanış toplantısı: ${mallText(f)}, ${formatMonth(f.month)}`,
    body: [
      "Sayın Yetkili,",
      "",
      `${formatMonth(f.month)} dönemi ciro denetiminin sonuçlarını görüşmek üzere ${formatDate(date)} tarihinde [saat] saatinde [yer / çevrim içi bağlantı] kapanış toplantısı yapılmasını öneririz.`,
      "",
      "Gündem:",
      ...agenda,
      "",
      "Toplantı öncesinde denetim raporu ve sunum paylaşılacaktır.",
      "",
      SIGN(opts.sender, opts.org),
    ].join("\n"),
    minutes: [
      `KAPANIŞ TOPLANTISI TUTANAĞI (taslak)`,
      `Konu: ${mallText(f)} ciro denetimi, ${formatMonth(f.month)}`,
      `Tarih: ${formatDate(date)}    Yer: [ ]`,
      "Katılımcılar: [AVM yönetimi] [Denetim] [Finans] [Hukuk]",
      "",
      "Görüşülen bulgular:",
      ...top.map((s, i) => `${i + 1}. ${storeName(s)}: ${s.signals[0] ? `${s.signals[0].code} ${s.signals[0].title}` : s.reason}. Öneri: ${s.action}. Karar: [ ] Sorumlu: [ ] Tarih: [ ]`),
      "",
      "Alınan kararlar:",
      "- [ ]",
      "",
      "Sonraki adımlar ve sorumlular:",
      "- [ ]",
    ].join("\n"),
  };
}

/* ------------------------------------------------------------------ */
/* Kısa metinler                                                        */
/* ------------------------------------------------------------------ */

export function actionLabel(key: string): string {
  return (SIGNAL_ACTION_LABELS as Record<string, string>)[key] ?? cap(key.replaceAll("_", " "));
}
