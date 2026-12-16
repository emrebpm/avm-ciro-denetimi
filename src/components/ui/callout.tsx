import type { ReactNode } from "react";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";

const styles = {
  info: { box: "border-brand-200 bg-brand-50 text-brand-900", icon: <Info className="size-4 text-brand-600" aria-hidden /> },
  good: { box: "border-[#bfe5c8] bg-good-bg text-[#0c4a1a]", icon: <CheckCircle2 className="size-4 text-good" aria-hidden /> },
  warn: { box: "border-[#f3d98f] bg-warn-bg text-[#5c3d00]", icon: <AlertTriangle className="size-4 text-warn" aria-hidden /> },
  critical: { box: "border-[#f5c2c2] bg-critical-bg text-[#7a1516]", icon: <AlertOctagon className="size-4 text-critical" aria-hidden /> },
};

export function Callout({ tone = "info", title, children, className }: { tone?: keyof typeof styles; title?: ReactNode; children?: ReactNode; className?: string }) {
  const s = styles[tone];
  return (
    <div role={tone === "critical" ? "alert" : undefined} className={cn("flex gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-[13.5px]", s.box, className)}>
      <span className="mt-0.5 shrink-0">{s.icon}</span>
      <div className="min-w-0 space-y-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="leading-relaxed">{children}</div> : null}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon ? <div className="mb-3 text-ink-3">{icon}</div> : null}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {children ? <div className="mt-1 max-w-md text-[13px] text-ink-3">{children}</div> : null}
    </div>
  );
}
