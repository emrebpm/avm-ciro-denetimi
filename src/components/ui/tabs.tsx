import Link from "next/link";
import { cn } from "@/lib/utils";

/** Bağlantı tabanlı sekmeler (durum URL'de tutulur, paylaşılabilir). */
export function LinkTabs({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <div role="tablist" className="mb-5 flex gap-4 overflow-x-auto border-b border-line">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          role="tab"
          aria-selected={t.key === active}
          className={cn(
            "-mb-px flex items-center gap-1.5 border-b-[1.5px] py-2.5 text-[13px] font-medium whitespace-nowrap transition-colors",
            t.key === active ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink",
          )}
        >
          {t.label}
          {t.count != null ? (
            <span className={cn("num rounded-[4px] px-1 text-[11px] leading-[16px]", t.key === active ? "bg-ink text-white" : "bg-[#eef0f2] text-ink-2")}>{t.count}</span>
          ) : null}
        </Link>
      ))}
    </div>
  );
}

/** Segment kontrolü (ör. Günlük / Aylık). */
export function Segmented({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="inline-flex rounded-[7px] bg-[#eceff1] p-[3px]">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "true" : undefined}
          className={cn(
            "rounded-[5px] px-2.5 py-[3px] text-[12.5px] font-medium transition-colors",
            t.key === active ? "bg-surface text-ink shadow-[0_1px_2px_rgba(14,17,19,0.12),0_0_0_1px_rgba(14,17,19,0.04)]" : "text-ink-3 hover:text-ink",
          )}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
