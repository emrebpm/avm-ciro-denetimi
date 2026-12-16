# Mimari

Bu belge MVP'nin nasıl kurulduğunu ve neden böyle kurulduğunu anlatır. Kurulum ve kullanım için [README](../README.md) dosyasına bakın.

## Genel görünüm

```
 Kiracı portalı ─┐                         ┌─ AVM yönetimi ekranları
 Excel yükleme ──┼─► Doğrulama (Zod) ─► PostgreSQL ◄─┤
 ÖKC / POS API ──┘        │              (RLS)        └─ Raporlar, Excel/CSV, ERP
                          ▼                 ▲
                   Ham kayıt (değişmez)     │
                                            │
                       Analiz servisi ──────┘
          (tahmin → kural motoru → risk skoru → öncelik)
```

Tek bir Next.js 16 uygulaması (App Router) hem arayüzü hem API'yi sunar. Sayfalar sunucu bileşenleridir; veri doğrudan sunucuda sorgulanır, istemciye yalnız etkileşimli parçalar (grafikler, formlar, filtreler) gönderilir. Yazma işlemleri sunucu eylemleriyle (server actions) yapılır.

| Katman | Teknoloji | Seçim nedeni |
| --- | --- | --- |
| Arayüz | Next.js 16, React 19, Tailwind 4, Recharts | Sunucu bileşenleriyle hızlı ilk yükleme, tek dilde tam yığın |
| Veri erişimi | Drizzle ORM + postgres.js | Tip güvenli sorgular, SQL'e yakın; RLS ve tetikleyiciler düz SQL göçlerinde |
| Veritabanı | PostgreSQL 18 | Satır düzeyi güvenlik, zengin tarih fonksiyonları, JSONB |
| Doğrulama | Zod 4 | Portal, Excel ve API aynı şemayı kullanır |
| Excel | exceljs | Şablon üretimi, okuma ve rapor çıktısı |
| Analitik | Saf TypeScript | Ayrı bir Python servisi gerekmez; aynı kod birim testli |

## Katmanlar

```
src/domain/    Saf iş mantığı. Veritabanı, ağ ve saat bilmez. Girdi alır, sonuç döndürür.
src/server/    Veritabanıyla konuşan katman: sorgular, eylemler, servisler, API kimlik doğrulama.
src/app/       Sayfalar ve route handler'lar. İnce tutulur; iş mantığı içermez.
src/components Arayüz kiti ve alan bileşenleri.
```

`domain` katmanının saf tutulması iki şey sağlar: kira hesabı, kural motoru ve risk skoru veritabanı olmadan test edilir; aynı analiz kodu web isteğinden, tohum betiğinden ya da ileride bir gece işinden çağrılabilir.

## Veri modeli

Ana varlıklar:

- **Organizasyon → AVM → birim (mağaza alanı)**. Birimin kat, net m² ve konum bilgisi vardır.
- **Kiracı → marka**. Kiracı şirket düzeyindedir; bir kiracının birden fazla AVM'de mağazası olabilir.
- **Sözleşme** (kiracı × birim × tarih aralığı) ve **sözleşme koşulları** (asgari kira, kademeli ciro kirası oranları, ciro tanımı, aylık beyan son günü). Koşullar dönemlidir; yeni koşul eklenince önceki kapanır.
- **Dönem beyanı** (`declarations`): dönem türü (aylık, 3 aylık, yıllık), dönem başı ve sonu, brüt, iade, indirim, net, KDV, nakit/kart/diğer tahsilat, fiş adedi, kaynak (portal, Excel, API, düzeltme), sürüm. Kiracı her ay aylık beyan verir; 3 aylık ve yıllık beyan dönem özetidir ve aylık beyanların toplamıyla karşılaştırılır (R24). Son günler: aylık için izleyen ayın sözleşmedeki günü (varsayılan 10), 3 aylık için izleyen ayın sonu, yıllık için izleyen yılın 30 Nisan'ı. Günlük rakam yalnız Z raporu ve POS gibi otomatik belgelerden gelir.
- **Belgeler** (`evidence`): Z raporu, POS gün sonu, e-Arşiv özeti, mali hafıza, KDV beyannamesi, yerinde denetim. Her biri cihaza ve iş gününe bağlıdır.
- **Dış veriler**: saatlik ziyaretçi sayımı, AVM günlük özeti, mağaza enerji tüketimi, AYD ve TÜFE endeksleri, hava, takvim.
- **Analiz çıktıları**: analiz çalışması, aylık tahminler, bulgular, risk skorları. Her çıktı çalışma numarasıyla sürümlenir; eski sonuçlar silinmez.
- **İş akışı**: vakalar, vaka olayları, belge talepleri, düzeltme talepleri, tahakkuklar.
- **Denetim izi** ve **ham kayıtlar**: yalnız ekleme yapılabilir.

