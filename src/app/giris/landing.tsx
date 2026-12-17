import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Bot,
  Braces,
  CalendarCheck,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CreditCard,
  Database,
  FileSpreadsheet,
  FileText,
  Landmark,
  ListChecks,
  Lock,
  Mail,
  ReceiptText,
  RotateCw,
  ShieldCheck,
  Tag,
  TrendingUp,
  User,
  Users,
  X,
} from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { monthName } from "@/lib/format";
import { BPM } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { LangSwitch } from "./lang-switch";
import { LoginDialog } from "./login-dialog";
import { FaqAnchors } from "./faq-anchors";
import { DemoStart } from "./demo-start";

/**
 * Açılış sayfası (demo ortamı): tanıtım e-postalarındaki bağlantıyla gelen AVM yönetimleri için ürün sayfası.
 * Düzen, Emre'nin seçtiği örnek sayfanın düzenidir (17.12.2026): koyu zemin, ortada başlık, demo rolü + düğme,
 * geniş ürün ekranı, kaynak şeridi, ortalanmış bölüm başlıkları ve iki sütunlu kartlar, veri aktarımı bulutu,
 * kiracı portalı, "dağınık dosyalar yerine tek platform", güvenlik kartları, son çağrı ve alt bilgi.
 * Örneğin markası, metni, logoları ve yorumları kullanılmaz; logo şeridi yerine doğrulama kaynakları, fiyat
 * karşılaştırması yerine tek platform, yorum duvarı yerine güvenlik kartları gelir.
 *
 * Giriş kartı sayfada değil, pencerede (LoginDialog) durur: "#giris" ve "#demo" bağlantıları açar.
 * Metin dili: "şeffaf ciro beyanı ve otomatik doğrulama". Fiyat yok. Rakamlar üründen; örnek kartlar kurgusal.
 * Ekran görüntüleri demo verisinden, koyu temayla alınır (public/giris/acilis, tasarım değişince yeniden çekilir).
 */

type DemoAccount = { email: string; label: string; role: string };

const wide = "mx-auto w-full max-w-[1110px] px-5";
const narrow = "mx-auto w-full max-w-[980px] px-5";
const heading = "font-display font-semibold tracking-[-0.04em] text-[#f2f5f9]";
/** Başlığın ikinci satırı: beyazdan griye hafif geçiş (örnek sayfanın yazı stili). */
const fade = "bg-[linear-gradient(180deg,#ffffff_10%,#a9b3c4_100%)] bg-clip-text text-transparent";
const fadeX = "bg-[linear-gradient(90deg,#f2f5f9_0%,#8e99ad_100%)] bg-clip-text text-transparent";
const card = "rounded-[12px] border border-white/[0.07] bg-[linear-gradient(180deg,rgba(255,255,255,0.022),rgba(255,255,255,0.008))]";
const cardTitle = "mt-5 text-[16px] font-medium tracking-[-0.01em] text-[#e6ebf2]";
const cardText = "mt-2.5 text-[15px] leading-relaxed text-[#9aa4b5]";
const bigTitle = "mt-10 font-display text-[24px] font-semibold tracking-[-0.03em] text-[#f2f5f9] sm:text-[28px] lg:pl-6";
const bigText = "mt-3 max-w-[360px] text-[16px] leading-relaxed text-[#9aa4b5] lg:pl-6";
const note = "mt-2.5 pl-1 text-[11.5px] text-[#4b5468]";
const primaryBtn =
  "inline-flex items-center justify-center rounded-[8px] bg-[#0e7c73] font-semibold whitespace-nowrap text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_0_0_1px_rgba(60,198,179,0.55),0_6px_24px_-6px_rgba(18,150,138,0.55)] transition-colors hover:bg-[#10897f]";

/** Bölüm başı: ortalanmış iki satırlık başlık, kısa açıklama ve ince çerçeveli hap düğme. */
function SectionHead({ id, first, second, lead, cta }: { id: string; first: string; second?: string; lead: string; cta: { href: string; label: string } }) {
  return (
    <div id={id} className="scroll-mt-20 text-center">
      <h2 className={cn(heading, "text-[32px] leading-[1.12] sm:text-[46px]")}>
        {second ? (
          <>
            <span className="block">{first}</span>
            <span className={cn("block", fade)}>{second}</span>
          </>
        ) : (
          <span className={fadeX}>{first}</span>
        )}
      </h2>
      <p className="mx-auto mt-5 max-w-[540px] text-[16px] leading-relaxed text-[#9aa4b5] sm:text-[17px]">{lead}</p>
      <a href={cta.href} className="mt-6 inline-flex h-[38px] items-center gap-2 rounded-full border border-white/[0.13] bg-white/[0.035] pr-4 pl-[18px] text-[14px] text-[#d4dae4] transition-colors hover:border-white/25 hover:text-white">
        {cta.label} <ChevronRight className="size-3.5" aria-hidden />
      </a>
    </div>
  );
}

function Divider() {
  return <div aria-hidden className="mx-auto mt-24 h-px w-full max-w-[860px] bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.09),transparent)] sm:mt-32" />;
}

/** Sol sütunda örnek kartın (kesilerek biten) sağ kenarı. */
const fadeRight = { maskImage: "linear-gradient(90deg,#000 72%,transparent 100%)", WebkitMaskImage: "linear-gradient(90deg,#000 72%,transparent 100%)" };

