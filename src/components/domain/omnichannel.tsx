import { formatTLCompact } from "@/lib/format";
import { CHANNEL_INFO, type ChannelLine } from "@/domain/omnichannel";
import type { Tone } from "@/domain/scorecard";
import { ToneMark } from "./scorecard";

export const CHANNEL_STATUS_TONE: Record<ChannelLine["status"], Tone> = { uyumlu: "good", eksik: "critical", fazla: "serious", bilgi: "neutral" };
export const CHANNEL_STATUS_LABEL: Record<ChannelLine["status"], string> = { uyumlu: "Uyumlu", eksik: "Eksik beyan", fazla: "Fazla beyan", bilgi: "Ciroya dahil değil" };

/** Kanal satırları: işaret (uyumlu ●, eksik ■, fazla ◆, dahil değil ○), kanal adı ve tutar. */
export function ChannelChips({ r }: { r: { rec: { lines: ChannelLine[] } } }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
      {r.rec.lines.map((l) => (
        <ToneMark
          key={`${l.channel}-${l.source}`}
          tone={CHANNEL_STATUS_TONE[l.status]}
          label={
            <span className="text-ink-2" title={CHANNEL_STATUS_LABEL[l.status]}>
              {CHANNEL_INFO[l.channel].short} <span className="num">{formatTLCompact(l.net)}</span>
            </span>
          }
        />
      ))}
    </span>
  );
}