### Beyan sürümleri ve kilit

Bir dönem kapanınca o dönemin beyanları `kilitli` olur ve tetikleyici tutar alanlarının değişmesini engeller. Kiracı düzeltme talep eder; finans onaylarsa eski satırın `is_current` alanı kapatılır ve `duzeltme` kaynaklı yeni sürüm eklenir. Böylece hem güncel rakam hem de ilk beyan her zaman görülebilir.

## Yetki ve veri yalıtımı

Yalıtım iki katmanlıdır:

1. **Uygulama katmanı (RBAC):** `src/lib/auth/rbac.ts` 8 rolün izinlerini tanımlar. Her sayfa ve eylem `can(rol, izin)` ile korunur. Kiracı rolleri `/portal`, diğerleri `/panel` altında çalışır; yetkisiz erişim `/yetkisiz` sayfasına yönlenir.
2. **Veritabanı katmanı (RLS):** Uygulama, tablo sahibi olmayan ve `BYPASSRLS` yetkisi bulunmayan `avm_app` rolüyle bağlanır. `withScope()` her isteği bir işlem içinde açar ve kullanıcının kapsamını `set_config(..., true)` ile yalnız o işleme yazar:

   ```
   app.org_id, app.mall_ids, app.tenant_ids, app.unit_ids   ("*" = tümü)
   ```

   Politikalar `app.mall_ok()`, `app.tenant_ok()` ve `app.unit_ok()` fonksiyonlarıyla hem okumayı hem yazmayı sınırlar. Kapsam ayarlanmamış bir bağlantı hiçbir satır göremez. Havuzdaki bağlantı başka isteğe geçtiğinde kapsam taşınmaz.

Kullanıcılar, oturumlar, organizasyonlar, kategoriler, kurallar, API anahtarları ve ulusal dış seriler (TÜFE, AYD) RLS dışındadır; bunlara erişim uygulama katmanında denetlenir.

`tests/integration/rls.test.ts`, kiracının başka kiracının beyanını göremediğini, değiştiremediğini, onun adına kayıt ekleyemediğini ve denetim izinin değiştirilemediğini gerçek veritabanında doğrular.

## Veri alımı

Üç kanal aynı doğrulama ve yazma fonksiyonlarını kullanır (`src/domain/ingest/schemas.ts`, `src/server/services/ingest.ts`):

| Kanal | Akış |
| --- | --- |
| Portal formu | Sunucu eylemi → Zod → `insertDeclaration` |
| Excel | Yükleme → satır bazında doğrulama → önizleme partisi → kullanıcı onayı → işleme |
| API | Bearer anahtar (SHA-256 ile aranır) → kapsam kontrolü → Zod → ekleme → değiştirilemez ham kayıt |

Kurallar: brüt − iade − indirim = net; tahsilat toplamı net + KDV ile %1 (en az 5 TL) içinde uyuşmalı; iş günü bugünden önce olmalı; aynı birim ve gün için ikinci beyan `409` döner. Sözleşmedeki beyan saatinden (İstanbul saatiyle ertesi gün) sonra gelen beyan `geç` işaretlenir.

