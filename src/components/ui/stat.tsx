import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/format";

/**
 * Gösterge kutucuğu: etiket · değer · (isteğe bağlı) değişim ve açıklama.
 * Değişimin rengi yön × "artış iyi mi" bilgisinden gelir; ok ikonu ile birlikte gösterilir.
 */
export function Stat({
  label,
  value,
  delta,
  deltaLabel,
  upIsGood = true,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  delta?: number | null;
  deltaLabel?: string;
  upIsGood?: boolean;
  hint?: ReactNode;
  icon?: ReactNode;
}) {
  const hasDelta = delta != null && Number.isFinite(delta);
  const good = hasDelta && (delta! >= 0) === upIsGood;
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface px-3.5 py-3 shadow-[var(--shadow-card)] sm:px-4 sm:py-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-ink-3">{label}</p>
        {icon ? <span className="text-ink-3">{icon}</span> : null}
      </div>
      <p className="mt-1.5 text-[20px] font-semibold tracking-[-0.01em] text-ink sm:text-[24px]">{value}</p>
      <div className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2 text-[12.5px]">
        {hasDelta ? (
          <span className={cn("inline-flex items-center gap-0.5 font-medium", good ? "text-good" : "text-critical")}>
            {delta! >= 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
            {formatPercent(delta!, 1, true)}
          </span>
        ) : null}
        {deltaLabel ? <span className="text-ink-3">{deltaLabel}</span> : null}
        {hint ? <span className="text-ink-3">{hint}</span> : null}
      </div>
    </div>
  );
}
