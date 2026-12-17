import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/format";
import { tx } from "./tx-node";

/** Özet göstergeler: tek çerçevede, ince çizgilerle ayrılmış hücreler. */
export function StatGrid({ children, cols = 4, className }: { children: ReactNode; cols?: 2 | 3 | 4 | 5; className?: string }) {
  const grid = { 2: "grid-cols-2", 3: "grid-cols-2 md:grid-cols-3", 4: "grid-cols-2 xl:grid-cols-4", 5: "grid-cols-2 md:grid-cols-3 xl:grid-cols-5" }[cols];
  return (
    <div className={cn("overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", className)}>
      <div className={cn("-mt-px -ml-px grid", grid)}>{children}</div>
    </div>
  );
}

/** Gösterge: etiket, değer ve isteğe bağlı değişim. Değişim yönü ▲/▼ ile de yazılır. */
export function Stat({
  label,
  value,
  delta,
  deltaLabel,
  upIsGood = true,
  hint,
  tone,
  explain,
}: {
  label: string;
  value: ReactNode;
  delta?: number | null;
  deltaLabel?: string;
  upIsGood?: boolean;
  hint?: ReactNode;
  /** "Bu rakam nasıl hesaplandı?" açıklaması (HowCalc); etiketin yanında gösterilir. */
  explain?: ReactNode;
  /** Eski çağrılarla uyum için kabul edilir; göstergelerde ikon kullanılmaz. */
  icon?: ReactNode;
  tone?: "alarm" | "warn";
}) {
  const hasDelta = delta != null && Number.isFinite(delta);
  const good = hasDelta && (delta! >= 0) === upIsGood;
  return (
    <div className="border-t border-l border-line px-4 py-3">
      <p className="flex items-center gap-1 text-[12px] text-ink-3">
        {tx(label)}
        {explain}
      </p>
      <p className={cn("num mt-0.5 text-[22px] leading-tight font-semibold", tone === "alarm" ? "text-critical" : tone === "warn" ? "text-warn" : "text-ink")}>{value}</p>
      {hasDelta || deltaLabel || hint ? (
        <p className="mt-0.5 text-[12px] leading-snug text-ink-3">
          {hasDelta ? (
            <span className={cn("num mr-1 font-medium", good ? "text-good" : "text-critical")}>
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
