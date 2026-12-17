import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";
import { riskLevel, RISK_LEVEL_LABELS, type RiskLevel } from "@/domain/risk";

export type Tone = "neutral" | "brand" | "good" | "warn" | "serious" | "critical";

const tones: Record<Tone, string> = {
  neutral: "border-line bg-surface-2 text-ink-2",
  brand: "border-brand-100 bg-brand-50 text-brand-700",
  good: "border-good/20 bg-good-bg text-good",
  warn: "border-warn/20 bg-warn-bg text-warn",
  serious: "border-serious/20 bg-serious-bg text-serious",
  critical: "border-critical/20 bg-critical-bg text-critical",
};

/** Durum etiketi: açık renkli zemin, aynı renkte yazı ve saç teli çerçeve; köşeli (hap biçimi değil). (İkon parametresi eski çağrılar için kabul edilir, gösterilmez.) */
export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string; icon?: ReactNode }) {
  return <span title={title} className={cn("inline-flex items-center rounded-[5px] border px-[7px] text-[12px] leading-[18px] font-semibold whitespace-nowrap", tones[tone], className)}>{children}</span>;
}

/** Risk düzeyi dolguları (çubuk, nokta, şerit): sabit dört renk, açık ve koyu temada globals.css'teki --color-risk-*. */
export const RISK_COLOR: Record<RiskLevel, string> = { kritik: "var(--color-risk-kritik)", yuksek: "var(--color-risk-yuksek)", orta: "var(--color-risk-orta)", dusuk: "var(--color-risk-dusuk)" };
const RISK_TONE: Record<RiskLevel, Tone> = { kritik: "critical", yuksek: "serious", orta: "warn", dusuk: "neutral" };

/** Risk düzeyi etiketi. Kritik düzey dolu kırmızı gösterilir. */
export function RiskBadge({ probability }: { probability: number }) {
  const level = riskLevel(probability);
  if (level === "kritik") {
    return <span className="inline-flex items-center rounded-[5px] border border-risk-kritik bg-risk-kritik px-[7px] text-[12px] leading-[18px] font-semibold whitespace-nowrap text-white">{tx(RISK_LEVEL_LABELS[level])}</span>;
  }
  return <Badge tone={RISK_TONE[level]}>{tx(RISK_LEVEL_LABELS[level])}</Badge>;
}

const certaintyLabel = { kesin: "Kesin", guclu: "Güçlü", zayif: "Zayıf" } as const;
const certaintyTone: Record<keyof typeof certaintyLabel, Tone> = { kesin: "critical", guclu: "serious", zayif: "neutral" };

/** Bulgunun kesinliği: belgeye dayalı (kesin), istatistiksel güçlü veya zayıf. */
export function CertaintyBadge({ certainty }: { certainty: "kesin" | "guclu" | "zayif" }) {
  return (
    <Badge tone={certaintyTone[certainty]} className="w-[52px] shrink-0 justify-center px-0">
      {tx(certaintyLabel[certainty])}
    </Badge>
  );
}
