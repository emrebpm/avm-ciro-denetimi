import { cn } from "@/lib/utils";
import { riskLevel } from "@/domain/risk";
import { RISK_COLOR } from "./badge";

/** Risk olasılığı göstergesi (0-100): 10 dilimli ölçek ve sayısal değer. */
export function RiskMeter({ value, className }: { value: number; className?: string }) {
  const level = riskLevel(value);
  const filled = Math.max(value > 0 ? 1 : 0, Math.round(Math.min(100, value) / 10));
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex h-3 items-end gap-[2px]" aria-hidden>
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className="w-[3px] rounded-[1px]" style={{ height: `${6 + i * 0.6}px`, background: i < filled ? RISK_COLOR[level] : "#e1e5e8" }} />
        ))}
      </div>
      <span className="num w-7 text-right text-[13px] font-semibold text-ink">{Math.round(value)}</span>
    </div>
  );
}
