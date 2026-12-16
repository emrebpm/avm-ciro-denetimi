import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/format";

/**
 * Gösterge şeridi: göstergeler ayrı ayrı kartlar yerine tek bir çerçevede, ince çizgilerle ayrılır.
 * Satır dolmasa bile boş hücre gri kalmaz (her hücre yalnız sol ve üst çizgisini çizer).
 */
export function StatGrid({ children, cols = 4, className }: { children: ReactNode; cols?: 2 | 3 | 4; className?: string }) {
  const grid = { 2: "grid-cols-2", 3: "grid-cols-2 md:grid-cols-3", 4: "grid-cols-2 xl:grid-cols-4" }[cols];
  return (
    <div className={cn("overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface", className)}>
      <div className={cn("-mt-px -ml-px grid", grid)}>{children}</div>
    </div>
  );
}

/**
 * Gösterge: etiket · değer · (isteğe bağlı) değişim ve açıklama.
 * Değişimin rengi yön × "artış iyi mi" bilgisinden gelir; yön ayrıca ▲/▼ işaretiyle yazılır.
 */
export function Stat({
  label,
  value,
  delta,
  deltaLabel,
  upIsGood = true,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  delta?: number | null;
  deltaLabel?: string;
  upIsGood?: boolean;
  hint?: ReactNode;
  /** Eski çağrılarla uyum için kabul edilir; göstergelerde ikon kullanılmaz. */
  icon?: ReactNode;
  tone?: "alarm";
}) {
  const hasDelta = delta != null && Number.isFinite(delta);
  const good = hasDelta && (delta! >= 0) === upIsGood;
  return (
    <div className="border-t border-l border-line px-4 pt-3.5 pb-3.5 sm:px-5 sm:pt-4">
      <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-3">
        {tone === "alarm" ? <span aria-hidden className="size-1.5 rounded-full bg-alarm" /> : null}
        {label}
      </p>
      <p className={cn("num mt-1.5 font-display text-[22px] leading-none font-semibold tracking-[-0.025em] sm:text-[28px]", tone === "alarm" ? "text-critical" : "text-ink")}>{value}</p>
      <div className="mt-2 flex min-h-[18px] flex-wrap items-baseline gap-x-1.5 text-[12px] leading-snug">
        {hasDelta ? (
          <span className={cn("num font-semibold", good ? "text-good" : "text-critical")}>
            <span aria-hidden className="mr-0.5 text-[9px]">{delta! >= 0 ? "▲" : "▼"}</span>
            {formatPercent(delta!, 1, true)}
          </span>
        ) : null}
        {deltaLabel ? <span className="text-ink-3">{deltaLabel}</span> : null}
        {hint ? <span className="text-ink-3">{hint}</span> : null}
      </div>
    </div>
  );
}
