import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Yatay çubuk listesi (HTML): her satırda ad, çubuk ve tek bir değer.
 * Kıyas değeri (ör. AYD ortalaması) çubuk sütununu dikey kesen referans çizgisiyle ve üstünde adıyla gösterilir.
 * `compare` açıkken kıyasın üstündeki çubuklar vurgu renginde, altındakiler gri: kıyasla karşılaştırma tek bakışta okunur
 * (renk yalnız değil, çizginin solunda/sağında kalmak da aynı bilgiyi verir).
 * `dense` ile satırlar tek satıra iner; `aside` değerin sağında küçük ek bilgi (ör. yıllık değişim) taşır.
 */
export function BarList({
  items,
  format,
  reference,
  color = "var(--chart-1)",
  dense = false,
  asideLabel,
  valueLabel,
  compare,
}: {
  items: { label: ReactNode; value: number; sub?: ReactNode; aside?: ReactNode; title?: string; color?: string }[];
  format: (v: number) => string;
  reference?: { value: number; label: string; short?: string };
  color?: string;
  dense?: boolean;
  asideLabel?: string;
  valueLabel?: string;
  /** Kıyasın altındaki çubuklar gri (referans verilmişse); açıklamadaki iki etiket (çevrilmiş olarak verilir). */
  compare?: { above: string; below: string };
}) {
  const max = Math.max(...items.map((i) => i.value), reference?.value ?? 0) * 1.08 || 1;
  const hasAside = items.some((i) => i.aside != null);
  const cols = dense
    ? hasAside
      ? "grid-cols-[minmax(0,1.5fr)_minmax(56px,1.3fr)_auto_2.75rem]"
      : "grid-cols-[minmax(0,1.6fr)_minmax(56px,1.3fr)_auto]"
    : "grid-cols-[minmax(110px,180px)_1fr_auto]";
  const refLeft = reference ? `${(reference.value / max) * 100}%` : null;
  const muted = "var(--chart-2)";
  return (
    <div>
      {reference ? (
        <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
          <span aria-hidden className="inline-block h-3.5 w-0 shrink-0 border-l-2 border-ink-2" />
          <span>{reference.label}:</span> <span className="num font-semibold text-ink">{format(reference.value)}</span>
          {compare ? (
            <span className="ml-auto flex items-center gap-3">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-3 rounded-[2px]" style={{ background: color }} />
                {compare.above}
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-2 w-3 rounded-[2px]" style={{ background: muted }} />
                {compare.below}
              </span>
            </span>
          ) : null}
        </p>
      ) : null}
      {(dense && asideLabel && hasAside) || valueLabel || reference?.short ? (
        <div className={cn("grid items-end pb-1 text-[11px] font-medium text-ink-3", dense ? "gap-2.5" : "gap-3", cols)}>
          <span />
          <span className="relative h-4">
            {reference?.short && refLeft ? (
              <span className="absolute bottom-0 -translate-x-1/2 rounded-[4px] bg-ink-2 px-1 text-[10.5px] leading-[15px] font-semibold text-surface" style={{ left: refLeft }}>
                {reference.short}
              </span>
            ) : null}
          </span>
          <span className={cn("text-right", dense ? "min-w-[4.25rem]" : "w-24")}>{valueLabel ?? ""}</span>
          {dense && hasAside ? <span className="text-right">{asideLabel ?? ""}</span> : null}
        </div>
      ) : null}
      <div className={dense ? "space-y-0.5" : "space-y-2.5"}>
        {items.map((it, i) => {
          const below = compare && reference && it.value < reference.value;
          return (
            <div key={i} className={cn("grid items-center", dense ? "min-h-[28px] gap-2.5 text-[12.5px]" : "gap-3 text-[13px]", cols)} title={it.title}>
              <div className="min-w-0 truncate text-ink-2">
                {it.label}
                {it.sub && !dense ? <span className="block truncate text-[11.5px] text-ink-3">{it.sub}</span> : null}
              </div>
              <div className={cn("relative rounded-[3px] bg-hover", dense ? "h-2.5" : "h-3")}>
                <div className="h-full rounded-[3px]" style={{ width: `${(it.value / max) * 100}%`, background: it.color ?? (below ? muted : color), maxWidth: "100%" }} />
                {refLeft ? <span aria-hidden className="absolute -top-[5px] -bottom-[5px] w-0 border-l-2 border-ink-2" style={{ left: refLeft }} /> : null}
              </div>
              <span className={cn("num text-right font-semibold text-ink", dense ? "min-w-[4.25rem]" : "w-24")}>{format(it.value)}</span>
              {dense && hasAside ? <span className="num text-right text-[11.5px]">{it.aside}</span> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
