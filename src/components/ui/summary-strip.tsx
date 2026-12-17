import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

export type SummaryItem = {
  label: string;
  value: ReactNode;
  /** Kısa bağlam; dizi verilirse her öğe ayrı satırda (ör. "eşik aşıldı" ve "yıl sonuna devreden" ayrı). */
  hint?: ReactNode | ReactNode[];
  explain?: ReactNode;
  tone?: "alarm" | "warn";
};

/**
 * Dönem özeti şeridi: tek kart içinde ince çizgiyle ayrılmış küçük göstergeler. Sayfanın asıl işi (ör. onaylanacak
 * tutar) büyük kartta dururken özet geri planda kalsın diye değerler gösterge kartından küçük yazılır.
 */
export function SummaryStrip({ title, meta, items, className }: { title: string; meta?: ReactNode; items: SummaryItem[]; className?: string }) {
  const cols = { 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4", 5: "sm:grid-cols-3 xl:grid-cols-5" }[Math.min(Math.max(items.length, 2), 5) as 2 | 3 | 4 | 5];
  return (
    <section className={cn("card overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-line-soft px-4 py-2.5 sm:px-5">
        <h2 className="text-[13px] font-semibold text-ink-2">{tx(title)}</h2>
        {meta ? <p className="min-w-0 text-[12px] text-ink-3">{tx(meta)}</p> : null}
      </div>
      <dl className={cn("grid grid-cols-2 gap-px bg-line-soft", cols)}>
        {items.map((it) => (
          <div key={it.label} className="flex min-w-0 flex-col bg-surface px-4 py-3 sm:px-5">
            <dt className="flex min-w-0 items-center gap-1 text-[12.5px] leading-snug font-medium text-ink-3">
              {tx(it.label)}
              {it.explain}
            </dt>
            <dd className={cn("kpi-value mt-1 text-[20px] leading-tight font-bold [overflow-wrap:anywhere]", it.tone === "alarm" ? "text-critical" : it.tone === "warn" ? "text-warn" : "text-ink")}>{it.value}</dd>
            {it.hint != null && it.hint !== "" ? (
              <dd className="mt-1 text-[12px] leading-snug text-ink-3">
                {(Array.isArray(it.hint) ? it.hint : [it.hint]).filter(Boolean).map((h, i) => (
                  <span key={i} className="block">
                    {tx(h)}
                  </span>
                ))}
              </dd>
            ) : null}
          </div>
        ))}
      </dl>
    </section>
  );
}
