import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="text-center">
        <p className="num font-display text-[44px] leading-none font-semibold tracking-[-0.04em] text-ink">404</p>
        <h1 className="mt-3 font-display text-xl font-semibold tracking-[-0.02em]">Sayfa bulunamadı</h1>
        <p className="mt-1 text-sm text-ink-3">Aradığınız kayıt yok ya da görüntüleme yetkiniz bulunmuyor.</p>
        <Link href="/" className="mt-5 inline-flex h-8 items-center rounded-[6px] bg-ink px-3 text-[13px] font-medium text-white hover:bg-brand-700">
          Ana sayfaya dön
        </Link>
      </div>
    </div>
  );
}
