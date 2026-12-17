import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";
import { SortableRegion } from "./sortable-region";

/**
 * Yatay kaydırılabilir tablo alanı: klavyeyle odaklanır ve ekran okuyucuya adıyla duyurulur (WCAG 2.1.1, 4.1.2).
 * sortable: başlığa tıklayınca sıralama. sticky: uzun listede alan ekran yüksekliğinde kayar, başlık satırı sabit kalır.
 */
export function TableWrap({ children, className, label = "Tablo", sortable, sticky }: { children: ReactNode; className?: string; label?: string; sortable?: boolean; sticky?: boolean }) {
  if (sortable || sticky)
    return (
      <SortableRegion label={label} sticky={sticky} className={className} enabled={!!sortable}>
        {children}
      </SortableRegion>
    );
  return (
    <div role="region" aria-label={label} tabIndex={0} className={cn("scroll-shadow overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500", className)}>
      {children}
    </div>
  );
}

export function Table({ className, ...props }: ComponentProps<"table">) {
  return <table className={cn("w-full border-collapse text-[13px]", className)} {...props} />;
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-surface-2 text-left", className)} {...props} />;
}

export function TH({ className, numeric, children, ...props }: ComponentProps<"th"> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn("h-[var(--head-h)] border-b border-line-strong px-3 text-[12px] font-semibold whitespace-nowrap text-ink-2 first:pl-4 last:pr-4 [&+th]:border-l [&+th]:border-l-line", numeric && "text-right", className)}
      {...props}
    >
      {tx(children)}
    </th>
  );
}

export function TR({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("border-b border-line last:border-b-0 even:bg-zebra hover:bg-hover-soft", className)} {...props} />;
}

export function TD({ className, numeric, ...props }: ComponentProps<"td"> & { numeric?: boolean }) {
  return <td className={cn("px-3 py-[var(--row-py)] align-middle text-ink first:pl-4 last:pr-4 [&+td]:border-l [&+td]:border-l-line-soft", numeric && "num text-right whitespace-nowrap", className)} {...props} />;
}