## Analiz hattı

`src/domain/analytics/run.ts` saf bir fonksiyondur: girdi olarak tüm beyanları, belgeleri, dış verileri ve sözleşme koşullarını alır; tahminleri, bulguları ve risk skorlarını döndürür. `src/server/services/analysis.ts` veriyi yükler, fonksiyonu çalıştırır ve sonuçları yeni bir çalışma numarasıyla yazar. Demo verisinde tüm organizasyon için yaklaşık 4 saniye sürer.

### 1. Tahmini ciro

Üç model, her mağaza-ay için ayrı tahmin üretir:

| Model | Yöntem |
| --- | --- |
| Emsal | Aynı AVM ve kategorideki mağazaların m² verimliliğinin medyanı × mağazanın m²'si (en az 3 emsal) |
| Trafik | AVM ziyaretçisi × dönüşüm oranı × ortalama sepet (oran, varsa geçen yılın aynı ayından; yoksa mağazanın kendi geçmişinden) |
| Mevsimsel | Geçen yılın aynı ayı × son 3 ayın yıllık değişimi (0,5–2,5 arası sınırlı) × açık gün oranı; en az 15 ay geçmiş gerekir |

Ağırlıklar her modelin son 12 aydaki geriye dönük hatasıyla ters orantılıdır. Tahmin bandı, log artıkların %5 ve %95 yüzdeliklerinden ampirik olarak hesaplanır. Model doğrulama ekranı MAPE, medyan APE ve bant kapsamasını gösterir.

### 2. Kural motoru

`src/domain/rules/engine.ts`, her mağaza-ay için katalogdaki etkin kuralları değerlendirir. Kuralların üç kesinlik düzeyi vardır:

- **Kesin**: belgeyle çelişki. Örnek: beyan Z raporu net toplamından ya da banka POS kart tahsilatından düşük, Z numarasında boşluk, kümülatif toplam tutarsızlığı.
- **Güçlü**: güçlü dolaylı kanıt. Örnek: POS kart tutarı Z raporundaki kart kırılımını aşıyor (ÖKC dışı POS), AVM açık ve mağazada enerji tüketimi varken beyan yok.
- **Zayıf**: istatistiksel sinyal. Örnek: beyan tahmin bandının altında, nakit payı emsalin çok altında, değiştirilmiş z skoru ile m² verimliliği aykırı, yuvarlak tutarların beklenenden sık görülmesi (binom testi).

Bilinen kapanışlar (tadilat, kapalı gün, sayaç arızası, onaylı kampanya) ilgili bulguyu bastırır; bastırılan bulgu gerekçesiyle saklanır. Yeni mağazalarda (soğuk başlangıç) yalnız kesin kurallar çalışır. Kural eşikleri ve ağırlıkları analist tarafından ekrandan değiştirilir; her değişiklik gerekçe ister, sürüm numarasını artırır ve denetim izine yazılır.

### 3. Risk skoru ve öncelik

```
P = 1 − Π (1 − wᵢ · sᵢ)       wᵢ: kural ağırlığı, sᵢ: bulgu şiddeti (0–1)
```

- Kesin bulgu varsa P en az 90 olur.
- Son 3 ayda tekrarlamayan zayıf sinyal yarı ağırlıkla sayılır.
- Tahmini kira kaybı, beyan yerine (beyan + en büyük tahmini fark) cirosuyla ödenecek kira farkıdır. Ciro eşiğin altındaysa kayıp sıfırdır; bu, kirayı etkilemeyen farkların denetim kapasitesini tüketmesini önler.
- Denetim önceliği = P × tahmini kira kaybı.
- Aylık yerinde denetim kapasitesinin %20'si tohumlanmış rastgele örneklemle seçilir; böylece kurallara yakalanmayan davranış da görülür ve model ölçülebilir.

