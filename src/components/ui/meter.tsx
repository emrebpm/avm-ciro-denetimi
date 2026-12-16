import { cn } from "@/lib/utils";
import { riskLevel } from "@/domain/risk";

const fill = { kritik: "bg-critical", yuksek: "bg-[#e0662c]", orta: "bg-[#e2a200]", dusuk: "bg-[#9aa3b2]" };

/** Risk olasılığı çubuğu (0-100). Değer ayrıca metin olarak yazılır. */
export function RiskMeter({ value, className }: { value: number; className?: string }) {
  const level = riskLevel(value);
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#e9ecf1]" aria-hidden>
        <div className={cn("h-full rounded-full", fill[level])} style={{ width: `${Math.max(3, Math.min(100, value))}%` }} />
      </div>
      <span className="num w-9 text-right text-[13px] font-medium text-ink">{Math.round(value)}</span>
    </div>
  );
}
