import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Yatay çubuk listesi (HTML): her satırda ad, çubuk ve tek bir değer.
 * İsteğe bağlı kıyas çizgisi (ör. AYD ortalaması) kesikli çizgi ve adıyla gösterilir.
 */
export function BarList({
  items,
  format,
  reference,
  color = "#16191d",
}: {
  items: { label: ReactNode; value: number; sub?: ReactNode; color?: string }[];
  format: (v: number) => string;
  reference?: { value: number; label: string };
  color?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), reference?.value ?? 0) * 1.05 || 1;
  return (
    <div className="space-y-2.5">
      {reference ? (
        <p className="flex items-center gap-2 text-[12px] text-ink-3">
          <span aria-hidden className="inline-block h-3 border-l-[1.5px] border-dashed border-ink-3" />
          {reference.label}: <span className="num font-medium text-ink-2">{format(reference.value)}</span>
        </p>
      ) : null}
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-[minmax(110px,180px)_1fr_auto] items-center gap-3 text-[13px]">
          <div className="min-w-0 truncate text-ink-2">
            {it.label}
            {it.sub ? <span className="block truncate text-[11.5px] text-ink-3">{it.sub}</span> : null}
          </div>
          <div className="relative h-2.5 rounded-[2px] bg-[#f0f2f4]">
            <div className="h-full rounded-[2px]" style={{ width: `${(it.value / max) * 100}%`, background: it.color ?? color, maxWidth: "100%" }} />
            {reference ? <span aria-hidden className="absolute -top-1 bottom-[-4px] border-l-[1.5px] border-dashed border-ink-3" style={{ left: `${(reference.value / max) * 100}%` }} /> : null}
          </div>
          <span className={cn("num w-24 text-right font-semibold text-ink")}>{format(it.value)}</span>
        </div>
      ))}
    </div>
  );
}
