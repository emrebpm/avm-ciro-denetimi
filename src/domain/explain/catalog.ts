/**
 * "Bu rakam nasıl hesaplandı?" açıklamaları. Her konu: başlık, formül, adımlar ve hesabın yapıldığı yer.
 * Metinler Türkçedir; İngilizce karşılıkları src/lib/i18n/en.ts sözlüğündedir.
 * Ekranda <HowCalc topic="…" rows={[…]} /> ile gerçek rakamlar da gösterilir.
 */
export type ExplainEntry = {
  title: string;
  formula: string;
  steps: string[];
  /** Hesabın kaynağı (veri ve kod), denetçinin izini sürmesi için. */
  source: string;
};

export const EXPLAIN = {
  risk_olasiligi: {
    title: "Bulgu olasılığı (risk skoru)",
    formula: "P = 1 − Π (1 − wᵢ × sᵢ)",
    steps: [
      "Her kural bulgusunun şiddeti (s, 0–1) kuralın ağırlığıyla (w) çarpılır.",
      "Bulgular birbirinden bağımsız kanıt sayılır: hiçbirinin doğru olmama olasılığı çarpılır, 1'den çıkarılır.",
      "Belgeye dayalı (kesin) bir bulgu varsa skor en az %90 olur.",
      "Son 3 ayda tekrarlanmayan zayıf işaretler yarı ağırlıkla sayılır.",
    ],
    source: "Kural bulguları (Kurallar ve eşikler ekranındaki ağırlıklar) · src/domain/risk.ts",
  },
  kira_kaybi: {
    title: "Tahmini kira kaybı",
    formula: "Kayıp = Kira(beyan + tahmini fark) − Kira(beyan)",
    steps: [
      "Tahmini fark, bulgular arasındaki en büyük ciro farkıdır (farklar toplanmaz).",
      "Kira, sözleşmedeki asgari kira ve ciro kirası kademeleriyle iki kez hesaplanır.",
      "Ciro eşiğin altındaysa fark kirayı değiştirmez ve kayıp sıfırdır.",
    ],
    source: "Sözleşme kademeleri ve bulgular · src/domain/rent.ts",
  },
  denetim_onceligi: {
    title: "Denetim önceliği",
    formula: "Öncelik = P × Tahmini kira kaybı",
    steps: ["Olasılığı yüksek ama kaybı küçük vakalar, olasılığı orta ama kaybı büyük vakaların arkasında kalabilir.", "Liste bu değere göre sıralanır."],
    source: "src/domain/risk.ts",
  },
  tahmini_ciro: {
    title: "Beklenen ciro (tahmin)",
    formula: "Beklenen = Σ ağırlıkₘ × tahminₘ",
    steps: [
      "Emsal model: mağaza m² × aynı kategorideki mağazaların medyan ciro/m² değeri (AVM etkisiyle düzeltilir).",
      "Trafik modeli: AVM ziyaretçisi × fiş/ziyaretçi oranı × ortalama sepet (TÜFE ile güncellenir).",
      "Mevsimsel model: geçen yılın aynı ayı × son 3 ayın yıllık değişimi × açık gün oranı.",
      "Ağırlıklar her modelin son 12 aydaki ortalama hatasıyla ters orantılıdır; bir ayın tahmini yalnız o aydan önceki veriyle üretilir.",
    ],
    source: "Beyanlar, ziyaretçi sayacı, TÜFE · src/domain/forecast/models.ts",
  },
  tahmin_araligi: {
    title: "%90 tahmin aralığı",
    formula: "Alt = Beklenen × e^(q05) · Üst = Beklenen × e^(q95)",
    steps: ["Geçmiş ayların log(gerçek / tahmin) hatalarının %5 ve %95 yüzdelikleri alınır.", "Geçmiş 20 aydan kısaysa aralık beklenenin ±%20'sidir.", "Beyan bu aralığın dışında kalırsa sapma kuralları devreye girer."],
    source: "src/domain/forecast/models.ts",
  },
  sapma: {
    title: "Beyan sapması",
    formula: "Sapma = (Beyan − Beklenen) ÷ Beklenen",
    steps: ["Eksi değer, beyanın modelin beklediğinden düşük olduğunu gösterir.", "Tek başına kanıt değildir; Z raporu, POS ve emsal verisiyle birlikte değerlendirilir."],
    source: "Aylık beyan ve tahmin tablosu",
  },
  ciro_kirasi: {
    title: "Ödenecek kira",
    formula: "Kira = max(Asgari kira, Σ kademe oranı × kademedeki ciro)",
    steps: [
      "Kira matrahı sözleşmedeki ciro tanımına göre hesaplanır (iade ve indirim düşülür ya da düşülmez).",
      "Kademeli oranda her oran yalnız kendi aralığındaki ciroya uygulanır.",
      "Ek ciro kirası = max(0, ciro kirası − asgari kira).",
    ],
    source: "Sözleşme ve beyan · src/domain/rent.ts",
  },
  esik_ciro: {
    title: "Eşik ciro (Z*)",
    formula: "Ciro kirası(Z*) = Asgari kira",
    steps: ["Bu tutarın altındaki beyanlarda kiracı yalnız asgari kirayı öder.", "Eşiğin hemen altında yığılan beyanlar ayrıca incelenir."],
    source: "src/domain/rent.ts",
  },
  yillik_degisim: {
    title: "Geçen yıla göre değişim",
    formula: "Değişim = (Bu dönem − Geçen yılın aynı dönemi) ÷ Geçen yılın aynı dönemi",
    steps: ["Karşılaştırma aynı mağaza kümesiyle yapılır; geçen yıl açık olmayan mağazalar dışarıda kalır.", "Tutarlar KDV hariç, enflasyon düzeltmesi yapılmadan karşılaştırılır."],
    source: "Aylık beyanlar",
  },
  ciro_m2: {
    title: "m² başına ciro",
    formula: "Ciro/m² = Net ciro ÷ Net kiralanabilir alan (m²)",
    steps: ["Alan, birim kartındaki net m² değeridir.", "Emsal karşılaştırması aynı kategorideki mağazalarla yapılır."],
    source: "Beyanlar ve birim kartı",
  },
  zamaninda_beyan: {
    title: "Zamanında beyan oranı",
    formula: "Oran = Son gününe kadar verilen beyan ÷ Beklenen beyan",
    steps: ["Aylık beyanın son günü izleyen ayın sözleşmedeki günüdür (varsayılan 10).", "3 aylık beyan izleyen ayın sonuna, yıllık beyan izleyen yılın 30 Nisan'ına kadar verilir."],
    source: "Beyan takibi · src/domain/periods.ts",
  },
  z_mutabakati: {
    title: "Z raporu mutabakatı",
    formula: "Fark = Beyan (net) − Σ Z raporu (KDV hariç)",
    steps: ["Dönemdeki tüm Z raporlarının KDV hariç toplamı alınır.", "Z sıra numarasında boşluk varsa eksik rapor ayrıca işaretlenir.", "Fark eşiği aşarsa belgeye dayalı (kesin) bulgu oluşur."],
    source: "ÖKC / Z raporu kayıtları",
  },
  donem_beyani_toplami: {
    title: "Dönem beyanı ile aylıkların toplamı",
    formula: "Fark = 3 aylık (veya yıllık) beyan − Σ aylık beyanlar",
    steps: ["Aynı dönemi kapsayan aylık beyanlar toplanır.", "Fark sıfırdan farklıysa kesin bulgu (R24) oluşur."],
    source: "Dönem beyanları",
  },
  beyan_kontrolu: {
    title: "Olağandışı tutar uyarısı",
    formula: "Uyarı: |Girilen − Beklenen| ÷ Beklenen > eşik",
    steps: [
      "Beklenen tutar, geçen yılın aynı ayının son 3 aydaki yıllık değişimle güncellenmiş hâlidir; geçmiş yoksa son 3 ayın ortalaması alınır.",
      "Geçen aya ve geçen yılın aynı ayına göre değişim ayrıca gösterilir.",
      "Uyarı gönderimi engellemez; yalnız yazım hatalarını (fazla ya da eksik sıfır gibi) gönderimden önce yakalar.",
    ],
    source: "Mağazanın kendi beyan geçmişi",
  },
  plan_faydasi: {
    title: "Denetim planı: beklenen fayda",
    formula: "Fayda = P × Test gücü × max(Bilinen kira etkisi, Maruziyet) × 1,5 yıl",
    steps: [
      "P, karnedeki uyum riskidir (en az %2): hiç işaret vermeyen kiracı da eksik beyan edebilir.",
      "Maruziyet: kiracı son 12 ayda cirosunun %5'ini beyan dışında bıraksaydı asgari kira ve kademelere göre doğacak ek kira.",
      "Test gücü bulma olasılığıdır: masa başı %30, belge ve mutabakat %55, yerinde gözlem %70, tam denetim %90.",
      "Maliyet = test günü × denetçi günü ücreti. Fayda maliyetten büyükse en yüksek net faydalı test seçilir.",
      "Kesin işaret en az belge talebi, E notu en az yerinde gözlem, D notu en az masa başı inceleme gerektirir.",
      "Kapasite aşılırsa oranı düşük kalem daha ucuz teste iner ya da çıkar; plan dışındakilerden rastgele örneklem alınır.",
    ],
    source: "Kiracı karnesi, sözleşme kademeleri ve vaka geçmişi · src/domain/audit-plan.ts",
  },
} satisfies Record<string, ExplainEntry>;

export type ExplainTopic = keyof typeof EXPLAIN;
