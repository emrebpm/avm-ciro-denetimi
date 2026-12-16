"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Beklenmeyen sunucu hatasında sayfanın tamamı yerine yalnız içerik alanı bu kartı gösterir. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto mt-10 max-w-lg rounded-[var(--radius-card)] border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">
      <AlertTriangle className="mx-auto size-8 text-serious" aria-hidden />
      <h1 className="mt-3 text-lg font-semibold text-ink">Bu sayfa şu anda açılamadı</h1>
      <p className="mt-1.5 text-sm text-ink-3">
        Geçici bir sorun olabilir. Yeniden deneyin; sorun sürerse sistem yöneticisine aşağıdaki kodu iletin.
      </p>
      {error.digest ? <p className="mt-2 font-mono text-xs text-ink-3">Hata kodu: {error.digest}</p> : null}
      <Button className="mt-5" onClick={() => reset()}>
        <RotateCcw className="size-4" aria-hidden /> Yeniden dene
      </Button>
    </div>
  );
}
