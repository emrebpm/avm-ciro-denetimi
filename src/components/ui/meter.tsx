import { cn } from "@/lib/utils";
import { riskLevel } from "@/domain/risk";
import { RISK_COLOR } from "./badge";

/** Risk olasılığı (0-100): sayı ve ince ilerleme çubuğu. */
export function RiskMeter({ value, className }: { value: number; className?: string }) {
  const level = riskLevel(value);
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className="num w-6 text-right text-[13px] font-semibold text-ink">{Math.round(value)}</span>
      <span aria-hidden className="h-[5px] w-10 overflow-hidden rounded-full bg-[#d1d9e0]">
        <span className="block h-full rounded-full" style={{ width: `${v}%`, background: RISK_COLOR[level] }} />
      </span>
    </div>
  );
}
