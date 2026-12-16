import Link from "next/link";
import { cn } from "@/lib/utils";

/** Bağlantı tabanlı sekmeler (durum URL'de tutulur, paylaşılabilir). */
export function LinkTabs({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          role="tab"
          aria-selected={t.key === active}
          className={cn(
            "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
            t.key === active ? "border-brand-600 text-ink" : "border-transparent text-ink-3 hover:text-ink",
          )}
        >
          {t.label}
          {t.count != null ? <span className="rounded-full bg-[#eef0f3] px-1.5 text-[11px] text-ink-2">{t.count}</span> : null}
        </Link>
      ))}
    </div>
  );
}

/** Segment kontrolü (ör. Günlük / Aylık). */
export function Segmented({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="inline-flex rounded-[var(--radius-control)] border border-line-strong bg-surface p-0.5">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "true" : undefined}
          className={cn(
            "rounded-[6px] px-2.5 py-1 text-[13px] font-medium",
            t.key === active ? "bg-brand-600 text-white" : "text-ink-2 hover:bg-surface-2",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
