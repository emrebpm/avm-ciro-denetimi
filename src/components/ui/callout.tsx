import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const styles = {
  info: { box: "border-line bg-surface-2 text-ink-2", bar: "bg-ink-3" },
  good: { box: "border-[#cfe7da] bg-good-bg/60 text-[#0b4a2f]", bar: "bg-good" },
  warn: { box: "border-[#f1e0ab] bg-warn-bg/60 text-[#5a3e00]", bar: "bg-[#d39a05]" },
  critical: { box: "border-[#f7cbc6] bg-critical-bg/60 text-[#7a140c]", bar: "bg-alarm" },
};

/** Bilgi kutusu: solda ince renk şeridi, başlık ve kısa metin. */
export function Callout({ tone = "info", title, children, className }: { tone?: keyof typeof styles; title?: ReactNode; children?: ReactNode; className?: string }) {
  const s = styles[tone];
  return (
    <div role={tone === "critical" ? "alert" : undefined} className={cn("relative overflow-hidden rounded-[8px] border py-2.5 pr-4 pl-4 text-[13px]", s.box, className)}>
      <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[3px]", s.bar)} />
      <div className="min-w-0 space-y-0.5">
        {title ? <p className="font-semibold text-ink">{title}</p> : null}
        {children ? <div className="leading-relaxed">{children}</div> : null}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon ? <div className="mb-3 flex size-9 items-center justify-center rounded-[8px] border border-line bg-surface-2 text-ink-3 [&_svg]:size-4">{icon}</div> : null}
      <p className="text-[13.5px] font-semibold text-ink">{title}</p>
      {children ? <div className="mt-1 max-w-md text-[12.5px] text-ink-3">{children}</div> : null}
    </div>
  );
}
