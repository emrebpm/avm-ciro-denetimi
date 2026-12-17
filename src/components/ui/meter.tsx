import { cn } from "@/lib/utils";
import { riskLevel } from "@/domain/risk";
import { RISK_COLOR, RiskBadge } from "./badge";

/** Risk olasılığı (0-100): sayı ve ince ilerleme çubuğu. */
export function RiskMeter({ value, className }: { value: number; className?: string }) {
  const level = riskLevel(value);
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className="num w-6 text-right text-[13px] font-semibold text-ink">{Math.round(value)}</span>
      <span aria-hidden className="h-[5px] w-10 overflow-hidden rounded-full bg-line">
        <span className="block h-full rounded-full" style={{ width: `${v}%`, background: RISK_COLOR[level] }} />
      </span>
    </div>
  );
}

/**
 * Risk düzeyi öne, puan arkada: puanlar kritik düzeyde 99–100'de yığıldığı için okuyucu önce düzeyi görür,
 * sayı yalnız sıralama ve ayrıntı içindir (üstüne gelince "Risk puanı 97 / 100").
 */
export function RiskLevel({ probability, className, scoreLabel }: { probability: number; className?: string; /** "Risk puanı 97 / 100" (çevrilmiş) */ scoreLabel?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <RiskBadge probability={probability} />
      <span className="num text-[12px] text-ink-3" title={scoreLabel ?? `Risk puanı ${Math.round(probability)} / 100`}>
        {Math.round(probability)}
      </span>
    </span>
  );
}
