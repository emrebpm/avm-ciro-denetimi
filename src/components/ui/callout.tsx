import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

const styles = {
  info: "border-[#54aeff66] bg-[#ddf4ff] text-ink",
  good: "border-[#4ac26b66] bg-[#dafbe1] text-ink",
  warn: "border-[#d4a72c66] bg-[#fff8c5] text-ink",
  critical: "border-[#ff818266] bg-[#ffebe9] text-ink",
};

/** Bildirim kutusu: açık renkli zemin ve çerçeve, başlık ve kısa metin. */
export function Callout({ tone = "info", title, children, className }: { tone?: keyof typeof styles; title?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div role={tone === "critical" ? "alert" : undefined} className={cn("rounded-[6px] border px-4 py-3 text-[13px]", styles[tone], className)}>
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
