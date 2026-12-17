import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { getSessionUser } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/rbac";
import { param, type SearchParams } from "@/lib/utils";
import { BPM } from "@/lib/brand";
import { getT } from "@/lib/i18n/server";
import { isPresentationMode } from "@/lib/presentation";
import { LoginPanel } from "./login-form";
import { Landing } from "./landing";
import { cleanSource } from "@/server/demo-sales";
import { needsSetup } from "@/server/services/organization";
import { selfResetAvailable } from "@/server/actions/password-links";

/**
 * Giriş ekranı açılış sayfası düzeninde mi açılsın? Demo ortamında (avm.bpmturkey.com, tanıtım e-postalarının
 * bağlantısı) evet; müşterinin kendi pilot ortamında hayır: orada yalnız giriş kartı görünür.
 * ACILIS_SAYFASI=acik | kapali ile ortam bazında değiştirilebilir.
 */
function landingEnabled() {
  const v = process.env.ACILIS_SAYFASI;
  if (v === "acik" || v === "kapali") return v === "acik";
  return process.env.DEMO_MODE === "true";
}

export async function generateMetadata(): Promise<Metadata> {
  if (!landingEnabled()) return { title: "Giriş" };
  const t = await getT();
  const title = t("AVM Ciro Denetimi · Şeffaf ciro beyanı ve otomatik doğrulama");
  const description = t(
    "Kiracı ciro beyanlarını tek portalda toplayın; Z raporu, POS ve banka verisiyle otomatik doğrulayın. AI tüm denetim testlerini çalıştırır, bulguları ve raporu hazırlar. BPM Türkiye.",
  );
  return {
    title: { absolute: title },
    description,
    metadataBase: new URL(process.env.APP_URL || "https://avm.bpmturkey.com"),
    openGraph: { title, description, type: "website", siteName: "AVM Ciro Denetimi · BPM Türkiye", images: [{ url: "/giris/acilis/paylasim.jpg", width: 1200, height: 630 }] },
  };
}

const DEMO = [
  { email: "yonetim@avm.example.com", label: "AVM yönetimi", role: "Genel müdür, iki AVM" },
  { email: "denetci@avm.example.com", label: "Denetçi", role: "Ciro kontrol uzmanı" },
  { email: "finans@avm.example.com", label: "Finans / kiralama", role: "Tahakkuk ve sözleşmeler" },
  { email: "analist@avm.example.com", label: "Analist", role: "Kural ve model ayarları" },
  { email: "magaza@modakuzey.example.com", label: "Kiracı mağaza", role: "Moda Kuzey, Lalezar" },
  { email: "merkez@modakuzey.example.com", label: "Kiracı merkez", role: "Moda Kuzey, tüm mağazalar" },
];

/** Arka plandaki ürün ekranı duvarı: sütunlar yavaşça kayar (hareket azaltma tercihinde durur). */
const TILES = Array.from({ length: 12 }, (_, i) => `/giris/k${String(i + 1).padStart(2, "0")}.webp`);
const COLUMNS = Array.from({ length: 7 }, (_, c) => Array.from({ length: 8 }, (_, r) => TILES[(c * 5 + r * 7) % TILES.length]));

