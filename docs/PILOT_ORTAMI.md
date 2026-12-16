# Müşteri pilot ortamı

Müşterinin kendi verisiyle denediği ortam: **https://pilot.bpmturkey.com** (Railway adresi
https://avm-pilot-production.up.railway.app). Demo ile aynı kodu çalıştırır ama ayrı bir servis ve ayrı, boş bir
veritabanı kullanır; demo hesapları ve kurgusal veri yoktur.

## Railway kurulumu

Demo ile aynı projede ("alert-respect") iki yeni kaynak:

1. **Postgres-pilot**: yeni PostgreSQL veritabanı (demo veritabanından tamamen ayrı).
2. **avm-pilot** servisi: GitHub `emrebpm/avm-ciro-denetimi`, dal **`main`** (demo ile aynı), "Wait for CI" açık,
   sağlık yolu `/api/v1/saglik`, EU West (Amsterdam). **Serverless (uyku) açık**: ~10 dakika istek gelmezse servis
   uyur, ilk istekte birkaç saniyede uyanır; uyurken bildirim zamanlayıcısı çalışmaz. Müşteri pilotu düzenli
   kullanmaya başlayınca (hatırlatma ve haftalık özet gerekiyorsa) Settings → Serverless kapatılır.
   Alan adı: Squarespace'te CNAME `pilot` → `z6kmxplc.up.railway.app` ve TXT `_railway-verify.pilot`.

Servis değişkenleri:

| Değişken | Değer |
| --- | --- |
| `DATABASE_OWNER_URL` | `${{Postgres-pilot.DATABASE_URL}}` |
| `DEMO_MODE` | `false` |
| `KURULUM_ANAHTARI` | rastgele uzun bir değer (ilk yöneticiyi açarken bir kez sorulur) |
| `DATABASE_POOL_SIZE` | `8` |
| `TZ` | `Europe/Istanbul` |
| `PORT` | `3000` |

`DEMO_TODAY` ve `DEMO_API_KEY` **tanımlanmaz**: uygulama gerçek tarihi kullanır, demo verisi yüklenmez, gece sıfırlama çalışmaz.

Açılışta `scripts/hazirla.ts` şemayı kurar ve referans verisini ekler (`scripts/referans.ts`): 13 kategori,
kural kataloğu ve 2024–2027 ulusal takvim (resmî tatil, bayram, arefe). Sonraki açılışlarda yalnız eksik olanı ekler;
müşterinin ekrandan değiştirdiği kural eşiklerine dokunmaz. Yeni yılın dini bayramları `src/domain/holidays.ts`'e eklenir.

## İlk kurulum

1. Adres açılınca giriş ekranında "Platform henüz kurulmadı" bağlantısı görünür → `/kurulum`.
2. Kurulum anahtarı + şirket adı + ilk AVM (kod, ad, il, ilçe, kiralanabilir alan) + sistem yöneticisi (ad, e-posta, şifre).
3. Kurulum bir kez yapılır: veritabanında kullanıcı oluşunca `/kurulum` kapanır, anahtar işe yaramaz.

## Verinin yüklenmesi

Yönetim → **Veri aktarımı** (sistem yöneticisi ve finans rolü):

- **Şablonu indir**: tek Excel dosyası; AVM'ler, Mağazalar, Kiracılar, Sözleşmeler, Beyanlar sayfaları, her sütunun
  açıklaması ve kategori listesi. Kayıtlı veriler dosyada dolu gelir.
- Dosya seçilince önce **kontrol** edilir: aynı işlem veritabanında çalışıp geri alınır; ne ekleneceği, ne güncelleneceği
  ve hatalı satırlar (sayfa + satır numarasıyla) gösterilir. "İçe aktar" denince kaydedilir, hatalı satırlar atlanır.
- Kayıtlar anahtarla eşleşir (AVM kodu, AVM + birim kodu, vergi no, sözleşme no, birim + dönem): dosya yeniden
  yüklenince değişen alanlar güncellenir, hiçbir kayıt silinmez. Farklı tutarla kayıtlı beyan değiştirilmez (düzeltme talebiyle değişir).
- Geçmiş beyanlar kaynak `excel` olarak, ham kayıtla (raw_records) birlikte saklanır; süresi geçmiş dönemler geç sayılmaz.
- Beyan ya da sözleşme eklenince analiz kendiliğinden yeniden çalışır.

Kiracı kullanıcıları Yönetim → Kullanıcılar'dan açılır (geçici şifre bir kez gösterilir). Kullanıcı şifresini sağ üstteki
menüden **Hesabım ve şifre** sayfasında değiştirir; unutan kullanıcıya yönetici listeden yeni geçici şifre üretir.

## Yayın akışı

- Demo (avm.bpmturkey.com) ve pilot (pilot.bpmturkey.com) aynı koddur: ikisi de `main` dalından, CI geçince
  aynı anda güncellenir. Tek fark veritabanı ve `DEMO_MODE`: demo kurgusal veriyle her gece sıfırlanır, pilotun
  verisi kalıcıdır.
- Bu yüzden main'e giren her değişiklik müşteri verisi üzerinde de çalışır: göçler (drizzle/) geriye uyumlu
  yazılmalı ve veri silmemeli, ekranlar veri yokken de hatasız açılmalı (pilot boş veritabanıyla başlar).
- Railway'de harcama üst sınırı 10 $/ay (Usage → Spend limits); dolarsa iki ortam da durur.

## Bilinen sınırlar (Faz 2)

- İki adımlı giriş (TOTP) yok; e-postayla davet ve şifre sıfırlama yok (yönetici geçici şifre üretir).
- Z raporu / POS cihaz listesi Excel aktarımında yok; cihazlar entegrasyon ekranından tanımlanır.
