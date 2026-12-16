import { CheckCircle2, CircleDot, FileQuestion, Gavel, MapPin } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { CASE_STATUS_LABELS, CASE_STATUS_ORDER, type CaseStatus } from "@/domain/labels";
import { cn } from "@/lib/utils";

const META: Record<CaseStatus, { tone: Tone; icon: React.ReactNode }> = {
  acik: { tone: "brand", icon: <CircleDot className="size-3.5" aria-hidden /> },
  belge_istendi: { tone: "warn", icon: <FileQuestion className="size-3.5" aria-hidden /> },
  yerinde_denetim: { tone: "serious", icon: <MapPin className="size-3.5" aria-hidden /> },
  karar: { tone: "serious", icon: <Gavel className="size-3.5" aria-hidden /> },
  kapandi: { tone: "neutral", icon: <CheckCircle2 className="size-3.5" aria-hidden /> },
};

export function CaseStatusBadge({ status }: { status: string }) {
  const s = status as CaseStatus;
  return (
    <Badge tone={META[s]?.tone ?? "neutral"} icon={META[s]?.icon}>
      {CASE_STATUS_LABELS[s] ?? status}
    </Badge>
  );
}

/** Vaka aşamaları: tamamlanan adımlar dolu, güncel adım vurgulu. */
export function CaseStepper({ status }: { status: string }) {
  const idx = CASE_STATUS_ORDER.indexOf(status as CaseStatus);
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px]" aria-label="Vaka aşamaları">
      {CASE_STATUS_ORDER.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span
            className={cn(
              "flex size-6 items-center justify-center rounded-full border text-[12px] font-semibold",
              i < idx || status === "kapandi" ? "border-brand-600 bg-brand-600 text-white" : i === idx ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line-strong bg-surface text-ink-3",
            )}
            aria-current={i === idx ? "step" : undefined}
          >
            {i < idx || status === "kapandi" ? "✓" : i + 1}
          </span>
          <span className={cn(i === idx ? "font-semibold text-ink" : "text-ink-3")}>{CASE_STATUS_LABELS[s]}</span>
          {i < CASE_STATUS_ORDER.length - 1 ? <span aria-hidden className="mx-1 h-px w-6 bg-line-strong" /> : null}
        </li>
      ))}
    </ol>
  );
}
