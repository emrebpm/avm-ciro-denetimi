import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

/** Kart: buz grisi zeminden saç teli çizgi ve çok hafif gölgeyle ayrılan beyaz yüzey (16 px köşe). */
export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("card rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]", className)}>
      {children}
    </section>
  );
}

/**
 * Kart başlığı: Manrope 18 px başlık, altında ya da yanında kısa bağlam, eylemler sağda.
 * Süs çizgisi yok; başlığı içerikten ayıran şey punto ve boşluktur. Altındaki ince çizgi tablo ya da listeye geçişi gösterir.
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
    <div className={cn("flex min-h-[52px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-line-soft px-4 pt-3.5 pb-3 sm:px-5", className)}>
      <div className="min-w-0">
        <h2 className="text-[17px] leading-snug font-semibold text-ink sm:text-[18px]">{tx(title)}</h2>
        {description ? <div className="mt-0.5 text-[13px] leading-snug text-ink-3">{tx(description)}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("px-4 py-4 sm:px-5", className)}>{children}</div>;
}