## Ciro kirası

`src/domain/rent.ts` kademeli (marjinal) ciro kirasını hesaplar: her kademe kendi aralığındaki ciroya uygulanır. Ödenecek kira, asgari kira ile ciro kirasının büyüğüdür. Eşik ciro (Z*), ciro kirasının asgari kiraya eşit olduğu cirodur. Sözleşmedeki ciro tanımı iade ve indirimin matrahtan düşülüp düşülmediğini belirler.

Tahakkuk türleri: aylık, yıl sonu mutabakatı (yıllık kademelerle) ve denetim farkı (vaka kararından). Finans onayından sonra ERP CSV'si indirilir ve tahakkuklar `aktarıldı` olur.

## Denetim izi

Her yazma işlemi `audit_log` tablosuna kayıt ekler. Ekleme tetikleyicisi, aynı organizasyondaki önceki kaydın özetini alır ve yeni kaydın SHA-256 özetini hesaplar. `UPDATE`, `DELETE` ve `TRUNCATE` tetikleyiciyle engellenir. Yönetim ekranı zinciri baştan sona yeniden hesaplayarak bütünlüğü doğrular ve CSV olarak dışa aktarır.

## Testler

| Dosya | Kapsam |
| --- | --- |
| `tests/unit/rent.test.ts` | Kademeli kira, eşik ciro, ciro tanımı, kira kaybı |
| `tests/unit/stats.test.ts` | Medyan, MAD, değiştirilmiş z, OLS, binom kuyruk |
| `tests/unit/dates.test.ts` | ISO hafta, dönem anahtarları, geçen yıl hizalaması |
| `tests/unit/ingest.test.ts` | Beyan ve Z raporu şemaları, Excel satır doğrulaması, geç beyan |
| `tests/unit/rules.test.ts` | R01, R02, R04, R07 bastırma, R24 dönem farkı, devre dışı kural, soğuk başlangıç |
| `tests/unit/rbac-risk.test.ts` | Rol izinleri, görevler ayrılığı, risk skoru birleşimi |
| `tests/integration/rls.test.ts` | Gerçek veritabanında kiracı ve AVM yalıtımı, denetim izi değişmezliği |
| `tests/unit/forecast.test.ts` | Emsal ve trafik modelleri, topluluk ağırlıkları, tahmin aralığı |
| `tests/unit/utils.test.ts` | Kimlik ve tarih doğrulama, Türkçe biçimlendirme |
| `scripts/smoke.ts` | Çalışan uygulamada 10 kullanıcı × 30 sayfa yetki ve hata taraması, API yanıt kodları (CI'da) |

## Performans

Demo verisinde (57 mağaza, 1.700 dönem beyanı, 39 bin Z raporu) tüm sayfaların sunucu yanıtı 0,25 saniyenin altındadır. Menü tıklamasında `loading.tsx` iskeleti hemen görünür, içerik yaklaşık 0,4 saniyede gelir. Yüzlerce hücreli beyan takip matrisi istemcide sıkıştırılmış veriden çizilir ve simgeleri tek bir SVG tanımından kullanır (sayfa 830 KB'tan 300 KB'a, sıkıştırılmış 22 KB'a indi). API gövdesi 64 KB ile sınırlıdır.

## Ölçeklenme notları

- Beyan tablosu küçüktür (1.000 mağaza için yılda yaklaşık 17 bin satır). Büyüyen tablo belge tablosudur (mağaza × gün); `business_date` üzerinden yıllık bölümleme (partitioning) Faz 2'de eklenebilir.
- Analiz organizasyon başına çalışır ve saf fonksiyondur; AVM bazında paralel işlere bölünebilir.
- Rapor sorguları aylık beyanlardan toplar; büyük portföylerde aylık özet için materyalize görünüm eklenebilir.
