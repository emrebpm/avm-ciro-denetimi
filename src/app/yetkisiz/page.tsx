import Link from "next/link";

export const metadata = { title: "Yetkisiz erişim" };

export default function Unauthorized() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <p className="num font-display text-[44px] leading-none font-semibold tracking-[-0.04em] text-ink">403</p>
        <h1 className="mt-3 font-display text-xl font-semibold tracking-[-0.02em]">Bu sayfaya erişim yetkiniz yok</h1>
        <p className="mt-1 text-sm text-ink-3">Rolünüz bu ekranı kapsamıyor. Erişim gerekiyorsa sistem yöneticinize başvurun.</p>
        <Link href="/" className="mt-5 inline-flex h-8 items-center rounded-[6px] bg-ink px-3 text-[13px] font-medium text-white hover:bg-brand-700">
          Ana sayfaya dön
        </Link>
      </div>
    </div>
  );
}
