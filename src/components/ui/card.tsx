import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

/** Panel: ince çerçeve, gri başlık çubuğu. */
export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("rounded-[var(--radius-card)] border border-line bg-surface", className)}>
      {children}
    </section>
  );
}

/** Panel başlığı: başlık ve (varsa) kısa bağlam aynı satırda, eylemler sağda. */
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
    <div className={cn("flex min-h-[41px] flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-t-[calc(var(--radius-card)-1px)] border-b border-line bg-surface-2 px-4 py-2", className)}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <h2 className="text-[14px] font-semibold text-ink">{tx(title)}</h2>
        {description ? <span className="text-[12px] text-ink-3">{tx(description)}</span> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("px-4 py-3", className)}>{children}</div>;
}
