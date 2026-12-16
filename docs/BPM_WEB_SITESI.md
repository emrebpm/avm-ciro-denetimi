# bpmturkey.com'a AVM Ciro Denetimi girişi ekleme

Platform, BPM Türkiye'nin bir ürünü olarak açılır: giriş ekranında BPM logosu `bpmturkey.com`'a,
üst menü Sürdürülebilirlik Platformu'na (`app.bpmturkey.com`) ve iletişim bölümüne bağlanır.
Kenar çubuğunun altında da "BPM Türkiye platformu" bağlantısı vardır. Adresler `src/lib/brand.ts` içindedir.

Siteden platforma bağlantı için platformun internette bir adresi olmalıdır. Önerilen adres,
mevcut Sürdürülebilirlik Platformu (`app.bpmturkey.com`) ile aynı düzende: **`avm.bpmturkey.com`**.
Aşağıdaki parçalarda bu adres kullanıldı; farklı bir adres seçilirse yalnız `href` değişir.

## 1. Üst menü: "Platforma Giriş" yerine iki platformlu açılır menü

```html
<div class="bpm-platforms">
  <button type="button" class="bpm-platforms__btn" aria-haspopup="true">Platforma Giriş</button>
  <div class="bpm-platforms__menu" role="menu">
    <a role="menuitem" href="https://app.bpmturkey.com">
      <strong>Sürdürülebilirlik Platformu</strong>
      <span>TSRS, ESRS ve GRI raporlama</span>
    </a>
    <a role="menuitem" href="https://avm.bpmturkey.com/giris">
      <strong>AVM Ciro Denetimi</strong>
      <span>Kiracı ciro beyanı, belge ve tahmin denetimi</span>
    </a>
  </div>
</div>

<style>
  .bpm-platforms { position: relative; display: inline-block; }
  .bpm-platforms__btn { background: #181878; color: #fff; border: 0; padding: 12px 20px; font: 600 14px Archivo, sans-serif; cursor: pointer; }
  .bpm-platforms__menu { display: none; position: absolute; right: 0; top: 100%; min-width: 300px; background: #fff; box-shadow: 0 16px 40px rgba(0,0,0,.18); padding: 8px; z-index: 50; }
  .bpm-platforms:hover .bpm-platforms__menu, .bpm-platforms:focus-within .bpm-platforms__menu { display: block; }
  .bpm-platforms__menu a { display: block; padding: 10px 12px; color: #111; text-decoration: none; }
  .bpm-platforms__menu a:hover { background: #f2f2f8; }
  .bpm-platforms__menu strong { display: block; font: 600 14px Archivo, sans-serif; }
  .bpm-platforms__menu span { font: 13px Archivo, sans-serif; color: #555; }
</style>
```

## 2. "Platform" bölümüne ikinci kart

```html
<a class="bpm-platform-card" href="https://avm.bpmturkey.com/giris">
  <span class="bpm-platform-card__tag">Yeni</span>
  <strong>AVM Ciro Denetimi</strong>
  <p>Kiracıların günlük ciro beyanını Z raporu ve banka POS kayıtlarıyla eşleştirir,
     ziyaretçi ve emsal verisiyle beklenen ciroyu hesaplar, kira kaybı riskini sıralar.</p>
  <span class="bpm-platform-card__cta">Platforma giriş yapın →</span>
</a>

<style>
  .bpm-platform-card { display: block; max-width: 420px; padding: 28px; border: 1px solid #dcdcea; color: #111; text-decoration: none; font-family: Archivo, sans-serif; }
  .bpm-platform-card:hover { border-color: #181878; }
  .bpm-platform-card__tag { display: inline-block; background: #181878; color: #fff; font-size: 12px; padding: 2px 8px; margin-bottom: 12px; }
  .bpm-platform-card strong { display: block; font: 600 22px "Source Serif 4", Georgia, serif; margin-bottom: 8px; }
  .bpm-platform-card p { margin: 0 0 16px; color: #444; line-height: 1.55; }
  .bpm-platform-card__cta { color: #181878; font-weight: 600; }
</style>
```

## 3. Alt bilgi (footer) bağlantısı

```html
<a href="https://avm.bpmturkey.com/giris">AVM Ciro Denetimi</a>
```
