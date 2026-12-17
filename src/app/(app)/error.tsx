"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, LifeBuoy, RotateCcw } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";

/** Yeni yayından sonra eski sekmenin gönderdiği işlem bulunamaz: sayfa yenilenince yeni sürüm yüklenir. */
const isVersionSkew = (e: unknown) => e instanceof Error && /Server Action|Failed to find|ChunkLoadError|Loading chunk/i.test(e.message);

/** Beklenmeyen sunucu hatasında sayfanın tamamı yerine yalnız içerik alanı bu kartı gösterir. */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const skew = isVersionSkew(error);
  const pathname = usePathname();
  // "Sorunu bildir": sayfa adresi ve hata kodu sistem sorunu talebine hazır gelir.
  const report = `/destek/yeni?${new URLSearchParams({ tur: "sistem", sayfa: (pathname ?? "").slice(0, 300), ...(error.digest ? { hata: error.digest } : {}) }).toString()}`;
  useEffect(() => {
    console.error(error);
    if (skew) {
      // Döngüye girmemek için oturum başına bir kez otomatik yenilenir.
      const key = "surum-yenileme";
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        window.location.reload();
      }
    }
  }, [error, skew]);
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-[var(--radius-card)] border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">
      <AlertTriangle className="mx-auto size-8 text-serious" aria-hidden />
      <h1 className="mt-3 text-lg font-semibold text-ink">{skew ? "Uygulama güncellendi" : "Bu sayfa şu anda açılamadı"}</h1>
      <p className="mt-1.5 text-sm text-ink-3">
        {skew
          ? "Siz bu sayfadayken yeni sürüm yayına alındı. Sayfayı yenileyin; girdiğiniz bilgiler kaydedilmediyse yeniden girmeniz gerekebilir."
          : "Geçici bir sorun olabilir. Yeniden deneyin; sorun sürerse “Sorunu bildir” ile denetim ekibine iletin, hata kodu talebe kendiliğinden eklenir."}
      </p>
      {error.digest ? <p className="mt-2 font-mono text-xs text-ink-3">Hata kodu: {error.digest}</p> : null}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={() => (skew ? window.location.reload() : retry())}>
          <RotateCcw className="size-4" aria-hidden /> {skew ? "Sayfayı yenile" : "Yeniden dene"}
        </Button>
        {skew ? null : (
          <Link href={report} className={buttonClass("secondary")}>
            <LifeBuoy className="size-4" aria-hidden /> Sorunu bildir
          </Link>
        )}
      </div>
    </div>
  );
}
