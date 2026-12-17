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
            "-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-2.5 text-[14px] whitespace-nowrap transition-colors duration-100",
            t.key === active ? "border-brand-500 font-semibold text-ink" : "border-transparent text-ink-3 hover:border-line-strong hover:text-ink",
          )}
        >
          {tx(t.label)}
          {t.count != null ? (
            <span className={cn("num rounded-[5px] px-1.5 text-[12px] leading-[18px] font-semibold", t.key === active ? "bg-brand-50 text-brand-700" : "bg-hover text-ink-2")}>{t.count}</span>
          ) : null}
        </Link>
      ))}
    </div>
  );
}

/** Segment kontrolü (ör. Günlük / Aylık). */
export function Segmented({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="inline-flex rounded-[8px] border border-line bg-surface-2 p-0.5">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "true" : undefined}
          className={cn(
            "rounded-[6px] px-2.5 py-[3px] text-[12.5px] whitespace-nowrap transition-colors duration-100",
            t.key === active ? "bg-surface font-semibold text-ink shadow-[0_1px_2px_rgba(15,27,51,0.1)]" : "text-ink-3 hover:text-ink",
          )}
        >
          {tx(t.label)}
        </Link>
      ))}
    </div>
  );
}