function TileWall() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute top-1/2 left-1/2 flex w-[1500px] -translate-x-1/2 -translate-y-1/2 -rotate-[8deg] gap-5 sm:w-[2400px]">
        {COLUMNS.map((col, c) => (
          <div key={c} className={c % 2 ? "login-drift-down flex flex-1 flex-col gap-5" : "login-drift-up flex flex-1 flex-col gap-5"} style={{ marginTop: c % 2 ? -180 : 0 }}>
            {col.map((src, r) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={r} src={src} alt="" width={520} height={300} decoding="async" fetchPriority="low" className="w-full rounded-[14px] bg-white shadow-[0_20px_50px_-20px_rgba(0,0,0,0.6)] ring-1 ring-white/10" />
            ))}
          </div>
        ))}
      </div>
      <div className="absolute inset-0 bg-[#0f1b33]/[0.66]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_55%_at_50%_50%,rgba(8,15,30,0.55),transparent_75%)]" />
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#0a1426]/80 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#0a1426]/90 to-transparent" />
    </div>
  );
}

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSessionUser();
  if (user) redirect(user.mustChangePassword ? "/sifre-belirle" : homePath(user.role));
  const sp = await searchParams;
  const demo = process.env.DEMO_MODE === "true";
  // Sunum modunda demo hesapları ve şifre gösterilmez; yalnız "kurgusal veri" ibaresi kalır.
  const presenting = demo && (await isPresentationMode());
  const hints = demo && !presenting;
  // Gerçek müşteri ortamı ilk açıldığında henüz kullanıcı yoktur: kurulum ekranına yönlendirilir.
  const setup = !demo && Boolean(process.env.KURULUM_ANAHTARI) && (await needsSetup());
  const t = await getT();
  const selfReset = await selfResetAvailable();
  const accounts = hints ? DEMO.map((a) => ({ ...a, label: t(a.label), role: t(a.role) })) : [];

  if (landingEnabled() && !setup) {
    return (
      <Landing
        hasDemo={accounts.length > 0}
        presenting={presenting}
        demoAccounts={accounts}
        demoPassword={hints ? "Demo2026!" : undefined}
        donus={param(sp, "donus")}
        kaynak={cleanSource(param(sp, "k")) || undefined}
        loginPanel={<LoginPanel variant="landing" selfReset={selfReset} donus={param(sp, "donus")} demoAccounts={accounts} demoPassword={hints ? "Demo2026!" : undefined} support={BPM.support} />}
      />
    );
  }

  return (
    <div className="relative isolate flex min-h-screen flex-col overflow-hidden bg-[#0a1426] text-white">
      <TileWall />

      <header className="flex h-16 items-center justify-between px-5 sm:px-8">
        <a href={BPM.site} className="flex items-center gap-3" aria-label="BPM Türkiye ana sayfası">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bpm-logo-white.png" alt="BPM" width={66} height={28} className="h-7 w-auto" />
          <span aria-hidden className="h-5 w-px bg-white/25" />
          <span className="font-display text-[15px] font-semibold tracking-[-0.01em]">AVM Ciro Denetimi</span>
        </a>
        <nav aria-label="BPM bağlantıları" className="hidden items-center gap-6 text-[13.5px] font-medium text-white/80 md:flex">
          <a href={`${BPM.site}/#services`} className="hover:text-white">
            Hizmetler
          </a>
          <a href={BPM.platform} className="inline-flex items-center gap-1 hover:text-white">
            Sürdürülebilirlik Platformu <ArrowUpRight className="size-3.5" aria-hidden />
          </a>
          <a href={`${BPM.site}/#contact`} className="hover:text-white">
            İletişim
          </a>
          <a href={BPM.site} className="rounded-[8px] border border-white/25 px-3 py-1.5 text-white hover:bg-white/10">
            bpmturkey.com
          </a>
        </nav>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-10">
        {setup ? (
          <a href="/kurulum" className="w-full max-w-[420px] rounded-[14px] border border-white/20 bg-white/[0.08] px-5 py-3 text-[14px] text-white backdrop-blur hover:bg-white/[0.14]">
            <strong className="font-semibold">Platform henüz kurulmadı.</strong> İlk yönetici hesabını oluşturmak için kurulum ekranına gidin →
          </a>
        ) : null}
        <LoginPanel selfReset={selfReset} donus={param(sp, "donus")} demoAccounts={accounts} demoPassword={hints ? "Demo2026!" : undefined} support={BPM.support} />
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-3 px-5 pb-5 text-[12px] text-white/60 sm:px-8">
        <span>
          © 2026 BPM Türkiye · Denetim, risk, strateji ve sürdürülebilirlik
          {presenting ? <span className="ml-3 text-white/45">Demo · kurgusal veri</span> : null}
        </span>
        <span className="flex items-center gap-4">
          <a href={BPM.site} className="hover:text-white">
            bpmturkey.com
          </a>
          <a href={`mailto:${BPM.support}`} className="hover:text-white">
            {BPM.support}
          </a>
          <a href="/aydinlatma" className="hover:text-white">
            KVKK Aydınlatma Metni
          </a>
        </span>
      </footer>
    </div>
  );
}
