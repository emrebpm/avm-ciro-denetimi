import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Yatay çubuk listesi (HTML): her satırda ad, çubuk ve tek bir değer.
 * İsteğe bağlı kıyas çizgisi (ör. AYD ortalaması) kesikli çizgi ve adıyla gösterilir.
 * `dense` ile satırlar tek satıra iner; `aside` değerin sağında küçük ek bilgi (ör. yıllık değişim) taşır.
 */
export function BarList({
  items,
  format,
  reference,
  color = "#3b3bb3",
  dense = false,
  asideLabel,
}: {
  items: { label: ReactNode; value: number; sub?: ReactNode; aside?: ReactNode; title?: string; color?: string }[];
  format: (v: number) => string;
  reference?: { value: number; label: string };
  color?: string;
  dense?: boolean;
  asideLabel?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), reference?.value ?? 0) * 1.05 || 1;
  const hasAside = items.some((i) => i.aside != null);
  const cols = dense
    ? hasAside
      ? "grid-cols-[minmax(0,2.2fr)_minmax(40px,1fr)_auto_2.75rem]"
      : "grid-cols-[minmax(0,2fr)_minmax(48px,1fr)_auto]"
    : "grid-cols-[minmax(110px,180px)_1fr_auto]";
  return (
    <div className={dense ? "space-y-1" : "space-y-2.5"}>
      {reference || (dense && asideLabel) ? (
        <div className={cn("grid items-center pb-1 text-[12px] text-ink-3", dense ? "gap-2.5" : "gap-3", cols)}>
          {reference ? (
            <p className="col-span-3 flex min-w-0 items-center gap-2">
              <span aria-hidden className="inline-block h-3 shrink-0 border-l-[1.5px] border-dashed border-ink-3" />
              <span className="truncate">{reference.label}:</span> <span className="num font-medium text-ink-2">{format(reference.value)}</span>
            </p>
          ) : (
            <span className="col-span-3" />
          )}
          {dense && asideLabel && hasAside ? <span className="text-right text-[11px]">{asideLabel}</span> : null}
        </div>
      ) : null}
      {items.map((it, i) => (
        <div key={i} className={cn("grid items-center", dense ? "min-h-[26px] gap-2.5 text-[12.5px]" : "gap-3 text-[13px]", cols)} title={it.title}>
          <div className="min-w-0 truncate text-ink-2">
            {it.label}
            {it.sub && !dense ? <span className="block truncate text-[11.5px] text-ink-3">{it.sub}</span> : null}
          </div>
          <div className={cn("relative rounded-[2px] bg-[#eff2f5]", dense ? "h-2" : "h-2.5")}>
            <div className="h-full rounded-[2px]" style={{ width: `${(it.value / max) * 100}%`, background: it.color ?? color, maxWidth: "100%" }} />
            {reference ? <span aria-hidden className="absolute -top-1 bottom-[-4px] border-l-[1.5px] border-dashed border-ink-3" style={{ left: `${(reference.value / max) * 100}%` }} /> : null}
          </div>
          <span className={cn("num text-right font-semibold text-ink", dense ? "min-w-[4.25rem]" : "w-24")}>{format(it.value)}</span>
          {dense && hasAside ? <span className="num text-right text-[11.5px]">{it.aside}</span> : null}
        </div>
      ))}
    </div>
  );
}
