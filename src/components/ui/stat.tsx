import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/format";
import { tx } from "./tx-node";

/**
 * Özet göstergeler: her gösterge ayrı beyaz kart (16 px köşe, 20 px ara). Sütun sayısı ekran genişliğine göre azalır.
 * Değerin puntosu kartın genişliğine göre ayarlanır (kapsayıcı sorgusu): dar kartta taşmaz, genişte 32 px olur.
 */
export function StatGrid({ children, cols = 4, className }: { children: ReactNode; cols?: 2 | 3 | 4 | 5; className?: string }) {
  const grid = {
    2: "grid-cols-1 sm:grid-cols-2",
    3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
    4: "grid-cols-2 lg:grid-cols-4",
    5: "grid-cols-2 lg:grid-cols-5",
  }[cols];
  return <div className={cn("grid gap-3 sm:gap-4 xl:gap-5", grid, className)}>{children}</div>;
}

/**
 * Gösterge kartı: kısa başlık, büyük değer (Manrope, kalın), karşılaştırma ya da hedef satırı.
 * İsteğe bağlı çizgi simge açık petrol zemininde sağ üstte durur. Değişim yönü ▲/▼ ile de yazılır (yalnız renk değil).
 */
export function Stat({
  label,
  value,
  delta,
  deltaLabel,
  upIsGood = true,
  hint,
  tone,
  explain,
  icon,
  className,
}: {
  label: string;
  value: ReactNode;
  delta?: number | null;
  deltaLabel?: string;
  upIsGood?: boolean;
  hint?: ReactNode;
  /** "Bu rakam nasıl hesaplandı?" açıklaması (HowCalc); etiketin yanında gösterilir. */
  explain?: ReactNode;
  /** Çizgi simge (lucide); kartın sağ üstünde açık zemin üzerinde. */
  icon?: ReactNode;
  tone?: "alarm" | "warn";
  className?: string;
}) {
  const hasDelta = delta != null && Number.isFinite(delta);
  const good = hasDelta && (delta! >= 0) === upIsGood;
  return (
    <div className={cn("@container flex min-w-0 flex-col rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)] sm:p-5 xl:p-6", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="flex min-w-0 items-center gap-1 text-[13px] leading-snug font-medium text-ink-3">
          {tx(label)}
          {explain}
        </p>
        {icon ? (
          <span aria-hidden className="-mt-1 -mr-1 hidden size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-50 text-brand-600 @[200px]:inline-flex [&_svg]:size-[18px] [&_svg]:stroke-[1.75]">
            {icon}
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          "kpi-value mt-2 text-[22px] leading-[1.1] font-bold [overflow-wrap:anywhere] @[140px]:text-[26px] @[190px]:text-[32px]",
          tone === "alarm" ? "text-critical" : tone === "warn" ? "text-warn" : "text-ink",
        )}
      >
        {value}
      </p>
      {hasDelta || deltaLabel || hint ? (
        <p className="mt-2 text-[12.5px] leading-snug text-ink-3">
          {hasDelta ? (
            <span className={cn("num mr-1.5 inline-flex items-center rounded-[5px] px-1.5 py-px text-[12px] font-semibold", good ? "bg-good-bg text-good" : "bg-critical-bg text-critical")}>
              {delta! >= 0 ? "▲" : "▼"} {formatPercent(delta!, 1, true)}
            </span>
          ) : null}
          {deltaLabel ? <span>{tx(deltaLabel)}</span> : null}
          {hint ? <span>{deltaLabel ? " · " : null}{tx(hint)}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
