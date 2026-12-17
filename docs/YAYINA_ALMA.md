# Yayına alma

Platform Railway'de çalışır (Hobby planı, EU West / Amsterdam). Canlı adres: https://avm.bpmturkey.com
(DNS etkinleşene kadar https://avm-ciro-denetimi-production.up.railway.app).

## Nasıl çalışır

- `main` dalına gönderilen her değişiklik, GitHub Actions (CI) geçtikten sonra Railway'de kendiliğinden yayına çıkar.
- Railway depodaki `Dockerfile`'ı kullanır. Konteyner açılırken `scripts/baslat.sh` önce veritabanını hazırlar
  (`scripts/hazirla.ts`), sonra `next start` ile web sunucusunu açar.
- Hazırlık her açılışta güvenle çalışır ve veriyi silmez:
  1. `avm_app` rolünü oluşturur ya da şifresini günceller (tablo sahibi değil, RLS'yi aşamaz).
  2. Veritabanı boşsa ve `DEMO_MODE=true` ise demo verisini yükler; doluysa yalnız yeni göçleri uygular. Demo verisi yalnız
     boş ya da demo kaydı (`demo_meta`) olan veritabanında yeniden üretilir; gerçek veri `DEMO_MODE=true` ile de silinmez.
- Sağlık denetimi: `/api/v1/saglik`.

## Railway ayarları

Proje: Postgres veritabanı + `avm-ciro-denetimi` servisi (GitHub: `emrebpm/avm-ciro-denetimi`, dal `main`, "Wait for CI" açık).

Servis değişkenleri:

| Değişken | Değer |
| --- | --- |
| `DATABASE_OWNER_URL` | `${{Postgres.DATABASE_URL}}` (Railway'in kendi referansı) |
| `DEMO_MODE` | Yalnız demo serviste `true` (demo verisi yüklenir, gece sıfırlanır, giriş ekranında demo hesapları görünür); gerçek müşteri verisinde `false` |
| `DEMO_TODAY` | Tanımsız: demo verisi her gece o günün tarihine göre yeniden üretilir. Bir tarihe sabitlemek için `2026-12-16` gibi bir değer verin. |
| `SATIS_ANAHTARI` | İsteğe bağlı, en az 16 karakter. Verilirse `/satis` ekranı bu anahtarla açılır: demo içindeki görüşme talepleri ve günlük demo girişleri. Boşsa ekran yoktur. Pilot servisinde tanımlanmaz. |
| `DATABASE_POOL_SIZE` | `8` |
| `TZ` | `Europe/Istanbul` |
| `PORT` | `3000` |

İsteğe bağlı (yapay zekâ özellikleri; tanımlı değilse bu ekranlar demo moduyla çalışır):

| Değişken | Değer |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude API anahtarı. "Soru sor" ekranı ve Z raporu fotoğrafından okuma bunu kullanır. |
| `ASISTAN_MODEL` | Varsayılan `claude-opus-5-5`. Daha ucuz seçenek: `claude-haiku-5-5`. |
| `OCR_MODEL` | Z raporu okuma modeli; boşsa `ASISTAN_MODEL`. |

Bildirimler (isteğe bağlı; tanımlı değilse mesaj gönderilmez, Yönetim > Bildirimler ekranındaki kayda yazılır):

| Değişken | Değer |
| --- | --- |
| `APP_URL` | E-postadaki bağlantıların adresi: demo `https://avm.bpmturkey.com`, pilot `https://pilot.bpmturkey.com` |
| `RESEND_API_KEY` | Haftalık özet e-postası (resend.com; bpmturkey.com alan adı Resend'de doğrulanmış olmalı) |
| `MAIL_FROM` | Varsayılan `AVM Ciro Denetimi <bildirim@bpmturkey.com>` |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Meta WhatsApp Cloud API (kalıcı sistem kullanıcısı belirteci ve numara kimliği) |
| `WHATSAPP_TEMPLATE` | Onaylı şablon adı, varsayılan `beyan_hatirlatma` (metin Bildirimler ekranında) |
| `ILETIMERKEZI_KEY`, `ILETIMERKEZI_HASH`, `SMS_GONDEREN` | SMS (iletiMerkezi API anahtarı ve BTK onaylı gönderici adı). WhatsApp hata verirse ya da kurulu değilse SMS kullanılır. |
| `BILDIRIM_ZAMANLAYICI` | `false` ise zamanlayıcı çalışmaz (varsayılan açık) |

Zamanlayıcı (scripts/zamanlayici.mjs) web sunucusuyla aynı konteynerde çalışır: her pazartesi 08:30 haftalık özet,
her gün 10:00 beyan hatırlatması. Aynı hafta ya da gün ikinci kez çalışsa da kimseye yinelenmez. Dışarıdan
tetiklemek için `ZAMANLAYICI_ANAHTARI` verip `POST /api/zamanli/haftalik-ozet` (Authorization: Bearer anahtar).
Demo hesaplarının adresleri (example.com) hiçbir zaman gönderilmez.

Modele kiracı rakamı gitmez: "Soru sor"da yalnız soru ve kategori/AVM adları, Z raporu okumada yalnız
fotoğraf ve kiracının yazarkasa seri numaraları gönderilir. Fotoğraf okunduktan sonra serviste saklanmaz.

`avm_app` rolünün şifresi ayrıca girilmez: tablo sahibinin şifresinden türetilir (`src/db/url.ts`).
İstenirse `AVM_APP_PASSWORD` ile ayrı bir şifre verilebilir.

Demo verisinin ERP API anahtarı canlıda sabit değildir: veritabanı ilk kurulurken rastgele üretilir ve
dağıtım günlüğüne (Deploy Logs) bir kez yazılır.

## Alan adı

`avm.bpmturkey.com` Railway'de servis alan adı olarak tanımlıdır. Squarespace Domains'te iki kayıt gerekir:

| Tür | Ad | Değer |
| --- | --- | --- |
| CNAME | `avm` | `cimqukte.up.railway.app` |
| TXT | `_railway-verify.avm` | Railway panelinde gösterilen `railway-verify=...` değeri |

HTTPS sertifikasını Railway kendisi alır ve yeniler. Web sitesi bağlantısı için: `docs/BPM_WEB_SITESI.md`.

## Müşteri pilot ortamı

https://pilot.bpmturkey.com: aynı kod (`main`), ayrı servis ve müşterinin kendi kalıcı veritabanı, demo kipi kapalı.
Ayrıntı: `docs/PILOT_ORTAMI.md`.

## Demo verisini sıfırlamak

Veritabanını boşaltıp servisi yeniden başlatmak yeterlidir: açılışta demo verisi yeniden yüklenir.
Bu işlem tüm kayıtları siler; gerçek veri varken yapılmamalıdır.

## Kendi sunucunuzda

`deploy/docker-compose.yml` aynı imajla PostgreSQL + uygulamayı çalıştırır (`deploy/.env.example`).
