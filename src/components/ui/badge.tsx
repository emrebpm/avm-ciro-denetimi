import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { riskLevel, RISK_LEVEL_LABELS, type RiskLevel } from "@/domain/risk";

export type Tone = "neutral" | "brand" | "good" | "warn" | "serious" | "critical";

const tones: Record<Tone, string> = {
  neutral: "bg-[#eef0f2] text-ink-2 ring-[#e0e4e8]",
  brand: "bg-surface text-ink ring-line-strong",
  good: "bg-good-bg text-good ring-[#cfe7da]",
  warn: "bg-warn-bg text-warn ring-[#f1e0ab]",
  serious: "bg-serious-bg text-serious ring-[#f6d3bd]",
  critical: "bg-critical-bg text-critical ring-[#f7cbc6]",
};

/** Küçük durum etiketi. İkon verilirse yalnız boyutu küçültülerek gösterilir. */
export function Badge({ tone = "neutral", children, className, icon }: { tone?: Tone; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[5px] px-1.5 py-[2px] text-[11.5px] leading-[16px] font-medium whitespace-nowrap ring-1 ring-inset [&_svg]:size-3",
        tones[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export const RISK_COLOR: Record<RiskLevel, string> = { kritik: "#d42215", yuksek: "#e2611b", orta: "#d39a05", dusuk: "#aab3bb" };

/** Risk düzeyi: renkli nokta ve etiket. Kritik düzey alarm rengiyle dolu gösterilir. */
export function RiskBadge({ probability }: { probability: number }) {
  const level = riskLevel(probability);
  if (level === "kritik") {
    return (
      <span className="inline-flex items-center gap-1 rounded-[5px] bg-alarm px-1.5 py-[2px] text-[11.5px] leading-[16px] font-semibold whitespace-nowrap text-white">
        {RISK_LEVEL_LABELS[level]}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-[5px] bg-surface px-1.5 py-[2px] text-[11.5px] leading-[16px] font-medium whitespace-nowrap text-ink-2 ring-1 ring-line ring-inset">
      <span aria-hidden className="size-[7px] rounded-full" style={{ background: RISK_COLOR[level] }} />
      {RISK_LEVEL_LABELS[level]}
    </span>
  );
}

const certaintyLabel = { kesin: "Kesin", guclu: "Güçlü", zayif: "Zayıf" } as const;
const certaintyStyle = {
  kesin: "text-critical ring-[#f2b8b2] bg-critical-bg",
  guclu: "text-serious ring-[#f3cdb5] bg-serious-bg",
  zayif: "text-ink-3 ring-line bg-surface",
} as const;

/** Bulgunun kesinliği: belgeye dayalı (kesin), istatistiksel güçlü veya zayıf. */
export function CertaintyBadge({ certainty }: { certainty: "kesin" | "guclu" | "zayif" }) {
  return (
    <span className={cn("inline-flex w-[46px] shrink-0 justify-center rounded-[4px] py-px text-[10.5px] leading-[15px] font-semibold tracking-[0.01em] ring-1 ring-inset", certaintyStyle[certainty])}>
      {certaintyLabel[certainty]}
    </span>
  );
}
