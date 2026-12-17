# AVM Ciro Denetimi

AVM yönetimlerinin kiracıların aylık, 3 aylık ve yıllık ciro beyanlarını toplayıp belgeyle, tahminle ve emsalle çapraz denetlediği SaaS uygulamasının MVP sürümü.

Kiracı beyanı portaldan, Excel'den ya da ÖKC/POS entegrasyonundan gelir. Sistem her mağaza-ay için tahmini ciroyu hesaplar, 15 kurallık motorla beyanı Z raporu, banka POS gün sonu, ziyaretçi sayısı ve emsal mağazalarla karşılaştırır, ardından bir risk skoru ve tahmini kira kaybı üretir. Denetçi riskli mağazalar için vaka açar, belge ister ve karar verir. Onaylanan fark, ciro kirası tahakkukuna dönüşür ve ERP'ye aktarılır.

> Demo verisindeki tüm AVM, kiracı ve marka adları kurgusaldır.

## İçindekiler

- [Özellikler](#özellikler)
- [Hızlı başlangıç](#hızlı-başlangıç)
- [Demo hesapları](#demo-hesapları)
- [Entegrasyon API'si](#entegrasyon-apisi)
- [Komutlar](#komutlar)
- [Proje yapısı](#proje-yapısı)
- [Güvenlik ve KVKK](#güvenlik-ve-kvkk)
- [MVP sınırları](#mvp-sınırları)

Mimari ayrıntılar için [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) dosyasına bakın.

## Canlı ortam

Platform Railway'de çalışır: https://avm.bpmturkey.com (DNS etkinleşene kadar https://avm-ciro-denetimi-production.up.railway.app). `main` dalına gönderilen değişiklikler CI geçince kendiliğinden yayına çıkar. Kurulum ve ayarlar: [docs/YAYINA_ALMA.md](docs/YAYINA_ALMA.md).

## BPM Türkiye bağlantısı

Giriş ekranı BPM Türkiye platformu olarak açılır: logo `bpmturkey.com`'a, üst menü Sürdürülebilirlik Platformu'na (`app.bpmturkey.com`) bağlanır; adresler `src/lib/brand.ts` içindedir. Web sitesinden platforma bağlantı için hazır HTML parçaları [docs/BPM_WEB_SITESI.md](docs/BPM_WEB_SITESI.md) dosyasındadır.

## Özellikler

**AVM yönetimi tarafı**

| Ekran | Ne yapar |
| --- | --- |
| Genel bakış | Dönem cirosu, beyan uyumu, açık vakalar, risk dağılımı, AVM ve kategori trendleri |
| Denetim masası | Mağaza-ay risk listesi: bulgu olasılığı, tahmini kira kaybı, öncelik, rastgele örneklem |
| Mağazalar | Mağaza kartı: aylık beyan, tahmin bandı, belge kapsamı, 3 aylık ve yıllık beyan karşılaştırması, bulgular, sözleşme koşulları |
| Vakalar | Vaka akışı: açık → belge istendi → yerinde denetim → karar → kapandı; kararla ek kira tahakkuku |
| Beyanlar | Dönem takip matrisi (12 ay, 4 çeyrek, geçen yıl), eksik/geç beyanlar, kiracı düzeltme taleplerinin onayı |
| Raporlar | Aylık, çeyreklik ve yıllık rapor; mağaza, kategori, AVM ve kat kırılımı; geçen yıl ve TÜFE'den arındırılmış (reel) değişim; Excel çıktısı |
| Ciro kirası | Aylık, yıl sonu ve denetim farkı tahakkukları, onay ve ERP'ye CSV aktarımı |
| Sözleşmeler | Asgari kira, kademeli ciro kirası oranları, ciro tanımı, eşik ciro ve kira hesaplayıcı |
| Veri kaynakları | Ziyaretçi sayacı, AYD ve TÜFE endeksleri, hava durumu, takvim (bayram, kampanya, okul) |
| Entegrasyonlar | Kiracı API anahtarları, ÖKC ve POS cihazları, veri akışı izleme, cihaz simülatörü |
| Yönetim | Kural ayarları (sürümlü, gerekçeli), model doğrulama ve analiz çalıştırma, kullanıcılar, denetim izi |

**Kiracı portalı**

- Dönem beyan formu (aylık, 3 aylık, yıllık): net ciro canlı hesaplanır, tahsilat toplamı net + KDV ile karşılaştırılır, açık ve geciken dönemler hatırlatılır.
- Excel ile toplu beyan: şablon indirme, satır bazında doğrulama önizlemesi, onaylayınca işleme.
- Z raporu ve POS gün sonu belgesi yükleme, AVM'nin belge taleplerine yanıt.
- Kilitli beyanlar için düzeltme talebi (finans onayıyla yeni sürüm oluşur, eski sürüm saklanır).
- Kendi cirosunun raporları ve merkez kullanıcılar için API anahtarı yönetimi.

**Analitik**

- Tahmini ciro: emsal m² verimliliği, ziyaretçi × dönüşüm × sepet zinciri ve log-log regresyondan oluşan topluluk tahmini. Demo verisinde aylık MAPE %5,8, %90 tahmin bandı kapsaması %89.
- Kural motoru (15 MVP kuralı, R01–R24 kodlu katalog): kesin (belgeye dayalı), güçlü ve zayıf sinyaller. Bilinen kapanışlar (tadilat, sayaç arızası, onaylı kampanya) alarmı bastırır.
- Risk skoru: `P = 1 − Π(1 − wᵢ·sᵢ)`; kesin bulgu skoru 90'ın üstüne taşır. Denetim önceliği = olasılık × tahmini kira kaybı. Kapasitenin %20'si rastgele örneklemle seçilir.

## Hızlı başlangıç

Gereksinimler: Node.js 22+, Docker (ya da 16+ sürümlü bir PostgreSQL).

```bash
git clone https://github.com/emrebpm/avm-ciro-denetimi.git
cd avm-ciro-denetimi
npm install
cp .env.example .env
docker compose up -d db       # PostgreSQL 18; ilk açılışta avm_app rolünü oluşturur
npm run db:setup              # şemayı sıfırlar, göçleri uygular, demo verisini ve analizi üretir (~15 sn)
npm run dev
```

Uygulama http://localhost:3000 adresinde açılır.

Docker kullanmıyorsanız `db/init/01-roller.sql` dosyasını veritabanı sahibi rolüyle bir kez çalıştırın. Bu dosya, RLS'yi aşamayan `avm_app` uygulama rolünü oluşturur.

### Ortam değişkenleri

| Değişken | Açıklama |
| --- | --- |
| `DATABASE_URL` | Uygulamanın kullandığı `avm_app` rolü. Tablo sahibi değildir ve RLS'yi aşamaz. |
| `DATABASE_OWNER_URL` | Göç ve tohum verisi için tablo sahibi rol. |
| `PRIVILEGED_IDLE_MINUTES` / `TENANT_IDLE_MINUTES` | Hareketsizlik süreleri (varsayılan 15 ve 120 dk). |
| `DEMO_MODE` | Yalnız tanıtım ortamında `true`: boş veritabanına kurgusal demo verisi yüklenir, her gece 03:00'te sıfırlanır (ziyaretçi değişikliği varsa ve `DEMO_BOSTA_SIFIRLA_DK` dakikadır, varsayılan 45, kimse gezinmiyorsa gün içinde de) ve giriş ekranında demo hesapları listelenir. Demo hesapları bütün ziyaretçilerde ortak olduğundan şifre, kullanıcı, kural, API anahtarı iptali ve kiracı telefonu demoda değiştirilemez (`src/lib/demo.ts`); ayrıcalıklı rollerin hareketsizlik süresi demoda 120 dk. Gerçek kurulumda `false` (varsayılan). Koruma: demo kaydı (`demo_meta`) olmayan ve kuruluş ya da kullanıcı bulunan veritabanı `true` verilse de silinmez; bilinçli sıfırlama için `DEMO_SIFIRLAMA_ONAYI=<veritabanı adı>`. |
| `DEMO_TODAY` | Uygulamanın "bugün" kabul ettiği tarih; demo verisi bu tarihe göre üretilir. Canlı demoda (avm.bpmturkey.com) tanımsızdır: gece sıfırlaması veriyi her gün o günün tarihine göre yeniden üretir, sunum hikâyesi beyan süresi geçmiş son aya kurulur. Bir tarihe sabitlemek için `2026-12-16` gibi bir değer verin. Testler ve CI 2026-12-16'ya sabitler. |
| `SUNUM_MODU` | `true` ise giriş ekranında demo hesapları ve şifre gösterilmez, uygulamadaki demo şeridi "Demo · kurgusal veri" ibaresine iner. Tek tarayıcı için `/sunum` adresini açmak yeter (`/sunum?kapat` kapatır). |
| `DEMO_API_KEY` | Tohum verisindeki örnek ERP anahtarı. Boşsa rastgele üretilir ve bir kez yazdırılır. |
| `SATIS_ANAHTARI` | Yalnız demoda. En az 16 karakterlik anahtar verilirse `/satis` ekranı açılır: demo içindeki "Görüşme talep edin" formundan gelen talepler ve günlük demo girişleri (rol ve e-postadaki `?k=` kaynak koduna göre). Boşsa ekran yoktur. Talepler demo sıfırlamasından etkilenmez (`satis` şeması). |

## Demo hesapları

Tüm hesapların şifresi `Demo2026!`.

| E-posta | Rol | Gördüğü |
| --- | --- | --- |
| `admin@avm.example.com` | Sistem yöneticisi | Her şey, kullanıcı ve entegrasyon yönetimi |
| `yonetim@avm.example.com` | AVM yönetimi | Panel, denetim, raporlar (salt okunur) |
| `finans@avm.example.com` | Finans | Ciro kirası onayı, ERP aktarımı, düzeltme onayı, sözleşmeler |
| `denetci@avm.example.com` | Denetçi | Denetim masası, vakalar, belge talebi, karar |
| `analist@avm.example.com` | Analist | Kural ayarları, model doğrulama, dış veri yönetimi |
| `lalezar@avm.example.com` | AVM yönetimi | Yalnız Lalezar AVM |
| `magaza@modakuzey.example.com` | Kiracı mağaza | Yalnız kendi mağazası |
| `merkez@modakuzey.example.com` | Kiracı merkez | Kiracının tüm mağazaları, Excel, API anahtarı |
| `merkez@bereket.example.com` | Kiracı merkez | Bereket Market (API ile veri gönderen kiracı) |
| `ymm@denetim.example.com` | Dış denetçi | Kiracının raporlarını salt okunur görür |
| `magaza@vadi.example.com` | Kiracı mağaza | Vadi, Lalezar L-120 (sunum senaryosunda belge talebini yanıtlayan kiracı) |

**Sunum senaryosu (S15):** Vadi L-120'nin son beyan edilen ayın (16 Aralık için Kasım) beyanı Z raporları ve banka POS'un yaklaşık %20 altındadır. Mağaza denetim masasında ilk sırada, kiracı karnesinde E notundadır ve vakası açık değildir: denetçi vakayı açar, belge ister, kiracı portaldan yanıtlar, denetçi Z raporu farkıyla karar verir, ek ciro kirası tahakkuka düşer. Senaryo `DEMO_TODAY`'e göre her zaman son beyan edilen aya kurulur.

Demo verisi: 2 AVM (Lalezar AVM İstanbul, Defne AVM İzmir), 39 kiracı, 57 mağaza, 1 Ocak 2025'ten 15 Aralık 2026'ya kadar aylık, 3 aylık ve yıllık beyanlar (yaklaşık 1.700), günlük Z raporları, POS gün sonları, saatlik ziyaretçi sayımı, endeksler, hava ve takvim verisi. Senaryolar arasında eksik beyan eden, Z raporunda boşluk bırakan, ÖKC dışı POS kullanan ve tadilat nedeniyle kapanan mağazalar vardır.

## Entegrasyon API'si

Kiracının ERP'si, ÖKC'si veya POS sağlayıcısı, portaldan üretilen API anahtarıyla veri gönderir. Anahtar yalnız bir kez gösterilir; veritabanında SHA-256 özeti saklanır.

| Uç nokta | Yetki | Açıklama |
| --- | --- | --- |
| `POST /api/v1/beyan/donem` | `beyan:donem` | Aylık, 3 aylık veya yıllık ciro beyanı |
| `POST /api/v1/okc/z-raporu` | `okc:z_raporu` | ÖKC Z raporu |
| `POST /api/v1/pos/gun-sonu` | `pos:gun_sonu` | Banka POS gün sonu |
| `GET /api/v1/saglik` | — | Servis durumu |

```bash
curl -X POST http://localhost:3000/api/v1/okc/z-raporu \
  -H "Authorization: Bearer avm_demo_bereket_erp_2026_ornek" \
  -H "Content-Type: application/json" \
  -d '{
    "cihazSeriNo": "<Entegrasyonlar ekranındaki cihaz seri no>",
    "isGunu": "2026-12-15", "zNo": 9001,
    "kumulatifToplam": 98765432.10, "kdvHaricToplam": 110453.20, "kdvToplam": 6627.19,
    "kartToplam": 98000, "nakitToplam": 19080.39, "fisAdedi": 318
  }'
```

Yanıt kodları: `201` alındı, `400` geçersiz JSON, `401` anahtar geçersiz, `403` yetki kapsamı yok, `404` birim veya cihaz kiracıya ait değil, `409` aynı gün ya da aynı Z no tekrarı, `422` alan bazında doğrulama hatası.

Kabul edilen her istek, gelen haliyle değiştirilemez ham kayıt olarak da saklanır. Aynı gün için ikinci beyan reddedilir; düzeltme portaldan talep edilir. Entegrasyonlar ekranındaki simülatör, gerçek bir cihaz olmadan aynı akışı dener.

## Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` / `npm start` | Üretim derlemesi ve sunucusu |
| `npm run db:setup` | Şemayı sıfırlar, göçleri uygular, demo verisini ve analizi üretir |
| `npm run db:migrate` | Yalnız göçleri uygular (canlı ortam) |
| `npm run db:generate` | Şema değişikliğinden yeni göç üretir (drizzle-kit) |
| `npm test` | Birim testleri ve RLS entegrasyon testi (Vitest) |
| `npm run test:smoke` | Çalışan uygulamada her demo kullanıcısıyla tüm sayfaları ve API yanıt kodlarını dener |
| `npm run lint` / `npm run typecheck` | ESLint ve TypeScript denetimi |

CI (`.github/workflows/ci.yml`) her gönderimde PostgreSQL servisiyle lint, tip denetimi, tohum verisi, testler, üretim derlemesi ve duman testini çalıştırır. Duman testi 10 demo kullanıcısının her biriyle 30 sayfayı açar: yetkili sayfaların hatasız açıldığını, yetkisizlerin `/yetkisiz`e yönlendiğini denetler.

## Proje yapısı

```
src/
  app/                 Next.js App Router sayfaları
    (app)/             Oturum gerektiren ekranlar (AVM tarafı ve /portal)
    api/v1/            Kiracı entegrasyon API'si
    api/               Excel, CSV ve ERP çıktıları
    giris/             Giriş ekranı
  components/          Arayüz kiti, grafikler, formlar, yerleşim
  domain/              Saf iş mantığı (veritabanına dokunmaz, birim testli)
    rent.ts            Ciro kirası, kademeler, eşik ciro
    forecast/          Tahmini ciro modelleri
    rules/             Kural kataloğu ve motoru (R01–R24)
    risk.ts            Risk skoru ve rastgele örneklem
    ingest/            Beyan, Z raporu ve POS doğrulama şemaları
  server/
    queries/           Ekran sorguları (yetki kapsamıyla)
    actions/           Sunucu eylemleri (form gönderimleri)
    services/          Analiz ve veri alım servisleri
    audit.ts           Denetim izi
  db/                  Drizzle şeması, bağlantı ve kapsamlı işlem (withScope)
  lib/                 Tarih, biçimlendirme, oturum ve yetki
drizzle/               SQL göçleri (şema, RLS politikaları, tetikleyiciler)
scripts/seed/          Tohumlanmış, tekrarlanabilir demo verisi üretici
tests/                 Birim ve entegrasyon testleri
```

## Güvenlik ve KVKK

- **Veri yalıtımı veritabanında:** Uygulama, RLS'yi aşamayan `avm_app` rolüyle bağlanır. Her istek kullanıcının organizasyon, AVM, kiracı ve birim kapsamını işlem başına ayarlar; politikalar kapsam dışındaki satırları gizler ve yazmayı engeller. Kod hatası olsa bile kiracı başka kiracının verisini göremez (entegrasyon testi bunu doğrular).
- **Rol bazlı yetki:** 8 rol. Görevler ayrılığı uygulanır: denetçi kira onaylamaz, finans kural değiştirmez, analist vaka yönetmez.
- **Değiştirilemez denetim izi:** Her yazma işlemi, önceki kaydın SHA-256 özetine bağlanan bir kayıt üretir. Güncelleme ve silme tetikleyiciyle engellenir; zincir bütünlüğü ekrandan doğrulanır.
- **Beyan kilidi:** Kapanan dönemin beyanları değiştirilemez; düzeltme yeni sürüm olarak eklenir, eski sürüm saklanır.
- **Oturum:** 256 bitlik rastgele belirteç `HttpOnly` çerezde taşınır, veritabanında yalnız SHA-256 özeti tutulur; ayrıcalıklı rollerde 15 dakikalık hareketsizlik süresi.
- **Veri minimizasyonu:** Kiracı verisi şirket düzeyindedir; kişisel veri yalnız kullanıcı hesaplarındadır. Kart verisi yalnız gün sonu toplamı olarak alınır, kart numarası hiçbir yerde tutulmaz.

## MVP sınırları

Bu sürüm demo ve pilot amaçlıdır. Bir sonraki fazda planlananlar:

- Yüklenen belge dosyalarının içeriği saklanmaz; yalnız dosya adı ve beyan edilen tutarlar kaydedilir. Nesne depolama ve Z raporu OCR'ı Faz 2'dedir.
- Çok faktörlü kimlik doğrulama (MFA) alanı veride vardır, doğrulama akışı Faz 2'dedir.
- Analiz isteğe bağlı ve tohum sırasında çalışır; zamanlanmış gece işi Faz 2'dedir.
- ÖKC ve POS entegrasyonu API sözleşmesi ve simülatörle gösterilir; gerçek cihaz ve banka bağlantıları pilot sırasında kurulur.
- Dış veriler (ziyaretçi, AYD, TÜFE, hava) demo verisidir; canlıda ilgili sağlayıcılardan otomatik çekilir.
