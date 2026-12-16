import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/rbac";
import { param, type SearchParams } from "@/lib/utils";
import { LogoMark } from "@/components/layout/logo";
import { LoginForm } from "./login-form";

export const metadata = { title: "Giriş" };

const DEMO = [
  { email: "yonetim@avm.example.com", label: "AVM yönetimi", role: "Genel müdür, iki AVM" },
  { email: "denetci@avm.example.com", label: "Denetçi", role: "Ciro kontrol uzmanı" },
  { email: "finans@avm.example.com", label: "Finans / kiralama", role: "Tahakkuk ve sözleşmeler" },
  { email: "analist@avm.example.com", label: "Analist", role: "Kural ve model ayarları" },
  { email: "admin@avm.example.com", label: "Sistem yöneticisi", role: "Kullanıcı, entegrasyon" },
  { email: "magaza@modakuzey.example.com", label: "Kiracı mağaza", role: "Moda Kuzey, Lalezar" },
  { email: "merkez@modakuzey.example.com", label: "Kiracı merkez", role: "Moda Kuzey, tüm mağazalar" },
];

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (user) redirect(homePath(user.role));
  const sp = await searchParams;
  const demo = process.env.DEMO_MODE === "true";

  return (
    <div className="grid min-h-screen bg-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center gap-2.5">
          <LogoMark />
          <span className="font-display text-[15px] font-semibold tracking-[-0.02em]">AVM Ciro Denetimi</span>
        </div>
        <div className="flex flex-1 items-center">
          <div className="mx-auto w-full max-w-[372px] py-12">
            <h1 className="font-display text-[28px] leading-tight font-semibold tracking-[-0.03em]">Giriş yapın</h1>
            <p className="mt-1.5 text-[13.5px] text-ink-3">AVM yönetimi ve kiracılar aynı adresten, kendi yetkileriyle girer.</p>
            <div className="mt-7">
              <LoginForm donus={param(sp, "donus")} demoAccounts={demo ? DEMO : []} demoPassword={demo ? "Demo2026!" : undefined} />
            </div>
          </div>
        </div>
        <p className="mx-auto max-w-[372px] text-[11.5px] leading-relaxed text-ink-3">
          Giriş yaparak kişisel verilerinizin 6698 sayılı KVKK kapsamında, kira sözleşmesinin ifası amacıyla işlendiğini belirten aydınlatma metnini
          okuduğunuzu kabul edersiniz.
        </p>
      </div>

      <div className="hidden bg-surface p-3 lg:flex">
        <div className="relative flex flex-1 flex-col justify-center overflow-hidden rounded-[16px] bg-steel px-[7%] py-12">
          <div aria-hidden className="absolute inset-0 bg-[linear-gradient(to_right,rgba(14,17,19,0.045)_1px,transparent_1px),linear-gradient(to_bottom,rgba(14,17,19,0.045)_1px,transparent_1px)] bg-[size:32px_32px]" />
          <div className="relative mx-auto w-full max-w-[560px]">
            <h2 className="max-w-[460px] font-display text-[34px] leading-[1.08] font-semibold tracking-[-0.035em] text-ink">Beyan, belge ve tahmin aynı satırda.</h2>
            <p className="mt-3 max-w-[440px] text-[14px] leading-relaxed text-ink-2">
              Her mağazanın günlük beyanı Z raporu ve banka POS kayıtlarıyla eşleşir; ziyaretçi ve emsal verisiyle beklenen ciroya göre sıralanır.
            </p>
            <Readout />
            <p className="mt-3 text-[11.5px] text-ink-2/80">Örnek denetim satırı. Tüm AVM, kiracı ve marka adları kurgusaldır.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Giriş ekranındaki örnek: denetim masasındaki bir satırın sade hali (demo verisi). */
function Readout() {
  const declared = 7_382_527;
  const expected = 8_801_618;
  const max = 9_600_000;
  const tl = (v: number) => `${(v / 1_000_000).toFixed(2).replace(".", ",")} mn ₺`;
  return (
    <div className="mt-8 rounded-[12px] bg-surface p-5 shadow-[0_1px_2px_rgba(14,17,19,0.06),0_16px_40px_-16px_rgba(14,17,19,0.25)]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[15px] font-semibold text-ink">Lale Kozmetik</p>
          <p className="text-[12px] text-ink-3">
            <span className="code">L-020</span> · Lalezar AVM · Kasım 2026
          </p>
        </div>
        <div className="text-right">
          <p className="num font-display text-[28px] leading-none font-semibold tracking-[-0.03em] text-critical">97</p>
          <p className="mt-1 inline-flex rounded-[4px] bg-alarm px-1.5 text-[11px] leading-[16px] font-semibold text-white">Kritik</p>
        </div>
      </div>
      <div className="mt-5 space-y-3">
        {[
          { label: "Beyan edilen net ciro", value: declared, color: "#16191d" },
          { label: "Beklenen ciro (emsal + ziyaretçi)", value: expected, color: "#2b5fd9" },
        ].map((r) => (
          <div key={r.label}>
            <div className="flex items-baseline justify-between text-[12.5px]">
              <span className="text-ink-2">{r.label}</span>
              <span className="num font-semibold text-ink">{tl(r.value)}</span>
            </div>
            <div className="mt-1.5 h-2 rounded-[2px] bg-[#eef0f2]">
              <div className="h-full rounded-[2px]" style={{ width: `${(r.value / max) * 100}%`, background: r.color }} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-[8px] border border-line bg-line text-[12px]">
        <div className="bg-surface-2 px-3 py-2">
          <p className="text-ink-3">Tahmini ciro farkı</p>
          <p className="num mt-0.5 text-[15px] font-semibold text-ink">1.419.091 ₺</p>
        </div>
        <div className="bg-surface-2 px-3 py-2">
          <p className="text-ink-3">Tahmini kira kaybı</p>
          <p className="num mt-0.5 text-[15px] font-semibold text-ink">113.527 ₺</p>
        </div>
      </div>
      <ul className="mt-4 space-y-2 text-[12.5px]">
        {[
          { c: "Kesin", cls: "text-critical ring-[#f2b8b2] bg-critical-bg", code: "R01", t: "Beyan, banka POS kart tutarının altında" },
          { c: "Güçlü", cls: "text-serious ring-[#f3cdb5] bg-serious-bg", code: "R07", t: "Mağaza faal, beyan sıfır veya eksik" },
          { c: "Güçlü", cls: "text-serious ring-[#f3cdb5] bg-serious-bg", code: "R08", t: "Nakit payı kategori emsalinin çok altında" },
        ].map((f) => (
          <li key={f.code} className="flex items-center gap-2.5">
            <span className={`inline-flex w-[46px] justify-center rounded-[4px] py-px text-[10.5px] leading-[15px] font-semibold ring-1 ring-inset ${f.cls}`}>{f.c}</span>
            <span className="code text-ink-3">{f.code}</span>
            <span className="truncate text-ink-2">{f.t}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
