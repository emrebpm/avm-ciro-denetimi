import Link from "next/link";
import { ShieldX } from "lucide-react";

export const metadata = { title: "Yetkisiz erişim" };

export default function Unauthorized() {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-sm text-center">
        <ShieldX className="mx-auto size-10 text-ink-3" aria-hidden />
        <h1 className="mt-3 text-xl font-semibold">Bu sayfaya erişim yetkiniz yok</h1>
        <p className="mt-1 text-sm text-ink-3">Rolünüz bu ekranı kapsamıyor. Erişim gerekiyorsa sistem yöneticinize başvurun.</p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium text-brand-600 hover:underline">
          Ana sayfaya dön
        </Link>
      </div>
    </div>
  );
}
