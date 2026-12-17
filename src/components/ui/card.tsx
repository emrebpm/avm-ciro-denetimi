import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

/** Panel: ince çerçeve ve hafif gölgeyle gri zeminden ayrılan beyaz yüzey. */
export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", className)}>
      {children}
    </section>
  );
}

/**
 * Panel başlığı: solda lacivert bölüm çizgisiyle başlık, yanında kısa bağlam, eylemler sağda.
 * Beyaz zemin, altında çizgi; içteki tablo başlığı (gri) ile karışmaz.
 */
export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-t-[calc(var(--radius-card)-1px)] border-b border-line bg-surface px-4 py-2", className)}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <h2 className="relative pl-2.5 text-[14.5px] font-semibold text-ink before:absolute before:top-[0.2em] before:bottom-[0.2em] before:left-0 before:w-[3px] before:rounded-[1px] before:bg-brand-600">{tx(title)}</h2>
        {description ? <span className="text-[12px] text-ink-3">{tx(description)}</span> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("px-4 py-3", className)}>{children}</div>;
}
