import type { ReactNode } from "react";
import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { BPM } from "@/lib/brand";
import { AUTO_STEPS } from "@/domain/wizard/autopilot";
import { LangSwitch } from "./lang-switch";

/**
 * Açılış sayfası: giriş ekranı, tanıtım e-postalarındaki bağlantıyla gelen AVM yönetimleri için ürün sayfası
 * düzenindedir. Giriş ve demo kartı en üstte kalır; altında AI ile denetim, beyandan tahakkuka akış,
 * güvenlik, sık sorulanlar ve görüşme talebi gelir. Ekran görüntüleri demo verisinden alınmıştır
 * (public/giris/acilis, tasarım değişince yeniden üretilmeli).
 *
 * Metin dili: "denetim" kiracıyı suçlayan bir dil değil; "şeffaf ciro beyanı ve otomatik doğrulama".
 * Fiyat yok. Rakamlar üründen (kural kataloğu, istatistik testleri, otomatik koşu adımları).
 */

const wrap = "mx-auto w-full max-w-[1200px] px-5 sm:px-8";
const kicker = "flex items-center gap-2.5 text-[13px] font-semibold text-brand-600";
const h2 = "mt-3 font-display text-[28px] leading-[1.12] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]";
const lead = "mt-4 text-[16px] leading-relaxed text-ink-2";
const textLink = "inline-flex items-center gap-1.5 text-[14px] font-semibold text-brand-600 underline decoration-brand-200 underline-offset-[5px] hover:decoration-brand-600";

function Kicker({ n, children }: { n: string; children: ReactNode }) {
  return (
    <p className={kicker}>
      <span className="tnum text-ink-4">{n}</span>
      <span aria-hidden className="h-px w-6 bg-brand-600" />
      {children}
    </p>
  );
}

/** Ürün ekranı: ince çerçeve, altında rapor tarzı açıklama (kurgusal veri ibaresiyle). */
function Shot({ src, alt, caption, width, height, priority }: { src: string; alt: string; caption: string; width: number; height: number; priority?: boolean }) {
  return (
    <figure className="min-w-0">
      <div className="overflow-hidden rounded-[8px] border border-line-strong bg-surface shadow-[0_1px_2px_rgba(15,27,51,0.06),0_18px_40px_-18px_rgba(15,27,51,0.28)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} width={width} height={height} loading={priority ? "eager" : "lazy"} decoding="async" className="block h-auto w-full" />
      </div>
      <figcaption className="mt-3 text-[12.5px] leading-snug text-ink-3">{caption}</figcaption>
    </figure>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-5 space-y-2.5">
      {items.map((s) => (
        <li key={s} className="flex gap-3 text-[14.5px] leading-snug text-ink-2">
          <span aria-hidden className="mt-[7px] size-[7px] shrink-0 bg-brand-600" />
          <span>{s}</span>
        </li>
      ))}
    </ul>
  );
}

