import { redirect } from "next/navigation";
import { BarChart3, FileCheck2, ShieldCheck } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/rbac";
import { param, type SearchParams } from "@/lib/utils";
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
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-nav p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">AVM Ciro Denetimi</span>
        </div>
        <div className="max-w-lg">
          <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.02em]">
            Kiracı cirosunu beyan, belge ve istatistikle birlikte görün.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-nav-ink">
            Günlük beyanlar Z raporu ve banka POS kayıtlarıyla eşleşir, ziyaretçi ve emsal verisiyle tahmin edilir.
            Sapmalar açıklanabilir bir risk skoruna dönüşür; denetim ekibi önce en büyük kira kaybına odaklanır.
          </p>
          <ul className="mt-8 space-y-3 text-[14px] text-nav-ink">
            <li className="flex items-center gap-3">
              <FileCheck2 className="size-5 text-brand-200" aria-hidden /> Üç ayaklı mutabakat: beyan, belge, tahmin
            </li>
            <li className="flex items-center gap-3">
              <BarChart3 className="size-5 text-brand-200" aria-hidden /> Günlükten yıllığa dönem raporları ve ciro kirası
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck className="size-5 text-brand-200" aria-hidden /> Kiracı verisi veritabanı düzeyinde ayrılır (KVKK)
            </li>
          </ul>
        </div>
        <p className="text-[12px] text-nav-ink/70">Demo ortamı · Tüm AVM, kiracı ve marka adları kurgusaldır.</p>
        <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full bg-brand-600/20 blur-3xl" />
      </div>
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <Logo />
            <span className="text-[15px] font-semibold">AVM Ciro Denetimi</span>
          </div>
          <h2 className="text-[22px] font-semibold tracking-[-0.01em]">Giriş yapın</h2>
          <p className="mt-1 text-sm text-ink-3">AVM yönetimi ve kiracılar aynı adresten, kendi yetkileriyle girer.</p>
          <div className="mt-6">
            <LoginForm donus={param(sp, "donus")} demoAccounts={demo ? DEMO : []} demoPassword={demo ? "Demo2026!" : undefined} />
          </div>
          <p className="mt-6 text-[12px] leading-relaxed text-ink-3">
            Giriş yaparak kişisel verilerinizin 6698 sayılı KVKK kapsamında, kira sözleşmesinin ifası amacıyla işlendiğini
            belirten aydınlatma metnini okuduğunuzu kabul edersiniz.
          </p>
        </div>
      </div>
    </div>
  );
}

function Logo() {
  return (
    <span className="flex size-8 items-center justify-center rounded-[8px] bg-brand-600">
      <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
        <path d="M8 22V12l8-4 8 4v10" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M12 22v-5h8v5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
