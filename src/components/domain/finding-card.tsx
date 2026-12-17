import type { ReactNode } from "react";
import { Badge, type Tone } from "@/components/ui/badge";
import { Tx } from "@/components/ui/tx";
import { formatTL } from "@/lib/format";
import { cn } from "@/lib/utils";

const CERTAINTY: Record<"kesin" | "guclu" | "zayif", { label: string; tone: Tone }> = {
  kesin: { label: "Kesin bulgu", tone: "critical" },
  guclu: { label: "Güçlü bulgu", tone: "serious" },
  zayif: { label: "Zayıf sinyal", tone: "neutral" },
};

/**
 * Bulgu kartı standardı (genel bakış, mağaza, denetim ekranları aynı sırayı izler):
 * 1 kesinlik/risk etiketi (kural kodları ipucunda), 2 mağaza adı (güçlü), 3 AVM · birim · dönem, 4 bulgu başlığı (kural adı),
 * 5 kısa açıklama; sağda ayrı alanda tahmini kira etkisi ve inceleme eylemi.
 */
export function FindingItem({
  certainty,
  codes,
  store,
  meta,
  title,
  message,
  amount,
  amountNote,
  action,
  className,
  tourKey,
}: {
  certainty: keyof typeof CERTAINTY;
  codes: { code: string; name?: string }[];
  store: ReactNode;
  meta?: ReactNode;
  title?: ReactNode;
  message?: ReactNode;
  amount?: number | null;
  amountNote?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** Hikâye turu hedefi (data-tour); aynı mağazanın birden çok sözleşme satırında tekrar edebilir. */
  tourKey?: string;
}) {
  const c = CERTAINTY[certainty];
  return (
    <li data-tour={tourKey} className={cn("grid gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5", className)}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Kural kodları (R01…) kartta yer kaplamaz: başlık kural adlarını yazar, kodlar etiketin ipucundadır
              (denetim masası ve mağaza sayfası kodları ayrıca gösterir). */}
          <span title={codes.map((x) => (x.name ? `${x.code} · ${x.name}` : x.code)).join("\n") || undefined}>
            <Badge tone={c.tone}>
              <Tx>{c.label}</Tx>
            </Badge>
          </span>
        </div>
        <p className="mt-2 font-display text-[16px] leading-snug font-bold text-ink">{store}</p>
        {meta ? <p className="mt-0.5 text-[12.5px] text-ink-3">{meta}</p> : null}
        {title ? <p className="mt-2 text-[13.5px] leading-snug font-semibold text-ink">{title}</p> : null}
        {message ? <p className="mt-0.5 text-[13px] leading-relaxed text-ink-2">{message}</p> : null}
      </div>
      <div className="flex items-end justify-between gap-4 border-t border-line-soft pt-3 sm:flex-col sm:items-end sm:justify-between sm:border-t-0 sm:pt-0">
        {amount != null ? (
          <div className="sm:text-right">
            <p className="kpi-value text-[20px] leading-tight font-bold text-ink">{formatTL(amount)}</p>
            {amountNote ? <p className="mt-0.5 text-[11.5px] text-ink-3">{amountNote}</p> : null}
          </div>
        ) : (
          <span />
        )}
        {action}
      </div>
    </li>
  );
}