export async function Landing({ loginPanel, tileWall, hasDemo, presenting }: { loginPanel: ReactNode; tileWall: ReactNode; hasDemo: boolean; presenting: boolean }) {
  const t = await getT();
  const meetingHref = `mailto:${BPM.contact}?subject=${encodeURIComponent(t("AVM Ciro Denetimi görüşme talebi"))}&body=${encodeURIComponent(
    t("Merhaba,\n\nAVM Ciro Denetimi için 30 dakikalık bir görüşme talep ediyorum.\n\nFirma:\nAVM sayısı:\nUygun gün ve saat:\n"),
  )}`;
  const demoHref = hasDemo ? "#demo" : "#giris";
  const nav = [
    { href: "#ai", label: t("AI ile denetim") },
    { href: "#nasil", label: t("Nasıl çalışır") },
    { href: "#guvenlik", label: t("Güvenlik ve KVKK") },
    { href: "#sss", label: t("Sık sorulanlar") },
  ];
  const sources = [t("Z raporu (ÖKC)"), t("Banka POS gün sonu"), t("Banka hesap hareketi"), t("Ziyaretçi sayımı"), t("AYD ciro endeksi"), t("Kategori TÜFE'si")];
  const faq = [
    {
      q: t("Kurulum için ne gerekiyor?"),
      a: t(
        "Platform bulutta çalışır; sunucu ya da program kurulmaz. Mağaza, kiracı, sözleşme ve geçmiş beyanlar tek Excel şablonuyla aktarılır; dosya önce kontrol edilir, onaylayınca kaydedilir.",
      ),
    },
    {
      q: t("Kiracılar sisteme nasıl katılır?"),
      a: t(
        "AVM yönetimi kiracı kullanıcılarını tanımlar. Kiracı beyanını web portalından ya da telefondan girer, Z raporunu fotoğrafla yükleyebilir; zincir mağazalar Excel ya da API ile toplu gönderir.",
      ),
    },
    {
      q: t("Kiracılar Z raporu ve POS kaydı vermek zorunda mı?"),
      a: t(
        "Yükümlülük kira sözleşmesinden gelir. Platform, sözleşmesinde belge protokolü olan kiracılardan belgeyi ister ve gelmeyenleri ayrıca listeler; belgesi olmayan mağazanın beyanı tahmin modeli ve istatistik testleriyle kontrol edilir.",
      ),
    },
    {
      q: t("Muhasebe ya da ERP sistemimize nasıl aktarılır?"),
      a: t(
        "Onaylanan ciro kirası tahakkukları ERP partisi olarak CSV dosyasıyla dışa aktarılır; her parti içerik özetiyle kayıt altındadır. Kiracı beyanı ve POS verisi için REST API vardır.",
      ),
    },
    {
      q: t("Yapay zekâ verilerimizi görür mü?"),
      a: t(
        "Hesaplar ve rakamlar platformda kalır. Yapay zekâ rapor ve özet metnini yazar; kiracı adları ona takma adla gider. İsterseniz yapay zekâ kapatılır, metinler kural tabanlı hazırlanır.",
      ),
    },
    {
      q: t("Demo ile pilot arasındaki fark ne?"),
      a: t(
        "Demo kurgusal veriyle çalışır ve her gece sıfırlanır. Pilot, kendi verinizle açılan ayrı bir ortamdır; veritabanı demodan tamamen ayrıdır.",
      ),
    },
  ];
  const flow = [
    {
      id: "kiraci",
      step: t("Beyan toplama"),
      title: t("Kiracı beyanını portaldan verir, telefondan bile"),
      body: t(
        "Her kiracı yalnız kendi mağazalarını görür; aylık, üç aylık ya da yıllık beyanı sözleşmedeki son güne göre girer. Zincir mağazalar Excel ya da API ile toplu gönderir.",
      ),
      bullets: [
        t("Z raporu fotoğrafından okunur, kiracı onaylayınca kaydedilir"),
        t("Son gün yaklaşınca e-posta, WhatsApp ya da SMS hatırlatması"),
        t("Gönderilen beyan kilitlenir; değişiklik düzeltme talebiyle yapılır"),
      ],
      figure: (
        <figure className="min-w-0">
          <div className="grid grid-cols-2 gap-4 sm:gap-6">
            {[
              { src: "/giris/acilis/portal-ozet.webp", alt: t("Kiracı portalı özet ekranı, telefonda") },
              { src: "/giris/acilis/portal-beyan.webp", alt: t("Kiracı portalında beyan girişi, telefonda") },
            ].map((s, i) => (
              <div key={s.src} className={i ? "mt-10" : undefined}>
                <div className="overflow-hidden rounded-[14px] border border-line-strong bg-surface shadow-[0_1px_2px_rgba(15,27,51,0.06),0_18px_40px_-18px_rgba(15,27,51,0.28)]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.src} alt={s.alt} width={560} height={1212} loading="lazy" decoding="async" className="block h-auto w-full" />
                </div>
              </div>
            ))}
          </div>
          <figcaption className="mt-3 text-[12.5px] leading-snug text-ink-3">{t("Kiracı portalı, telefonda: özet ve beyan girişi · kurgusal veri")}</figcaption>
        </figure>
      ),
    },
    {
      id: "dogrulama",
      step: t("Doğrulama"),
      title: t("Beyan, Z raporu ve banka POS kaydıyla yan yana gelir"),
      body: t(
        "Beyan edilen ciro; günlük Z raporları, banka POS gün sonu ve ziyaretçi, sektör endeksi ve takvimden hesaplanan beklenen ciroyla karşılaştırılır. Fark tahmin aralığının dışına çıkınca işaret düşer.",
      ),
      bullets: [
        t("Belgeye dayanan fark kesin bulgu, tahmine dayanan fark sinyal olarak ayrılır"),
        t("Regresyon, Benford, iade ve iptal dahil 8 istatistik testi"),
        t("Her rakamın nasıl hesaplandığı ekranda açıklanır"),
      ],
      figure: (
        <Shot
          src="/giris/acilis/magaza-analizi.webp"
          width={1400}
          height={957}
          alt={t("Mağaza analizi: aylık beyan, beklenen ciro, Z raporu ve banka POS kaydı aynı grafikte")}
          caption={t("Mağaza analizi: beyan, beklenen ciro ve belgeler aynı grafikte · kurgusal veri")}
        />
      ),
    },
    {
      id: "oncelik",
      step: t("Önceliklendirme"),
      title: t("Önce hangi mağazaya bakılacağı belli"),
      body: t(
        "Denetim masası mağazaları risk puanına ve kira etkisine göre sıralar. Kesin bulgu taşıyan mağaza için vaka açılır, kiracıdan tek tuşla belge istenir; yazışma ve yüklenen belge kayıtlı kalır.",
      ),
      bullets: [
        t("Risk matrisi: kira etkisi ve risk puanı tek bakışta"),
        t("Tarafsızlık için düşük riskli mağazalardan rastgele örneklem"),
        t("Vaka adımları: belge talebi, yerinde denetim, karar"),
      ],
      figure: (
        <Shot
          src="/giris/acilis/denetim-masasi.webp"
          width={1400}
          height={957}
          alt={t("Denetim masası: incelenmesi önerilen mağazalar, tahmini kira etkisi ve risk matrisi")}
          caption={t("Denetim masası: risk sırası ve kira etkisi · kurgusal veri")}
        />
      ),
    },
    {
      id: "kira",
      step: t("Ciro kirası"),
      title: t("Fark ciro kirasına, kira ERP'ye geçer"),
      body: t(
        "Ciro kirası sözleşmedeki oranlar ve asgari kirayla hesaplanır; denetimde bulunan fark aynı deftere yazılır. Onaylanan kayıt değişmez, düzeltme ayrı satır olur ve onaylı kayıtlar ERP'ye aktarılır.",
      ),
      bullets: [t("Kademeli oran, asgari kira ve yıl sonu mutabakatı"), t("Sözleşmeye göre geç beyan cezası"), t("Onay, ters kayıt ve ERP partisi denetim izinde")],
      figure: (
        <Shot
          src="/giris/acilis/ciro-kirasi.webp"
          width={1400}
          height={957}
          alt={t("Ciro kirası tahakkuk defteri: matrah, asgari kira, ciro kirası ve geç beyan cezası")}
          caption={t("Ciro kirası: aylık tahakkuk defteri · kurgusal veri")}
        />
      ),
    },
  ];
  const security = [
    {
      title: t("Veritabanı düzeyinde yalıtım"),
      body: t("Her AVM'nin ve kiracının verisi satır düzeyi güvenlikle ayrılır; kiracı yalnız kendi mağazalarını görür."),
    },
    {
      title: t("Denetim izi"),
      body: t("Beyan, düzeltme, onay ve dışa aktarma: kimin, ne zaman, neyi değiştirdiği kayıt altındadır."),
    },
    {
      title: t("Belge mührü"),
      body: t("Yüklenen her belge SHA-256 özetiyle saklanır; uygulama kaydı sonradan değiştiremez."),
    },
    {
      title: t("KVKK ve yapay zekâ"),
      body: t("Rakamlar platformda hesaplanır; yapay zekâya kiracı adı yerine takma ad gider."),
      link: { href: "/aydinlatma", label: t("KVKK Aydınlatma Metni") },
    },
  ];

  return (
    <div className="min-h-screen bg-surface text-ink">
      <a href="#giris" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-[6px] focus:bg-white focus:px-3 focus:py-2 focus:text-[#0f1b33]">
        {t("Girişe geç")}
      </a>
      {/* Üst çubuk: sayfa kayarken üstte kalır; koyu zemin hem kahraman bölümünde hem beyaz bölümlerde okunur. */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0a1426]/90 text-white backdrop-blur-md">
        <div className={`${wrap} flex h-16 items-center justify-between gap-4`}>
          <a href={BPM.site} className="flex min-w-0 items-center gap-3" aria-label={t("BPM Türkiye ana sayfası")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bpm-logo-white.png" alt="BPM" width={66} height={28} className="h-7 w-auto" />
            <span aria-hidden className="h-5 w-px bg-white/25" />
            <span className="truncate font-display text-[15px] font-semibold tracking-[-0.01em]">AVM Ciro Denetimi</span>
          </a>
          <nav aria-label={t("Sayfa bölümleri")} className="hidden items-center gap-7 text-[13.5px] font-medium text-white/75 lg:flex">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="hover:text-white">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-4">
            <div className="hidden sm:block">
              <LangSwitch />
            </div>
            <a href="#giris" className="rounded-[8px] border border-white/30 px-3 py-1.5 text-[13.5px] font-semibold text-white hover:bg-white/10">
              {t("Giriş yap")}
            </a>
          </div>
        </div>
      </header>

      <main>
        {/* 1. Kahraman bölümü: dürüst bir başlık, ürünün ne yaptığı ve hemen yanında giriş / demo kartı. */}
        {/* Ekranı tam kaplar (üst çubuk h-16 + 1 px çizgi hariç 100svh): beyaz bölümler ancak aşağı kaydırınca gelir. */}
        <section className="relative isolate flex min-h-[calc(100svh-4rem-1px)] flex-col overflow-clip bg-[#0a1426] text-white">
          {tileWall}
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(10,20,38,0.9)_0%,rgba(10,20,38,0.62)_45%,rgba(10,20,38,0.15)_100%)]" />
          {/* Telefonda sıra: başlık, giriş/demo kartı, göstergeler; geniş ekranda kart sağ sütunda. */}
          <div className="flex flex-1 items-center">
          <div className={`${wrap} grid gap-8 py-12 sm:gap-10 sm:py-16 lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-[auto_auto] lg:gap-x-16 lg:gap-y-0 lg:py-16`}>
            <div className="min-w-0 lg:col-start-1 lg:row-start-1 lg:self-end">
              <p className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[4px] border border-white/20 bg-white/[0.07] px-2.5 py-1 text-[12.5px] font-semibold text-white/90">
                <span>{t("AI destekli")}</span>
                <span aria-hidden className="text-white/40">·</span>
                <span>{t("Şeffaf ciro beyanı ve otomatik doğrulama")}</span>
              </p>
              <h1 className="mt-5 max-w-[640px] font-display text-[34px] leading-[1.06] font-semibold tracking-[-0.03em] sm:text-[44px] lg:text-[52px]">
                {t("Ciro kirası, beyan edilen ciro kadar doğrudur.")}
              </h1>
              <p className="mt-5 max-w-[580px] text-[16.5px] leading-relaxed text-white/75 sm:text-[17.5px]">
                {t(
                  "Kiracı beyanlarını tek portalda toplayın; Z raporu, POS ve banka verisiyle otomatik doğrulayın. AI tüm testleri çalıştırır, bulguları ve raporu hazırlar; kararı ve onayı siz verirsiniz.",
                )}
              </p>
            </div>
            <div id="giris" className="flex scroll-mt-24 justify-center lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:items-center lg:justify-end">
              <div id="demo" className="flex w-full scroll-mt-28 justify-center lg:justify-end">
                {loginPanel}
              </div>
            </div>
            <div className="min-w-0 lg:col-start-1 lg:row-start-2 lg:self-start">
              <dl className="grid max-w-[600px] grid-cols-1 divide-y divide-white/15 border-y border-white/15 sm:grid-cols-3 sm:divide-x sm:divide-y-0 lg:mt-8">
                {[
                  { v: t("10 adım"), l: t("AI ile uçtan uca denetim koşusu") },
                  { v: t("22 kural · 8 test"), l: t("Beyan, belge ve sözleşme kontrolü") },
                  { v: t("Tek adres"), l: t("AVM yönetimi ve kiracı aynı platformda") },
                ].map((f) => (
                  <div key={f.v} className="flex items-baseline gap-4 py-3 sm:block sm:px-5 sm:py-4 sm:first:pl-0">
                    <dt className="sr-only">{f.l}</dt>
                    <dd className="w-[128px] shrink-0 font-display text-[17px] font-semibold tracking-[-0.01em] tnum sm:w-auto sm:text-[20px]">{f.v}</dd>
                    <dd className="text-[12.5px] leading-snug text-white/60 sm:mt-1">{f.l}</dd>
                  </div>
                ))}
              </dl>
              <a href={meetingHref} className="mt-7 inline-flex items-center gap-2 text-[14.5px] font-semibold text-white underline decoration-white/35 underline-offset-[6px] hover:decoration-white">
                {t("Kendi AVM'niz için 30 dakikalık görüşme talep edin")} <ArrowRight className="size-4 shrink-0" aria-hidden />
              </a>
            </div>
          </div>
          </div>
          {/* Sayfanın devamı olduğunu gösteren sessiz işaret (yalnız geniş ekranda; telefonda içerik zaten uzun). */}
          <a href="#ai" className="mx-auto mb-6 hidden flex-col items-center gap-1 text-[12.5px] font-medium text-white/55 hover:text-white lg:flex">
            {t("Ürünü tanıyın")}
            <ChevronDown className="size-4" aria-hidden />
          </a>
        </section>

        {/* 2. Doğrulama kaynakları şeridi: "logo duvarı" yerine ürünün gerçekten kullandığı veriler. */}
        <section aria-label={t("Doğrulama kaynakları")} className="border-b border-line bg-surface">
          <div className={`${wrap} flex flex-col gap-3 py-5 lg:flex-row lg:items-center lg:gap-8`}>
            <p className="shrink-0 text-[13px] font-semibold text-ink-3">{t("Beyan şu kaynaklarla karşılaştırılır")}</p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[14px] font-medium text-ink sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2">
              {sources.map((s, i) => (
                <li key={s} className="flex items-center gap-5">
                  {i ? <span aria-hidden className="hidden h-3.5 w-px bg-line-strong sm:block" /> : null}
                  {s}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 3. AI ile denetim: ürünün öne çıkan yanı; itiraz (veri güvenliği, kontrol bizde mi?) aynı blokta karşılanır. */}
        <section id="ai" className="scroll-mt-16 bg-canvas py-16 sm:py-20">
          <div className={`${wrap} grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start`}>
            <div className="min-w-0">
              <Kicker n="01">{t("AI ile denetim")}</Kicker>
              <h2 className={h2}>{t("Verileri yükleyin; denetimi AI baştan sona yürütsün.")}</h2>
              <p className={lead}>
                {t(
                  "Tek tuşla on adım sırayla çalışır: veri kontrolünden ciro kirası hesabına, istatistik testlerinden vaka açmaya, rapor ve sunuma kadar. Sonuç ekranı bulguları, kira etkisini ve öncelikli işleri tek sayfada toplar.",
                )}
              </p>
              <ol className="mt-6 grid gap-x-6 border-t border-line sm:grid-cols-2">
                {AUTO_STEPS.map((s, i) => (
                  <li key={s.key} className="flex items-baseline gap-3 border-b border-line py-2.5 text-[14px] text-ink">
                    <span className="w-5 shrink-0 text-[12.5px] font-semibold text-brand-600 tnum">{String(i + 1).padStart(2, "0")}</span>
                    {t(s.title)}
                  </li>
                ))}
              </ol>
              <div className="mt-6 border-l-2 border-brand-600 pl-4">
                <p className="text-[14px] font-semibold text-ink">{t("Sizin onayınız olmadan dışarıya bir şey gitmez")}</p>
                <p className="mt-1 text-[14px] leading-relaxed text-ink-2">
                  {t("E-posta taslağı onay kutusuna düşer, tahakkuk onaylanmaz, kiracıya talep gönderilmez. İsterseniz aynı adımları kendiniz, sırayla yürütürsünüz.")}
                </p>
              </div>
              <a href={demoHref} className={`${textLink} mt-7`}>
                {t("Demoda AI ile denetimi çalıştırın")} <ArrowRight className="size-4" aria-hidden />
              </a>
            </div>
            <div className="min-w-0 lg:sticky lg:top-24">
              <Shot
                src="/giris/acilis/ai-kosu.webp"
                width={1400}
                height={957}
                priority
                alt={t("AI denetim koşusu sonucu: tamamlanan adımlar, açılan vakalar ve yönetici özeti")}
                caption={t("AI denetim koşusu: 10 adım, yönetici özeti ve öncelikli işler · kurgusal veri")}
              />
            </div>
          </div>
        </section>

        {/* 4. Akış: her blok kendi içinde soru, cevap, kanıt (ekran) ve sonraki adımı taşır. */}
        <section id="nasil" className="scroll-mt-16 bg-surface py-16 sm:py-20">
          <div className={wrap}>
            <div className="max-w-[720px]">
              <Kicker n="02">{t("Nasıl çalışır")}</Kicker>
              <h2 className={h2}>{t("Beyandan ciro kirasına tek akış")}</h2>
              <p className={lead}>
                {t("Kiracı beyanı, belgeler, bulgu ve tahakkuk aynı kayıtta birbirine bağlıdır. Excel dosyaları ve e-posta yazışmaları arasında rakam taşınmaz.")}
              </p>
            </div>
            <div className="mt-12 space-y-16 sm:mt-16 sm:space-y-24">
              {flow.map((f, i) => (
                <article key={f.id} id={f.id} className={`grid scroll-mt-24 items-center gap-8 lg:gap-14 ${i % 2 ? "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"}`}>
                  <div className={i % 2 ? "min-w-0 lg:order-2" : "min-w-0"}>
                    <p className="text-[13px] font-semibold text-ink-3">
                      <span className="text-brand-600 tnum">{t("Adım {n}", { n: i + 1 })}</span> · {f.step}
                    </p>
                    <h3 className="mt-2 font-display text-[23px] leading-[1.2] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">{f.title}</h3>
                    <p className="mt-3 text-[15.5px] leading-relaxed text-ink-2">{f.body}</p>
                    <Bullets items={f.bullets} />
                  </div>
                  <div className={i % 2 ? "min-w-0 lg:order-1" : "min-w-0"}>
                    {f.id === "kiraci" ? <div className="mx-auto max-w-[460px]">{f.figure}</div> : f.figure}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Güvenlik ve KVKK. */}
        <section id="guvenlik" className="scroll-mt-16 border-t border-line bg-canvas py-16 sm:py-20">
          <div className={wrap}>
            <div className="max-w-[720px]">
              <Kicker n="03">{t("Güvenlik ve KVKK")}</Kicker>
              <h2 className={h2}>{t("Herkes yalnız kendi verisini görür.")}</h2>
            </div>
            <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {security.map((s) => (
                <div key={s.title} className="border-t-2 border-brand-600 pt-4">
                  <h3 className="text-[15.5px] font-semibold text-ink">{s.title}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{s.body}</p>
                  {s.link ? (
                    <a href={s.link.href} className={`${textLink} mt-3 text-[13.5px]`}>
                      {s.link.label} <ArrowRight className="size-3.5" aria-hidden />
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Sık sorulanlar: kalan itirazlar. */}
        <section id="sss" className="scroll-mt-16 bg-surface py-16 sm:py-20">
          <div className={`${wrap} grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]`}>
            <div>
              <Kicker n="04">{t("Sık sorulanlar")}</Kicker>
              <h2 className={h2}>{t("Kurulum, kiracılar, veri")}</h2>
              <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
                {t("Sorunuz burada yoksa yazın; aynı gün yanıtlayalım.")}{" "}
                <a href={meetingHref} className="font-semibold text-brand-600 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-600">
                  {BPM.contact}
                </a>
              </p>
            </div>
            <div className="border-t border-line">
              {faq.map((f) => (
                <details key={f.q} className="group border-b border-line">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[16px] font-semibold text-ink hover:text-brand-600 [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown className="size-5 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <p className="max-w-[720px] pb-5 text-[15px] leading-relaxed text-ink-2">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Son çağrı: görüşme ya da demo. */}
        <section aria-labelledby="iletisim-baslik" className="border-b border-white/10 bg-[#0f1b33] text-white">
          <div className={`${wrap} grid gap-8 py-14 sm:py-16 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center`}>
            <div className="max-w-[680px]">
              <h2 id="iletisim-baslik" className="font-display text-[27px] leading-[1.15] font-semibold tracking-[-0.025em] sm:text-[32px]">
                {t("Kendi AVM'nizin verisiyle 30 dakikada gösterelim.")}
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-white/75">
                {t("Kiracı listenizi ve son 12 ayın beyanlarını şablonla aktarın; ilk analizi görüşmede birlikte çalıştıralım.")}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a href={meetingHref} className="inline-flex h-12 items-center gap-2 rounded-[10px] bg-[#fff] px-5 text-[15px] font-semibold text-[#0f1b33] hover:bg-[#fff]/90">
                {t("Görüşme talep edin")} <ArrowRight className="size-4" aria-hidden />
              </a>
              {hasDemo ? (
                <a href={demoHref} className="inline-flex h-12 items-center gap-2 rounded-[10px] border border-white/40 px-5 text-[15px] font-semibold text-white hover:bg-white/10">
                  {t("Canlı demoyu açın")}
                </a>
              ) : null}
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#0a1426] text-white/70">
        <div className={`${wrap} grid gap-10 py-12 text-[13.5px] sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr]`}>
          <div>
            <a href={BPM.site} className="flex items-center gap-3 text-white" aria-label={t("BPM Türkiye ana sayfası")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/bpm-logo-white.png" alt="BPM" width={66} height={28} className="h-7 w-auto" />
              <span aria-hidden className="h-5 w-px bg-white/25" />
              <span className="font-display text-[15px] font-semibold">AVM Ciro Denetimi</span>
            </a>
            <p className="mt-4 max-w-[340px] leading-relaxed">{t("BPM Türkiye · Denetim, risk, strateji ve sürdürülebilirlik")}</p>
          </div>
          <div>
            <p className="font-semibold text-white">{t("Ürün")}</p>
            <ul className="mt-3 space-y-2">
              {nav.map((n) => (
                <li key={n.href}>
                  <a href={n.href} className="hover:text-white">
                    {n.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="font-semibold text-white">BPM Türkiye</p>
            <ul className="mt-3 space-y-2">
              <li>
                <a href={BPM.site} className="hover:text-white">
                  bpmturkey.com
                </a>
              </li>
              <li>
                <a href={`${BPM.site}/#services`} className="hover:text-white">
                  {t("Hizmetler")}
                </a>
              </li>
              <li>
                <a href={BPM.platform} className="inline-flex items-center gap-1 hover:text-white">
                  {t("Sürdürülebilirlik Platformu")} <ArrowUpRight className="size-3.5" aria-hidden />
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="font-semibold text-white">{t("İletişim")}</p>
            <ul className="mt-3 space-y-2">
              <li>
                <a href={meetingHref} className="hover:text-white">
                  {t("Görüşme talep edin")}
                </a>
              </li>
              <li>
                <a href={`mailto:${BPM.support}`} className="hover:text-white">
                  {BPM.support}
                </a>
              </li>
              <li>
                <a href="/aydinlatma" className="hover:text-white">
                  {t("KVKK Aydınlatma Metni")}
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className={`${wrap} flex flex-wrap items-center justify-between gap-3 py-5 text-[12px] text-white/50`}>
            <span className="flex items-center gap-5">
              © 2026 BPM Türkiye
              <span className="sm:hidden">
                <LangSwitch />
              </span>
            </span>
            <span>
              {hasDemo || presenting ? t("Demo ortamındaki tüm firma, kişi ve rakamlar kurgusaldır.") : null}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
