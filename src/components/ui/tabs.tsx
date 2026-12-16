import Link from "next/link";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

/** Bağlantı tabanlı sekmeler (durum URL'de tutulur, paylaşılabilir). */
export function LinkTabs({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          role="tab"
          aria-selected={t.key === active}
          className={cn(
            "-mb-px flex items-center gap-1.5 border-b-2 px-2 py-2 text-[14px] whitespace-nowrap",
            t.key === active ? "border-[#fd8c73] font-semibold text-ink" : "border-transparent text-ink-2 hover:border-line-strong",
          )}
        >
          {tx(t.label)}
          {t.count != null ? (
            <span className="num rounded-full bg-[#818b981f] px-1.5 text-[12px] leading-[18px] font-medium text-ink">{t.count}</span>
          ) : null}
        </Link>
      ))}
    </div>
  );
}

/** Segment kontrolü (ör. Günlük / Aylık). */
export function Segmented({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="inline-flex rounded-[6px] border border-line-strong bg-[#eff2f5]">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "true" : undefined}
          className={cn(
            "-m-px rounded-[6px] border px-3 py-[4px] text-[13px]",
            t.key === active ? "border-line-strong bg-surface font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink",
          )}
        >
          {tx(t.label)}
        </Link>
      ))}
    </div>
  );
}
