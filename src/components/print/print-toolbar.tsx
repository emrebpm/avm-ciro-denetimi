"use client";

import { useEffect } from "react";
import { FileDown, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";

/**
 * Yazdırma sayfalarının üst çubuğu (kâğıtta görünmez). "PDF olarak kaydet" tarayıcının yazdırma
 * penceresini açar; hedef olarak "PDF olarak kaydet" seçilir. Sunucuda PDF üretmek için ayrı bir
 * tarayıcı motoru gerekmez, sayfa A4 ölçüsünde tasarlanmıştır.
 * autoPrint: sayfa karneden "PDF" düğmesiyle açıldıysa yazdırma penceresi kendiliğinden açılır.
 */
export function PrintToolbar({ backHref, autoPrint = false, multiPage = false }: { backHref: string; autoPrint?: boolean; multiPage?: boolean }) {
  const t = useT();
  useEffect(() => {
    if (!autoPrint) return;
    // Yazı tipleri ve SVG çizildikten sonra.
    const id = window.setTimeout(() => window.print(), 350);
    return () => window.clearTimeout(id);
  }, [autoPrint]);

  return (
    <div className="no-print sticky top-0 z-10 border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-3 px-1 py-2.5">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-action px-3 text-[13px] font-medium text-white hover:bg-action-hover"
        >
          <FileDown className="size-4" aria-hidden />
          {t("PDF olarak kaydet")}
        </button>
        <p className="min-w-0 flex-1 text-[12px] text-ink-3">{multiPage ? t("Açılan pencerede hedef olarak “PDF olarak kaydet”i seçin. Belge A4, çok sayfalıdır.") : t("Açılan pencerede hedef olarak “PDF olarak kaydet”i seçin. Sayfa A4, tek sayfadır.")}</p>
        <a href={backHref} className="inline-flex h-8 items-center gap-1 rounded-[6px] px-2 text-[13px] text-ink-2 hover:bg-hover">
          <X className="size-4" aria-hidden />
          {t("Kapat")}
        </a>
      </div>
    </div>
  );
}
