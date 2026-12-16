import type { ReactNode } from "react";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { riskLevel, RISK_LEVEL_LABELS, type RiskLevel } from "@/domain/risk";

export type Tone = "neutral" | "brand" | "good" | "warn" | "serious" | "critical";

const tones: Record<Tone, string> = {
  neutral: "bg-[#eef0f3] text-ink-2",
  brand: "bg-brand-50 text-brand-700",
  good: "bg-good-bg text-good",
  warn: "bg-warn-bg text-warn",
  serious: "bg-serious-bg text-serious",
  critical: "bg-critical-bg text-critical",
};

export function Badge({ tone = "neutral", children, className, icon }: { tone?: Tone; children: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", tones[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

const riskTone: Record<RiskLevel, Tone> = { kritik: "critical", yuksek: "serious", orta: "warn", dusuk: "neutral" };
const riskIcon: Record<RiskLevel, ReactNode> = {
  kritik: <AlertOctagon className="size-3.5" aria-hidden />,
  yuksek: <ShieldAlert className="size-3.5" aria-hidden />,
  orta: <AlertTriangle className="size-3.5" aria-hidden />,
  dusuk: <CheckCircle2 className="size-3.5" aria-hidden />,
};

/** Risk düzeyi: renk tek başına anlam taşımaz, ikon ve etiketle gösterilir. */
export function RiskBadge({ probability }: { probability: number }) {
  const level = riskLevel(probability);
  return (
    <Badge tone={riskTone[level]} icon={riskIcon[level]}>
      {RISK_LEVEL_LABELS[level]}
    </Badge>
  );
}

const certaintyTone = { kesin: "critical", guclu: "serious", zayif: "neutral" } as const;
const certaintyLabel = { kesin: "Kesin", guclu: "Güçlü", zayif: "Zayıf" } as const;

export function CertaintyBadge({ certainty }: { certainty: "kesin" | "guclu" | "zayif" }) {
  return (
    <Badge tone={certaintyTone[certainty]} icon={certainty === "kesin" ? <AlertOctagon className="size-3.5" aria-hidden /> : certainty === "guclu" ? <AlertTriangle className="size-3.5" aria-hidden /> : <Info className="size-3.5" aria-hidden />}>
      {certaintyLabel[certainty]}
    </Badge>
  );
}
