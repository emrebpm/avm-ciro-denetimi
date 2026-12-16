import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="text-center">
        <p className="text-sm font-semibold text-brand-600">404</p>
        <h1 className="mt-1 text-xl font-semibold">Sayfa bulunamadı</h1>
        <p className="mt-1 text-sm text-ink-3">Aradığınız kayıt yok ya da görüntüleme yetkiniz bulunmuyor.</p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">
          Ana sayfaya dön
        </Link>
      </div>
    </div>
  );
}
