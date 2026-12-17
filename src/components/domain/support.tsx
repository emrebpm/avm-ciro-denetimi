import { Badge } from "@/components/ui/badge";
import { tx } from "@/components/ui/tx-node";
import { cn } from "@/lib/utils";
import { Duration } from "./support-duration";
import { PRIORITY_INFO, slaState, STATUS_INFO, ticketCode, type SupportPriority, type SupportStatus } from "@/domain/support";

export function SupportStatusBadge({ status }: { status: string }) {
  const s = STATUS_INFO[status as SupportStatus];
  return <Badge tone={s?.tone ?? "neutral"} title={s?.hint}>{tx(s?.label ?? status)}</Badge>;
}

/** Öncelik: normal ve düşük sade yazı, yüksek ve acil renkli etiket. */
export function PriorityLabel({ priority }: { priority: string }) {
  const p = PRIORITY_INFO[priority as SupportPriority];
  if (!p) return <>{priority}</>;
  if (priority === "acil" || priority === "yuksek") return <Badge tone={p.tone}>{tx(p.label)}</Badge>;
  return <span className="text-ink-2">{tx(p.label)}</span>;
}

export function TicketCode({ id, className }: { id: number; className?: string }) {
  return <span className={cn("code whitespace-nowrap", className)}>{ticketCode(id)}</span>;
}

/** İlk yanıt hedefi: kalan süre, aşım ya da karşılanma; işaret ve metinle (renk tek başına anlam taşımaz). */
export function SlaCell({ t, now }: { t: { due_at: string | null; first_response_at: string | null; status: string; origin: string }; now: Date }) {
  const s = slaState({ dueAt: t.due_at, firstResponseAt: t.first_response_at, status: t.status, origin: t.origin }, now);
  switch (s.state) {
    case "gecikti":
      return (
        <span className="font-medium whitespace-nowrap text-critical">
          <span aria-hidden>■ </span>
          {tx("Aşıldı")} · <Duration minutes={s.minutesLeft ?? 0} />
        </span>
      );
    case "suruyor":
      return (
        <span className={cn("whitespace-nowrap", (s.minutesLeft ?? 0) < 120 ? "font-medium text-warn" : "text-ink-2")}>
          <span aria-hidden>{(s.minutesLeft ?? 0) < 120 ? "▲ " : "○ "}</span>
          <Duration minutes={s.minutesLeft ?? 0} /> {tx("kaldı")}
        </span>
      );
    case "karsilandi":
      return (
        <span className="whitespace-nowrap text-good">
          <span aria-hidden>● </span>
          {tx("Süresinde")}
        </span>
      );
    case "gecikti_karsilandi":
      return (
        <span className="whitespace-nowrap text-ink-2">
          <span aria-hidden>◆ </span>
          {tx("Geç yanıtlandı")}
        </span>
      );
    default:
      return <span className="text-ink-4">—</span>;
  }
}

/** Okunmamış yanıt işareti (nokta + ekran okuyucu metni). */
export function UnreadDot({ label = "Okunmamış yanıt" }: { label?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center" title={label}>
      <span aria-hidden className="size-2 rounded-[2px] bg-brand-500" />
      <span className="sr-only">{tx(label)}</span>
    </span>
  );
}
