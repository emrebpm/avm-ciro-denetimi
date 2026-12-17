import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

const styles = {
  info: "border-brand-100 bg-brand-50 text-ink",
  good: "border-good/40 bg-good-bg text-ink",
  warn: "border-warn/40 bg-warn-bg text-ink",
  critical: "border-critical/40 bg-critical-bg text-ink",
};

/** Bildirim kutusu: açık renkli zemin ve çerçeve, başlık ve kısa metin. */
export function Callout({ tone = "info", title, children, className }: { tone?: keyof typeof styles; title?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === "critical" ? "alert" : undefined} className={cn("rounded-[10px] border px-4 py-3 text-[13px]", styles[tone], className)}>
      {title ? <p className="font-semibold">{tx(title)}</p> : null}
      {children ? <div className="text-ink-2">{children}</div> : null}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      {icon ? <div className="mb-2 text-ink-3 [&_svg]:size-6">{icon}</div> : null}
      <p className="text-[14px] font-semibold text-ink">{tx(title)}</p>
      {children ? <div className="mt-1 max-w-md text-[13px] text-ink-3">{children}</div> : null}
    </div>
  );
}