export async function Landing({
  loginPanel,
  hasDemo,
  presenting,
  demoAccounts,
  demoPassword,
  donus,
  kaynak,
}: {
  loginPanel: ReactNode;
  hasDemo: boolean;
  presenting: boolean;
  demoAccounts: DemoAccount[];
  demoPassword?: string;
  donus?: string;
  /** E-postadaki bağlantının kaynak kodu (?k=); demo girişi sayımına eklenir. */
  kaynak?: string;
}) {
  const t = await getT();
  const meetingHref = `mailto:${BPM.contact}?subject=${encodeURIComponent(t("AVM Ciro Denetimi görüşme talebi"))}&body=${encodeURIComponent(
    t("Merhaba,\n\nAVM Ciro Denetimi için 30 dakikalık bir görüşme talep ediyorum.\n\nFirma:\nAVM sayısı:\nUygun gün ve saat:\n"),
  )}`;
  const canDemo = hasDemo && Boolean(demoPassword);
  // Kiracı portalı örneği güncel kalsın: süresi gelmekte olan aylık beyan (ayın 10'una kadar önceki ay, sonra bu ay).
  const today = todayIstanbul();
  const declMonth = Number(today.slice(8, 10)) <= 10 ? addMonths(today, -1) : today;
  const dueMonth = addMonths(declMonth, 1);
  const declLabel = `${t(monthName(Number(declMonth.slice(5, 7))))} ${declMonth.slice(0, 4)}`;
  const dueLabel = t(monthName(Number(dueMonth.slice(5, 7))));
  const nav = [
    { href: "#dogrulama", label: t("Doğrulama") },
    { href: "#ai", label: t("AI ile denetim") },
    { href: "#portal", label: t("Kiracı portalı") },
    { href: "#pilot", label: t("Pilot") },
    { href: "#guvenlik", label: t("Güvenlik ve KVKK") },
    { href: "#sss", label: t("Sık sorulanlar") },
  ];
  const sources = [
    { icon: ReceiptText, label: t("Z raporu (ÖKC)") },
    { icon: CreditCard, label: t("Banka POS gün sonu") },
    { icon: Landmark, label: t("Banka hesap hareketi") },
    { icon: Users, label: t("Ziyaretçi sayımı") },
    { icon: TrendingUp, label: t("AYD ciro endeksi") },
    { icon: Tag, label: t("Kategori TÜFE'si") },
  ];
  const ledger: { k: string; v: string; x: string; tone?: "bad" | "ok" }[] = [
    { k: t("Kiracı beyanı"), v: "8.940.000 ₺", x: t("portal") },
    { k: t("Z raporu toplamı"), v: "10.912.400 ₺", x: t("31 / 31 gün") },
    { k: t("Banka tahsilatı"), v: "10.874.150 ₺", x: t("POS + yatırılan nakit") },
    { k: t("Beklenen aralık"), v: t("10,1–11,3 mn ₺"), x: t("regresyon"), tone: "ok" },
    { k: t("Fark (belgeli)"), v: "−1.972.400 ₺", x: t("kesin bulgu"), tone: "bad" },
    { k: t("Ciro kirası oranı"), v: "%8", x: t("sözleşme") },
    { k: t("Kira etkisi"), v: "157.792 ₺", x: "872.992 − 715.200", tone: "bad" },
    { k: t("Durum"), v: t("Vaka açıldı"), x: t("belge talebi") },
  ];
  const small = [
    { icon: Camera, title: t("Z raporu fotoğraftan okunur"), body: t("Kiracı Z raporunun fotoğrafını yükler; tutar okunur, kiracı onaylayınca kaydedilir.") },
    { icon: ListChecks, title: t("22 kural, 8 test"), body: t("Beyan, belge ve sözleşme kontrolü. Kural ve model ayarları analist rolündedir.") },
    { icon: CalendarCheck, title: t("Yıl sonu mutabakatı"), body: t("Kademeli oran, asgari kira ve geç beyan cezası sözleşmeye göre hesaplanır.") },
  ];
  // Veri aktarımı bulutu: yalnız genel dosya ve veri türü simgeleri (üçüncü taraf logosu yok).
  const tiles: { icon: typeof ReceiptText; label?: string; x: number; y: number; s: number; dim?: 1 | 2 }[] = [
    { icon: FileSpreadsheet, label: "XLSX", x: 40, y: 20, s: 84 },
    { icon: Camera, x: 200, y: 120, s: 54, dim: 1 },
    { icon: ReceiptText, label: "Z", x: 340, y: 30, s: 70 },
    { icon: Landmark, label: t("EKSTRE"), x: 560, y: 20, s: 92 },
    { icon: Mail, x: 780, y: 120, s: 58, dim: 2 },
    { icon: Braces, label: "API", x: 820, y: 270, s: 64, dim: 1 },
    { icon: CreditCard, label: "POS", x: 0, y: 250, s: 80 },
    { icon: FileText, label: "CSV", x: 110, y: 400, s: 60, dim: 2 },
    { icon: FileText, label: "PDF", x: 250, y: 500, s: 78 },
    { icon: TrendingUp, x: 560, y: 520, s: 58, dim: 1 },
    { icon: Database, label: "ERP", x: 740, y: 420, s: 86 },
  ];
  const wall: { icon: typeof ReceiptText; title: string; tag: string; body: ReactNode; link?: boolean }[] = [
    { icon: Database, title: t("Veritabanı düzeyinde yalıtım"), tag: t("güvenlik"), body: t("Her AVM'nin ve kiracının verisi satır düzeyi güvenlikle ayrılır; kiracı yalnız kendi mağazalarını görür.") },
    { icon: ListChecks, title: t("Denetim izi"), tag: t("güvenlik"), body: t("Beyan, düzeltme, onay ve dışa aktarma: kimin, ne zaman, neyi değiştirdiği kayıt altındadır.") },
    { icon: FileText, title: t("Belge mührü"), tag: t("güvenlik"), body: t("Yüklenen her belge SHA-256 özetiyle saklanır; uygulama kaydı sonradan değiştiremez.") },
    { icon: ShieldCheck, title: t("KVKK ve yapay zekâ"), tag: t("gizlilik"), body: t("Rakamlar platformda hesaplanır; yapay zekâya kiracı adı yerine takma ad gider."), link: true },
    { icon: User, title: t("Rol bazlı yetki"), tag: t("işleyiş"), body: t("Analist bulguyu onaya sunar, onaylayamaz. Kiracıya giden her e-posta yetkili onayından geçer.") },
    { icon: Bot, title: t("Yapay zekâ isteğe bağlı"), tag: t("gizlilik"), body: t("İsterseniz yapay zekâ kapatılır; rapor ve özet metinleri kural tabanlı hazırlanır.") },
    { icon: Lock, title: t("Kilitli beyan"), tag: t("işleyiş"), body: t("Gönderilen beyan kilitlenir; değişiklik düzeltme talebiyle yapılır.") },
    { icon: Database, title: t("Ayrı pilot ortamı"), tag: t("kurulum"), body: t("Pilot, kendi verinizle açılan ayrı bir ortamdır; veritabanı demodan tamamen ayrıdır. Demo her gece sıfırlanır.") },
  ];
  // Pilot dört adımda: iki dosya → 48 saatte ön tarama raporu → kiracı daveti → doğrulanan farkın faturası.
  const pilotSteps = [
    { icon: FileSpreadsheet, tag: t("1. gün"), title: t("İki dosya gönderirsiniz"), body: t("Kira sözleşmeleri ve son 24 ayın aylık ciro beyanları, Excel şablonumuzla. Sunucu ya da program kurulmaz.") },
    { icon: FileText, tag: t("48 saat içinde"), title: t("Ön tarama raporu"), body: t("Hangi mağazalarda beyan emsalden ve sözleşmeden sapıyor, düzeyi ne, tahmini kira etkisi ne kadar. Yalnız bu iki dosyayla.") },
    { icon: Mail, tag: t("1. hafta"), title: t("Kiracılar davet edilir"), body: t("Dosyadaki e-postalara tek tıkla davet bağlantısı gider; kiracı kendi şifresini belirler, beyanını ve Z raporunu portaldan gönderir.") },
    { icon: ReceiptText, tag: t("pilot sonunda"), title: t("Doğrulanan fark faturalanır"), body: t("Belgeyle doğrulanan fark vaka olur, sözleşmeye göre kiraya çevrilir ve ERP'ye aktarılır. Sonuç ön tarama raporuyla karşılaştırılır.") },
  ];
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
        "AVM yönetimi, Excel'deki kiracı e-postalarına tek tıkla davet bağlantısı gönderir; kiracı kendi şifresini belirleyip girer. Beyanını web portalından ya da telefondan girer, Z raporunu fotoğrafla yükleyebilir; zincir mağazalar Excel ya da API ile toplu gönderir.",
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

  const cta = (id: string) =>
    canDemo ? (
      <DemoStart id={id} accounts={demoAccounts} password={demoPassword ?? ""} donus={donus} kaynak={kaynak} />
    ) : (
      <div className="flex flex-col justify-center gap-3 sm:flex-row">
        <a href="#giris" className={cn(primaryBtn, "h-12 px-6 text-[16px]")}>
          {t("Giriş yap")}
        </a>
        <a href={meetingHref} className="inline-flex h-12 items-center justify-center rounded-[8px] border border-white/15 px-6 text-[15px] font-semibold text-white hover:bg-white/[0.06]">
          {t("Görüşme talep edin")}
        </a>
      </div>
    );

  return (
    <div className="min-h-screen overflow-x-clip bg-[#070b15] text-[#9aa4b5] [color-scheme:dark]">
      <a href="#giris" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-[6px] focus:bg-[#fff] focus:px-3 focus:py-2 focus:text-[#0f1b33]">
        {t("Girişe geç")}
      </a>
      <LoginDialog closeLabel={t("Giriş penceresini kapat")}>{loginPanel}</LoginDialog>

      {/* Üst çubuk: sayfa kayarken üstte kalır. */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#070b15]/85 backdrop-blur-md">
        <div className={`${wide} flex h-[58px] items-center gap-8`}>
          <a href={BPM.site} className="flex min-w-0 shrink-0 items-center gap-3.5 text-white" aria-label={t("BPM Türkiye ana sayfası")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bpm-logo-white.png" alt="BPM" width={57} height={24} className="h-6 w-auto" />
            <span aria-hidden className="hidden h-[18px] w-px bg-white/20 sm:block" />
            <span className="hidden font-display text-[15px] font-bold tracking-[-0.01em] sm:block">AVM Ciro Denetimi</span>
          </a>
          <nav aria-label={t("Sayfa bölümleri")} className="hidden items-center gap-6 text-[14px] text-[#c3cad6] xl:flex">
            {nav.map((n) => (
              <a key={n.href} href={n.href} className="whitespace-nowrap hover:text-white">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-5 text-[14px] text-[#c3cad6]">
            <div className="hidden sm:block">
              <LangSwitch />
            </div>
            <a href="#giris" className="whitespace-nowrap hover:text-white">
              {t("Giriş yap")}
            </a>
            {hasDemo ? (
              <a href="#demo" className={cn(primaryBtn, "h-[30px] rounded-[7px] px-3 text-[13.5px]")}>
                {t("Demoyu açın")}
              </a>
            ) : null}
          </div>
        </div>
      </header>

      <main>
        {/* 1. Kahraman bölümü: ortada başlık, açıklama, demo rolü + düğme, altında geniş ürün ekranı. */}
        <section className="relative isolate overflow-hidden px-5 pt-16 text-center sm:pt-[104px]">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 -top-[58px] -z-10 h-[760px]"
            style={{ background: "radial-gradient(42% 55% at 50% 12%, rgba(64,118,170,0.30), transparent 70%), radial-gradient(30% 30% at 50% 30%, rgba(60,198,179,0.08), transparent 70%)" }}
          />
          <h1 className={cn(heading, "text-[38px] leading-[1.05] tracking-[-0.045em] sm:text-[58px] lg:text-[74px] lg:leading-[1.04]")}>
            <span className="block">{t("Şeffaf ciro beyanı,")}</span>
            <span className={cn("block", fade)}>{t("otomatik doğrulama")}</span>
          </h1>
          <p className="mx-auto mt-5 max-w-[560px] text-[17px] leading-normal text-[#a3adbe] sm:mt-6 sm:text-[20px]">
            {t("Kiracı beyanı Z raporu, banka POS kaydı ve hesap hareketiyle karşılaştırılır; fark ve kira etkisi kanıtıyla gelir.")}
          </p>
          <div className="mt-8 sm:mt-10">{cta("demo-rolu-ust")}</div>
          <p className="mt-6 text-[14px] text-[#6c7689] sm:text-[15px]">
            {t("Kendi AVM'nizin verisiyle görmek ister misiniz?")}{" "}
            <a href={meetingHref} className="text-[#c9d0dc] underline decoration-white/30 underline-offset-4 hover:text-white hover:decoration-white">
              {t("Görüşme talep edin")}
            </a>
          </p>

          <div className="relative mt-10 sm:mt-14">
            {/* Ürün ekranının iki yanındaki noktalı yüzeyler ve ışık çizgileri (yalnız geniş ekranda). */}
            <div aria-hidden className="pointer-events-none absolute inset-0 hidden xl:block">
              {(["left", "right"] as const).map((side) => (
                <div
                  key={side}
                  className="absolute top-[60px] h-[420px] w-[300px]"
                  style={{
                    [side]: -40,
                    transform: `skewY(${side === "left" ? 28 : -28}deg)`,
                    backgroundImage: "radial-gradient(rgba(150,190,230,0.55) 1px, transparent 1.4px)",
                    backgroundSize: "5px 5px",
                    maskImage: `linear-gradient(${side === "left" ? 90 : 270}deg, transparent, #000 60%, transparent 100%), linear-gradient(180deg, transparent, #000 40%, transparent)`,
                    maskComposite: "intersect",
                    WebkitMaskImage: `linear-gradient(${side === "left" ? 90 : 270}deg, transparent, #000 60%, transparent 100%), linear-gradient(180deg, transparent, #000 40%, transparent)`,
                    WebkitMaskComposite: "source-in",
                  }}
                />
              ))}
              <div className="absolute top-[330px] left-[140px] h-[300px] w-0.5 rotate-[32deg] bg-[linear-gradient(180deg,transparent,rgba(60,198,179,0.9),transparent)] opacity-50" />
              <div className="absolute top-10 right-[150px] h-[300px] w-0.5 rotate-[38deg] bg-[linear-gradient(180deg,transparent,rgba(60,198,179,0.9),transparent)]" />
            </div>
            <figure className="relative mx-auto max-w-[1080px]">
              <div
                className="rounded-[10px] border border-white/[0.11] bg-white/[0.03] p-1 shadow-[0_-30px_80px_-40px_rgba(80,140,200,0.35)] sm:rounded-[16px] sm:p-[7px]"
                style={{ maskImage: "linear-gradient(180deg,#000 62%,transparent 100%)", WebkitMaskImage: "linear-gradient(180deg,#000 62%,transparent 100%)" }}
              >
                {/* Telefonda masaüstü ekranının küçültülmüşü okunmaz: aynı ekranın telefon görünümü gösterilir (GPT incelemesi). */}
                <picture>
                  <source media="(max-width: 639px)" srcSet="/giris/acilis/genel-bakis-telefon-koyu.webp" width={780} height={1300} />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/giris/acilis/genel-bakis-koyu.webp"
                    alt={t("Genel bakış ekranı: AI ile ciro denetimi kartı, şüpheden faturaya kira farkı, beyan göstergeleri ve öncelikli işler")}
                    width={2160}
                    height={1410}
                    fetchPriority="high"
                    decoding="async"
                    className="block h-auto w-full rounded-[7px] sm:rounded-[10px]"
                  />
                </picture>
              </div>
              <figcaption className="mt-1.5 text-[12.5px] text-[#4b5468]">{t("Genel bakış ekranı, koyu tema · kurgusal demo verisi")}</figcaption>
            </figure>
          </div>
        </section>

        {/* 2. Kaynak şeridi: müşteri logoları yerine beyanın karşılaştırıldığı veriler. */}
        <section aria-label={t("Doğrulama kaynakları")} className="mt-14 px-5 text-center sm:mt-16">
          <p className="text-[15px] text-[#6c7689]">{t("Beyan şu kaynaklarla karşılaştırılır")}</p>
          <div
            className="mx-auto mt-8 max-w-[1110px] rounded-t-[18px] border border-b-0 border-white/[0.07] bg-[linear-gradient(180deg,rgba(255,255,255,0.015),transparent_80%)] pb-10 xl:h-[150px] xl:pb-0 xl:[mask-image:linear-gradient(180deg,#000_40%,transparent)]"
          >
            <ul className="flex flex-wrap justify-center gap-x-[30px] gap-y-4 px-4 pt-8 sm:pt-[38px] xl:flex-nowrap">
              {sources.map((s) => (
                <li key={s.label} className="flex items-center gap-2 font-display text-[15px] font-semibold tracking-[-0.01em] whitespace-nowrap text-[#7f8899] sm:text-[16px]">
                  <s.icon className="size-5" strokeWidth={1.7} aria-hidden />
                  {s.label}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 3. Doğrulama: beyan ve belgeler yan yana, kesin bulgu, istatistik testleri. */}
        <section className="pt-20 sm:pt-[120px]">
          <div className={narrow}>
            <SectionHead
              id="dogrulama"
              first={t("Her beyan belgesiyle doğrulanır.")}
              second={t("Tahmin değil, kanıt.")}
              lead={t("Belgeye dayanan fark kesin bulgu olur, tahmine dayanan fark sinyal olarak ayrılır. Her rakamın nasıl hesaplandığı ekranda açıklanır.")}
              cta={{ href: hasDemo ? "#demo" : "#giris", label: t("Doğrulamayı demoda görün") }}
            />
            <div className="mt-12 grid gap-7 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_450px] lg:gap-16">
              <div className="min-w-0 lg:pt-[120px]">
                <div className="overflow-hidden rounded-[10px] border border-white/[0.07] bg-[#0c1323]" style={fadeRight}>
                  <div className="flex gap-6 border-b border-white/[0.07] px-4 text-[13.5px] text-[#6c7689]">
                    <span className="py-3">{t("Beyan")}</span>
                    <span className="py-3 text-[#f2f5f9] shadow-[inset_0_-2px_0_#3cc6b3]">{t("Karşılaştırma")}</span>
                    <span className="py-3">{t("Z raporu")}</span>
                    <span className="py-3">POS</span>
                  </div>
                  <p className="flex items-center gap-2 px-4 pt-3.5 pb-1.5 text-[13px] text-[#c7ced9]">
                    {t("Örnek mağaza · Ekim 2026")} <ChevronDown className="size-3 opacity-60" aria-hidden />
                  </p>
                  <table className="mt-1.5 mb-3.5 w-[560px] text-[13.5px] tabular-nums">
                    <tbody>
                      {ledger.map((r, i) => (
                        <tr key={r.k}>
                          <td className="w-11 py-1 pr-[18px] text-right text-[#4b5468]">{i + 1}</td>
                          <td className={cn("w-[150px] py-1 whitespace-nowrap", r.tone === "bad" ? "text-[#d9a19b]" : "text-[#6c7689]")}>{r.k}</td>
                          <td className={cn("py-1 whitespace-nowrap", r.tone === "bad" ? "text-[#ef6b5f]" : r.tone === "ok" ? "text-[#3cc6b3]" : "text-[#aab3c2]")}>{r.v}</td>
                          <td className="py-1 pl-4 whitespace-nowrap text-[#4b5468]">{r.x}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className={note}>{t("kurgusal örnek")}</p>
                <h3 className={bigTitle}>{t("Beyan ve belge yan yana")}</h3>
                <p className={bigText}>{t("Beyan, Z raporu ve banka POS kaydı aynı satırda; farkın kaynağı ve kiraya etkisi tek bakışta.")}</p>
              </div>
              <div className="min-w-0 space-y-[22px]">
                <div className={cn(card, "p-6 sm:px-[30px] sm:pt-[26px] sm:pb-[30px]")}>
                  <div className="mx-auto mt-4 w-full max-w-[290px] rounded-[10px] border border-white/[0.11] bg-[#0e1526] px-5 pt-[18px] pb-5 shadow-[0_20px_40px_-20px_#000] sm:mt-10">
                    <p className="font-display text-[16px] font-bold tracking-[-0.02em] text-[#f2f5f9]">
                      {t("Kesin bulgu")} <span className="ml-1.5 font-sans text-[10.5px] font-normal tracking-normal text-[#4b5468]">{t("Ekim 2026 · örnek mağaza")}</span>
                    </p>
                    <p className="text-[11px] text-[#4b5468]">{t("Beyan belgelerin %18 altında")}</p>
                    <div className="relative mt-5 flex justify-between">
                      <span aria-hidden className="absolute top-[15px] right-[30px] left-[30px] border-t border-dashed border-white/15" />
                      {[
                        { l: t("Z raporu"), s: t("uyumlu"), ok: true },
                        { l: "POS", s: t("uyumlu"), ok: true },
                        { l: t("Beyan"), s: t("1,97 mn ₺ düşük"), ok: false },
                      ].map((n) => (
                        <div key={n.l} className="relative w-[72px] text-center text-[10px] leading-snug text-[#6c7689]">
                          <span className="mx-auto mb-2 grid size-[30px] place-items-center rounded-[8px] border border-white/[0.11] bg-[#141d31]">
                            <span className={cn("grid size-4 place-items-center rounded-full text-white", n.ok ? "bg-[#12968a]" : "bg-[#ef6b5f]")}>
                              {n.ok ? <Check className="size-2.5" strokeWidth={3} aria-hidden /> : <X className="size-2.5" strokeWidth={3} aria-hidden />}
                            </span>
                          </span>
                          {n.l}
                          <br />
                          <span className={n.ok ? "text-[#3cc6b3]" : "text-[#ef6b5f]"}>{n.s}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <h3 className={cardTitle}>{t("Kesin bulgu ve kira etkisi")}</h3>
                  <p className={cardText}>{t("Z raporu ile banka tahsilatı birbirini destekler: aradaki 38.250 ₺ (%0,4) %1 toleransın içindedir. Fark Z toplamından hesaplanır (10.912.400 − 8.940.000 = 1.972.400 ₺) ve kesin bulgudur; %8 ciro kirasıyla kira etkisi 157.792 ₺.")}</p>
                </div>
                <div className={cn(card, "p-6 sm:px-[30px] sm:pt-[26px] sm:pb-[30px]")}>
                  <svg viewBox="0 0 390 168" className="-mx-1.5 -mt-1 block h-[168px] w-[calc(100%+12px)]" role="img" aria-label={t("Örnek grafik: beyan, beklenen aralığın altında")}>
                    <defs>
                      <linearGradient id="acilis-bant" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0" stopColor="#3cc6b3" stopOpacity=".22" />
                        <stop offset="1" stopColor="#3cc6b3" stopOpacity=".06" />
                      </linearGradient>
                    </defs>
                    <g stroke="rgba(255,255,255,.05)">
                      <line x1="0" x2="390" y1="30" y2="30" />
                      <line x1="0" x2="390" y1="80" y2="80" />
                      <line x1="0" x2="390" y1="130" y2="130" />
                    </g>
                    <path d="M10 70 L70 64 L130 72 L190 58 L250 62 L310 54 L370 50 L370 92 L310 96 L250 104 L190 100 L130 112 L70 104 L10 110 Z" fill="url(#acilis-bant)" />
                    <path d="M10 90 L70 84 L130 92 L190 79 L250 83 L310 75" fill="none" stroke="#98a2b3" strokeWidth="1.6" />
                    <path d="M310 75 L370 128" fill="none" stroke="#ef6b5f" strokeWidth="1.6" strokeDasharray="4 4" />
                    <circle cx="370" cy="128" r="5" fill="#ef6b5f" />
                    <text x="12" y="22" fill="#6c7689" fontSize="10">
                      {t("beklenen aralık · son 7 ay")}
                    </text>
                    <text x="378" y="152" fill="#6c7689" fontSize="10" textAnchor="end">
                      {t("beyan, beklenen bandın altında")}
                    </text>
                  </svg>
                  <h3 className={cardTitle}>{t("8 istatistik testi")}</h3>
                  <p className={cardText}>{t("Belgesi olmayan mağazanın beyanı regresyon, Benford, iade ve iptal testleriyle beklenen aralığa göre değerlendirilir.")}</p>
                </div>
              </div>
            </div>

            <div className="mt-16 grid gap-9 sm:mt-24 sm:grid-cols-3 sm:gap-14">
              {small.map((f) => (
                <div key={f.title}>
                  <span className="grid size-[34px] place-items-center rounded-[8px] border border-white/[0.11] bg-[#111a2c]">
                    <f.icon className="size-4 text-[#dfe5ee]" strokeWidth={1.8} aria-hidden />
                  </span>
                  <h3 className="mt-[18px] text-[15.5px] font-semibold text-[#e6ebf2]">{f.title}</h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-[#6c7689]">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
          <Divider />
        </section>

        {/* 4. AI ile denetim: vaka listesi, onay zinciri, hatırlatmalar ve veri aktarımı bulutu. */}
        <section className="pt-20 sm:pt-[120px]">
          <div className={narrow}>
            <SectionHead
              id="ai"
              first={t("Doğrulamadan fazlası.")}
              second={t("Denetim baştan sona hazır.")}
              lead={t("Verileri yükleyin; AI 10 adımda testleri çalıştırır, vakaları açar ve yönetici özetini yazar. Onayınız olmadan dışarıya bir şey gitmez.")}
              cta={{ href: hasDemo ? "#demo" : "#giris", label: t("AI koşusunu demoda çalıştırın") }}
            />
            <div className="mt-12 grid gap-7 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_450px] lg:gap-16">
              <div className="min-w-0 lg:pt-[70px]">
                <h3 className="pl-1 font-display text-[24px] font-semibold tracking-[-0.03em] text-[#f2f5f9] sm:text-[26px]">{t("Vakalar")}</h3>
                <div className="mt-5 overflow-hidden rounded-[10px] border border-white/[0.07] bg-[#0c1323]" style={fadeRight}>
                  <p className="border-b border-white/[0.07] px-3.5 py-2.5 text-[12px] text-[#6c7689]">{t("Mağaza")}</p>
                  {[
                    { b: t("Örnek mağaza · Kesin bulgu · Ekim 2026"), s: t("Beyan Z raporu toplamından 1.972.400 ₺ düşük"), m: t("16 Ara 09:50 · denetçi atandı · belge talebi hazır") },
                    { b: t("3 aylık fark tek vakada"), s: t("Ağustos–Ekim beyanları beklenen aralığın altında"), m: t("16 Ara 09:51 · yerinde denetim önerildi"), on: true },
                  ].map((r) => (
                    <div key={r.b} className={cn("flex gap-3.5 p-3.5", r.on && "bg-white/[0.03]")}>
                      <span className="grid size-7 shrink-0 place-items-center rounded-[7px] border border-[#3cc6b3]/35 bg-[#0e7c73]/25">
                        <ShieldCheck className="size-3.5 text-[#3cc6b3]" strokeWidth={1.8} aria-hidden />
                      </span>
                      <div className="min-w-0 whitespace-nowrap">
                        <p className="text-[13px] font-medium text-[#e6ebf2]">{r.b}</p>
                        <p className="text-[12.5px] text-[#9aa4b5]">{r.s}</p>
                        <p className="mt-1.5 text-[11.5px] text-[#4b5468]">{r.m}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <p className={note}>{t("kurgusal örnek")}</p>
                <h3 className={bigTitle}>{t("Mağaza başına tek vaka")}</h3>
                <p className={bigText}>{t("Aynı mağazanın farklı aylardaki bulguları tek vakada birleşir; belge talebi, yerinde denetim ve karar aynı kayıtta ilerler.")}</p>
              </div>
              <div className="min-w-0 space-y-[22px]">
                <div className={cn(card, "p-6 sm:px-[30px] sm:pt-[26px] sm:pb-[30px]")}>
                  <ol className="relative h-[150px] text-[14px] text-[#e6ebf2]">
                    {[
                      { icon: User, l: t("Analist taslağı hazırlar"), cls: "left-0 right-10 top-0" },
                      { icon: CircleCheck, l: t("Yetkili gözden geçirir ve onaylar"), cls: "left-[26px] right-3.5 top-[50px]" },
                      { icon: Mail, l: t("E-posta kiracıya gider"), cls: "left-[54px] right-0 top-[100px] border-[#3cc6b3]/35", after: t("onaydan sonra") },
                    ].map((s) => (
                      <li key={s.l} className={cn("absolute flex h-10 items-center gap-3 rounded-[9px] border border-white/[0.11] bg-[#0f1729] pr-4 pl-2.5 whitespace-nowrap", s.cls)}>
                        <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-[#18223a]">
                          <s.icon className="size-[13px] text-[#b9c3d2]" strokeWidth={1.8} aria-hidden />
                        </span>
                        <span className="truncate">{s.l}</span>
                        {s.after ? <span className="ml-auto hidden text-[11px] text-[#3cc6b3] sm:block">{s.after}</span> : null}
                      </li>
                    ))}
                  </ol>
                  <h3 className={cardTitle}>{t("Dört göz onayı")}</h3>
                  <p className={cardText}>{t("Bulgu e-postası taslak olarak onay kutusuna düşer. Analist onaya sunar, onaylayamaz; tahakkuk kendiliğinden onaylanmaz.")}</p>
                </div>
                <div className={cn(card, "p-6 sm:px-[30px] sm:pt-[26px] sm:pb-[30px]")}>
                  <div
                    aria-hidden
                    className="relative grid h-40 place-items-center overflow-hidden rounded-[10px]"
                    style={{ background: "radial-gradient(40% 55% at 50% 50%, rgba(60,198,179,0.45), transparent 70%), radial-gradient(70% 30% at 50% 60%, rgba(70,120,200,0.22), transparent 70%)" }}
                  >
                    <svg viewBox="0 0 390 160" preserveAspectRatio="none" className="absolute inset-0 size-full">
                      <path d="M0 95 C40 95 60 60 95 70 S150 120 190 80 S250 40 290 85 S350 110 390 90" fill="none" stroke="rgba(60,198,179,.5)" strokeWidth="1.2" />
                      <path d="M0 105 C50 100 70 80 110 88 S170 120 200 95 S260 60 300 98 S360 112 390 104" fill="none" stroke="rgba(120,160,230,.35)" />
                      <path d="M0 85 C30 90 70 50 120 66 S180 104 210 76 S270 50 310 74 S370 96 390 80" fill="none" stroke="rgba(255,255,255,.12)" />
                    </svg>
                    <span className="relative grid size-[62px] place-items-center rounded-full border border-white/[0.14] bg-[#101a2d] shadow-[0_0_40px_rgba(60,198,179,0.5)]">
                      <Bell className="size-[26px] text-white" strokeWidth={1.7} />
                    </span>
                  </div>
                  <h3 className={cardTitle}>{t("Son gün hatırlatmaları")}</h3>
                  <p className={cardText}>{t("Son gün yaklaşınca e-posta, WhatsApp ya da SMS hatırlatması; Z raporu gelmeyen mağazalar ayrıca listelenir.")}</p>
                </div>
              </div>
            </div>

            {/* Veri aktarımı: ortada başlık, çevresinde genel dosya türü simgeleri. */}
            <div className="relative mt-20 lg:mt-10 lg:h-[620px]">
              <div aria-hidden className="absolute inset-0 hidden lg:block">
                {tiles.map((k, i) => (
                  <span
                    key={i}
                    className={cn(
                      "absolute grid place-items-center rounded-[18px] border border-white/[0.07] bg-[linear-gradient(180deg,#111a2c,#0c1322)] shadow-[0_20px_40px_-24px_#000]",
                      k.dim === 1 && "opacity-45 blur-[0.6px]",
                      k.dim === 2 && "opacity-25 blur-[1.2px]",
                    )}
                    style={{ left: k.x + 20, top: k.y, width: k.s, height: k.s }}
                  >
                    <k.icon className="text-[#8f9aae]" style={{ width: k.s * 0.4, height: k.s * 0.4 }} strokeWidth={1.6} />
                    {k.label ? <span className="absolute bottom-2 text-[9.5px] font-bold tracking-[0.06em] text-[#6f7a8e]">{k.label}</span> : null}
                  </span>
                ))}
              </div>
              <div className="relative mx-auto max-w-[420px] text-center lg:absolute lg:top-1/2 lg:left-1/2 lg:w-[420px] lg:-translate-x-1/2 lg:-translate-y-1/2">
                <h3 className={cn(heading, "text-[24px] leading-tight tracking-[-0.03em] sm:text-[26px]")}>
                  {t("Mevcut verinizi")}
                  <br />
                  {t("tek şablonla aktarın")}
                </h3>
                <p className="mt-3.5 text-[15px] leading-relaxed text-[#9aa4b5]">
                  {t("Mağaza, kiracı, sözleşme ve geçmiş beyanlar Excel şablonuyla gelir; Z raporu, POS ve banka ekstresi dosyayla yüklenir. Onaylanan tahakkuk ERP'ye CSV partisiyle geçer.")}
                </p>
                <a href="#sss" className="mt-5 inline-flex h-[38px] items-center gap-2 rounded-full border border-white/[0.13] bg-white/[0.035] pr-4 pl-[18px] text-[14px] text-[#d4dae4] hover:border-white/25 hover:text-white">
                  {t("Kurulum sorularına bakın")} <ChevronRight className="size-3.5" aria-hidden />
                </a>
              </div>
            </div>
          </div>
          <Divider />
        </section>

        {/* 5. Kiracı portalı ve "dağınık dosyalar yerine tek platform". */}
        <section className="pt-20 sm:pt-[120px]">
          <div className={narrow}>
            <SectionHead
              id="portal"
              first={t("Kiracıya şeffaf portal")}
              lead={t("Kiracı beyanını web portalından ya da telefondan verir; gönderdiği beyanı, belgelerini ve cirosunu aynı ekranda görür.")}
              cta={{ href: hasDemo ? "#demo" : "#giris", label: t("Portalı demoda açın") }}
            />
            <div className="mt-12 grid gap-7 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_450px] lg:gap-16">
              <div className="min-w-0 lg:pt-[60px]">
                <div className="relative h-[480px] [perspective:1100px] sm:h-[470px]">
                  <div
                    className="absolute -top-2.5 left-10 w-[230px] rounded-[22px] border border-white/[0.11] bg-[#0d1424] p-1.5 shadow-[-30px_40px_60px_-30px_#000] sm:left-[70px]"
                    style={{
                      transform: "rotateY(24deg) rotateX(10deg) rotateZ(-4deg)",
                      maskImage: "linear-gradient(180deg,#000 55%,transparent 98%)",
                      WebkitMaskImage: "linear-gradient(180deg,#000 55%,transparent 98%)",
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/giris/acilis/portal-koyu.webp"
                      alt={t("Kiracı portalı özet ekranı, telefonda")}
                      width={780}
                      height={1688}
                      loading="lazy"
                      decoding="async"
                      className="block h-auto w-full rounded-[17px]"
                    />
                  </div>
                </div>
                <h3 className={cn(bigTitle, "mt-2")}>{t("Beyan telefondan bile")}</h3>
                <p className={bigText}>{t("Gönderilen beyan kilitlenir; değişiklik düzeltme talebiyle yapılır ve denetim izinde görünür.")}</p>
              </div>
              <div className="min-w-0 space-y-[22px]">
                <div className={cn(card, "p-6 pt-2 sm:px-[30px] sm:pb-[30px]")}>
                  <div aria-hidden className="px-1 pt-4 pb-2.5 sm:px-[22px]">
                    <div className="flex items-center gap-2 text-[#4d576b]">
                      <span className="size-[9px] rounded-full bg-[#222c40]" />
                      <span className="size-[9px] rounded-full bg-[#222c40]" />
                      <span className="size-[9px] rounded-full bg-[#222c40]" />
                      <span className="ml-auto flex gap-3">
                        <ArrowLeft className="size-[15px]" />
                        <ArrowRight className="size-[15px]" />
                        <RotateCw className="size-[15px]" />
                      </span>
                    </div>
                    <div className="mx-auto mt-5 flex h-10 w-full max-w-[250px] items-center gap-2 rounded-[9px] border border-white/[0.11] bg-[#121b2e] px-3.5 text-[13px] text-[#e6ebf2]">
                      <Lock className="size-3 text-[#6c7689]" /> avm.bpmturkey.com/portal
                    </div>
                    <div className="mt-[18px] flex justify-center gap-4">
                      {[ReceiptText, Camera, TrendingUp].map((I, i) => (
                        <span key={i} className="grid h-10 w-[52px] place-items-center rounded-[8px] border border-white/[0.07] bg-[#0f1626]">
                          <I className="size-4 text-[#586378]" strokeWidth={1.7} />
                        </span>
                      ))}
                    </div>
                  </div>
                  <h3 className={cardTitle}>{t("Kiracıya özel giriş")}</h3>
                  <p className={cardText}>{t("Her kiracı yalnız kendi mağazalarını görür; veri satır düzeyi güvenlikle ayrılır.")}</p>
                </div>
                <div className={cn(card, "p-6 sm:px-[30px] sm:pt-[26px] sm:pb-[30px]")}>
                  <div aria-hidden className="mx-auto mt-1.5 w-full max-w-[270px] rounded-[10px] border border-white/[0.11] bg-[#0f1729] px-4 pt-4 pb-3.5">
                    <p className="text-[12.5px] font-medium text-[#dfe5ee]">{t("{ay} beyanı", { ay: declLabel })}</p>
                    <p className="mt-1 text-[10.5px] leading-snug text-[#4b5468]">{t("Son gün 10 {ay}. Z raporu fotoğrafı ekleyin, tutar okunur.", { ay: dueLabel })}</p>
                    <p className="mt-3 flex h-8 items-center rounded-[7px] border border-white/[0.11] bg-[#0b1222] px-2.5 text-[12px] text-[#e6ebf2] tabular-nums">
                      18.812.400 ₺ <span className="ml-auto text-[10.5px] text-[#4b5468]">{t("KDV hariç")}</span>
                    </p>
                    <p className="mt-2.5 flex items-center gap-1.5 text-[10.5px] text-[#6c7689]">
                      <span className="grid size-3 place-items-center rounded-[3px] bg-[#12968a]">
                        <Check className="size-2 text-white" strokeWidth={3} />
                      </span>
                      {t("Z raporu fotoğrafı eklendi")}
                    </p>
                  </div>
                  <h3 className={cardTitle}>{t("Beyan asistanı")}</h3>
                  <p className={cardText}>{t("Asistan kiracıyı adım adım yönlendirir. Kural tabanlıdır; rakamlar yapay zekâya gitmez.")}</p>
                </div>
              </div>
            </div>

            {/* Dağınık dosyalar yerine tek platform (örnek sayfadaki fiyat karşılaştırmasının yeri; fiyat yok). */}
            <div className="mt-24 grid items-center gap-6 sm:mt-[140px] lg:grid-cols-[330px_290px_320px] lg:gap-0">
              <div className="lg:pr-[30px]">
                <h2 className={cn(heading, "text-[32px] leading-[1.12] sm:text-[38px]")}>
                  {t("Dağınık dosyalar yerine")} <span className={fadeX}>{t("tek platform")}</span>
                </h2>
                <p className="mt-6 max-w-[270px] text-[16px] leading-relaxed text-[#9aa4b5]">
                  {t("Beyan takibi Excel'de, Z raporları e-postada, banka ekstreleri klasörde. Platform hepsini aynı kayıtta birleştirir.")}
                </p>
              </div>
              <div className="relative z-[1] rounded-[12px] border border-white/[0.07] bg-[#0b1221] p-2.5 lg:-mr-1.5">
                {[
                  { icon: FileSpreadsheet, b: t("Excel tabloları"), s: t("Beyan takibi ve kira hesabı") },
                  { icon: Mail, b: t("E-posta kutusu"), s: t("Z raporu ve belge toplama") },
                  { icon: Landmark, b: t("Banka ekstreleri"), s: t("Elle eşleştirme") },
                ].map((r, i) => (
                  <div key={r.b}>
                    {i ? (
                      <p aria-hidden className="text-center text-[14px] leading-[22px] text-[#4b5468]">
                        +
                      </p>
                    ) : null}
                    <div className="flex items-center gap-3.5 rounded-[9px] border border-white/[0.07] bg-[#0f1729] p-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#18223a]">
                        <r.icon className="size-[15px] text-[#aeb8c8]" strokeWidth={1.7} aria-hidden />
                      </span>
                      <div>
                        <p className="text-[14.5px] font-semibold text-[#e6ebf2]">{r.b}</p>
                        <p className="text-[12.5px] text-[#6c7689]">{r.s}</p>
                      </div>
                    </div>
                  </div>
                ))}
                <div className="pt-6 pb-4 text-center">
                  <p className="font-display text-[28px] font-semibold tracking-[-0.03em] text-[#c9d0db]">{t("Elle taşıma")}</p>
                  <p className="mx-auto mt-1.5 max-w-[230px] text-[12.5px] leading-normal text-[#6c7689]">{t("Rakamlar dosyadan dosyaya kopyalanır, izi kalmaz.")}</p>
                </div>
              </div>
              <div className="relative z-[2] rounded-[14px] bg-[#fff] px-7 py-[30px] text-[#172033] shadow-[0_30px_60px_-20px_rgba(0,0,0,0.7)]">
                {/* Logo beyaz kartta her temada lacivert kalır. */}
                <div className="flex justify-center">
                  <span role="img" aria-label="BPM" className="brand-logo h-[26px] w-[61px] [--color-logo:#0f1b33]" />
                </div>
                <p className="mt-2 text-center font-display text-[15px] font-bold tracking-[-0.01em]">AVM Ciro Denetimi</p>
                <ul className="mt-6 space-y-4">
                  {[t("Beyan, Z raporu, POS ve banka tek ekranda"), t("Fark ve kira etkisi otomatik"), t("Kiracı portalı ve hatırlatmalar"), t("Onaylı e-posta ve denetim izi"), t("ERP'ye CSV partisi")].map((s) => (
                    <li key={s} className="flex gap-2.5 text-[14.5px] leading-snug text-[#3a4459]">
                      <span className="mt-px grid size-[17px] shrink-0 place-items-center rounded-full bg-[#0e7c73]">
                        <Check className="size-2.5 text-white" strokeWidth={3} aria-hidden />
                      </span>
                      {s}
                    </li>
                  ))}
                </ul>
                <div className="mt-6 border-t border-[#e3e8ef] pt-5 text-center">
                  <p className="font-display text-[28px] font-semibold tracking-[-0.03em]">{t("Tek kayıt")}</p>
                  <p className="mt-1 text-[12.5px] text-[#6b7587]">{t("beyandan ciro kirasına aynı akış")}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5b. Pilot nasıl işler: dört adım; fiyat ve süre vaadi yok, ilk somut çıktı 48 saatte ön tarama raporu. */}
        <section className="pt-24 sm:pt-[150px]">
          <div className={wide}>
            <div id="pilot" className="scroll-mt-20 text-center">
              <h2 className={cn(heading, "text-[32px] leading-[1.12] sm:text-[46px]")}>
                <span className="block">{t("Pilot nasıl işler?")}</span>
                <span className={cn("block", fade)}>{t("İlk sonuç 48 saatte.")}</span>
              </h2>
              <p className="mx-auto mt-5 max-w-[560px] text-[16px] leading-relaxed text-[#9aa4b5] sm:text-[17px]">
                {t("Kendi verinizle açılan ayrı bir ortamda başlar. Kiracılardan hiçbir şey istemeden önce, elinizdeki iki dosyayla nereye bakılacağını gösteririz.")}
              </p>
            </div>
            <ol className="mt-12 grid gap-[18px] sm:grid-cols-2 lg:mt-16 lg:grid-cols-4">
              {pilotSteps.map((p, i) => (
                <li key={p.title} className={cn(card, "relative bg-[#0c1323] px-5 pt-5 pb-6")}>
                  <div className="flex items-center gap-3">
                    <span className="grid size-[30px] shrink-0 place-items-center rounded-full border border-[#3cc6b3]/40 bg-[#0e7c73]/15 font-display text-[13px] font-semibold text-[#6fd6c7]">{i + 1}</span>
                    <span className="text-[12px] font-medium tracking-[0.04em] text-[#6c7689] uppercase">{p.tag}</span>
                    <p.icon className="ml-auto size-4 text-[#6c7689]" strokeWidth={1.8} aria-hidden />
                  </div>
                  <h3 className={cardTitle}>{p.title}</h3>
                  <p className={cn(cardText, "text-[14.5px]")}>{p.body}</p>
                </li>
              ))}
            </ol>
            <p className="mt-6 text-center text-[13px] text-[#6c7689]">
              {t("Ön tarama bulgu değil, önceliklendirmedir: Z raporu ve POS verisi geldikçe belgeye dayalı kontroller çalışır.")}{" "}
              <a href={meetingHref} className="text-[#c9d0dc] underline decoration-white/30 underline-offset-4 hover:text-white">
                {t("Pilot için görüşelim")}
              </a>
            </p>
          </div>
        </section>

        {/* 6. Güvenlik ve KVKK: örnek sayfadaki yorum duvarının yerinde, ürünün gerçek güvenlik özellikleri. */}
        <section className="pt-24 sm:pt-[150px]">
          <div className={wide}>
            <div id="guvenlik" className="scroll-mt-20 text-center">
              <h2 className={cn(heading, "text-[32px] leading-[1.12] sm:text-[46px]")}>
                <span className={fadeX}>{t("Herkes yalnız kendi verisini görür.")}</span>
              </h2>
              <p className="mx-auto mt-5 max-w-[520px] text-[16px] leading-relaxed text-[#9aa4b5] sm:text-[17px]">
                {t("AVM yönetimi, denetçi ve kiracı aynı platformda çalışır; her rol yalnız yetkisi olanı görür ve yapar.")}
              </p>
            </div>
            <div className="mt-12 gap-[18px] sm:columns-2 lg:mt-16 lg:columns-4">
              {wall.map((w) => (
                <div key={w.title} className={cn(card, "mb-[18px] break-inside-avoid bg-[#0c1323] px-5 pt-5 pb-[18px]")}>
                  <p className="text-[14.5px] leading-relaxed text-[#a9b2c1]">
                    {w.body}
                    {w.link ? (
                      <>
                        {" "}
                        <a href="/aydinlatma" className="text-[#3cc6b3] underline decoration-[#3cc6b3]/40 underline-offset-2 hover:decoration-[#3cc6b3]">
                          {t("KVKK Aydınlatma Metni")}
                        </a>
                      </>
                    ) : null}
                  </p>
                  <div className="mt-[18px] flex items-center gap-2.5">
                    <span className="grid size-[30px] shrink-0 place-items-center rounded-full border border-white/[0.11] bg-[#16203a]">
                      <w.icon className="size-3.5 text-[#c9d1dd]" strokeWidth={1.8} aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[13.5px] leading-tight font-semibold text-[#e6ebf2]">{w.title}</h3>
                      <p className="text-[12px] text-[#4b5468]">{w.tag}</p>
                    </div>
                    <CircleCheck className="ml-auto size-3.5 shrink-0 text-[#3cc6b3]" strokeWidth={1.8} aria-hidden />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 7. Sık sorulanlar: kısa, açılır yanıtlar. */}
        <section className="pt-24 sm:pt-[120px]">
          <div className="mx-auto w-full max-w-[760px] px-5">
            <div id="sss" className="scroll-mt-20 text-center">
              <h2 className={cn(heading, "text-[28px] leading-[1.15] sm:text-[36px]")}>{t("Sık sorulanlar")}</h2>
              <p className="mt-4 text-[15px] text-[#9aa4b5]">
                {t("Sorunuz burada yoksa yazın; aynı gün yanıtlayalım.")}{" "}
                <a href={meetingHref} className="text-[#c9d0dc] underline decoration-white/30 underline-offset-4 hover:text-white">
                  {BPM.contact}
                </a>
              </p>
            </div>
            <FaqAnchors />
            <div className="mt-10 divide-y divide-white/[0.07] border-y border-white/[0.07]">
              {faq.map((f, i) => (
                <details key={f.q} id={`sss-${i + 1}`} className="group scroll-mt-24">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-[18px] text-[15.5px] font-medium text-[#e6ebf2] [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown className="size-4 shrink-0 text-[#6c7689] transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <p className="-mt-1 pb-5 text-[14.5px] leading-relaxed text-[#9aa4b5]">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Son çağrı. */}
        <section className="relative isolate mt-24 px-5 pt-24 text-center sm:mt-[140px] sm:pt-[130px]">
          <div
            aria-hidden
            className="pointer-events-none absolute top-0 left-1/2 -z-10 h-[420px] w-full max-w-[900px] -translate-x-1/2"
            style={{ background: "radial-gradient(35% 60% at 50% 0%, rgba(90,130,190,0.28), transparent 75%)" }}
          />
          <div aria-hidden className="absolute top-0 left-1/2 h-px w-full max-w-[900px] -translate-x-1/2 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.1),transparent)]" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bpm-logo-white.png" alt="" width={66} height={28} className="mx-auto h-7 w-auto" />
          <h2 className={cn(heading, fade, "mt-5 text-[32px] sm:text-[44px]")}>{canDemo ? t("Kayıt olmadan demoyu açın") : t("Kendi AVM'nizin verisiyle 30 dakikada gösterelim.")}</h2>
          <p className="mx-auto mt-4 max-w-[480px] text-[16px] leading-relaxed text-[#9aa4b5] sm:text-[16.5px]">
            {canDemo
              ? t("Rolünüzü seçin; kurgusal bir AVM'de beyandan ciro kirasına tüm akışı görün.")
              : t("Kiracı listenizi ve son 12 ayın beyanlarını şablonla aktarın; ilk analizi görüşmede birlikte çalıştıralım.")}
          </p>
          <div className="mt-8 sm:mt-10">{cta("demo-rolu-alt")}</div>
          {canDemo ? (
            <p className="mt-6 text-[14px] text-[#6c7689] sm:text-[15px]">
              {t("Hesabınız varsa")}{" "}
              <a href="#giris" className="text-[#c9d0dc] underline decoration-white/30 underline-offset-4 hover:text-white">
                {t("giriş yapın")}
              </a>{" "}
              {t("ya da")}{" "}
              <a href={meetingHref} className="text-[#c9d0dc] underline decoration-white/30 underline-offset-4 hover:text-white">
                {t("görüşme talep edin")}
              </a>
            </p>
          ) : null}
        </section>
      </main>

      <footer className="mt-24 pb-14 text-[14px] sm:mt-[150px]">
        <div className={narrow}>
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-[170px_200px_230px_1fr] lg:gap-0">
            <div>
              <p className="mb-[18px] font-semibold text-[#e6ebf2]">{t("Ürün")}</p>
              <ul className="space-y-3 text-[#6c7689]">
                {nav.slice(0, 3).map((n) => (
                  <li key={n.href}>
                    <a href={n.href} className="hover:text-white">
                      {n.label}
                    </a>
                  </li>
                ))}
                <li>
                  <a href={hasDemo ? "#demo" : "#giris"} className="hover:text-white">
                    {t("Canlı demo")}
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <p className="mb-[18px] font-semibold text-[#e6ebf2]">{t("Kaynaklar")}</p>
              <ul className="space-y-3 text-[#6c7689]">
                <li>
                  <a href="#guvenlik" className="hover:text-white">
                    {t("Güvenlik ve KVKK")}
                  </a>
                </li>
                <li>
                  <a href="/aydinlatma" className="hover:text-white">
                    {t("KVKK Aydınlatma Metni")}
                  </a>
                </li>
                <li>
                  <a href={meetingHref} className="hover:text-white">
                    {t("Görüşme talep edin")}
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <p className="mb-[18px] font-semibold text-[#e6ebf2]">BPM Türkiye</p>
              <ul className="space-y-3 text-[#6c7689]">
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
                  <a href={BPM.platform} className="hover:text-white">
                    {t("Sürdürülebilirlik Platformu")}
                    <ArrowUpRight className="ml-1 inline size-3.5 align-[-2px]" aria-hidden />
                  </a>
                </li>
              </ul>
            </div>
            <div className="col-span-2 lg:col-span-1">
              <p className="mb-[18px] font-semibold text-[#e6ebf2]">{t("Sık sorulanlar")}</p>
              <ul className="space-y-3 text-[#8792a5]">
                {faq.map((f, i) => (
                  <li key={f.q}>
                    <a href={`#sss-${i + 1}`} className="hover:text-white">
                      {f.q}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="mt-20 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/bpm-logo-white.png" alt="BPM" width={57} height={24} className="h-6 w-auto" />
              <p className="mt-3.5 max-w-[420px] text-[14.5px] leading-relaxed text-[#9aa4b5]">
                {t("BPM Türkiye · Denetim, risk, strateji ve sürdürülebilirlik")}. {t("AVM'ler için şeffaf ciro beyanı ve otomatik doğrulama.")}
              </p>
            </div>
            <a href={`mailto:${BPM.support}`} className="text-[#aab3c2] hover:text-white">
              {BPM.support}
            </a>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-[12.5px] text-[#4b5468]">
            <a href="/aydinlatma" className="hover:text-white">
              {t("KVKK Aydınlatma Metni")}
            </a>
            <span className="sm:hidden">
              <LangSwitch />
            </span>
            {hasDemo || presenting ? <span>{t("Demo ortamındaki tüm firma, kişi ve rakamlar kurgusaldır.")}</span> : null}
            <span className="lg:ml-auto">© 2026 BPM Türkiye</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
