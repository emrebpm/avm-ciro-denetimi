import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "@/components/ui/tx-node";
import { GRADE_LABEL, GRADE_TONE, type Grade, type Scorecard, type Tone } from "@/domain/scorecard";

/**
 * Karne işaretleri. Durum her zaman üç yolla verilir: renk, şekil ve yazı.
 * İyi ●, izlenmeli ▲, ciddi ◆, kritik ■, nötr ○ (renk körlüğünde de ayırt edilir).
 */
// Tema değişkenleri: koyu temada da okunur kalır (globals.css).
export const TONE_COLOR: Record<Tone, string> = { good: "var(--color-good)", neutral: "var(--color-ink-3)", warn: "var(--color-warn)", serious: "var(--color-serious)", critical: "var(--color-critical)" };
const TONE_BG: Record<Tone, string> = { good: "var(--color-good-bg)", neutral: "var(--color-hover-soft)", warn: "var(--color-warn-bg)", serious: "var(--color-serious-bg)", critical: "var(--color-critical-bg)" };
const TONE_SHAPE: Record<Tone, string> = { good: "●", neutral: "○", warn: "▲", serious: "◆", critical: "■" };
export const TONE_LABEL: Record<Tone, string> = { good: "Olağan", neutral: "Bilgi", warn: "İzlenmeli", serious: "Ciddi", critical: "Kritik" };

export function ToneMark({ tone, label, className }: { tone: Tone; label?: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <span aria-hidden className="text-[11px] leading-none" style={{ color: TONE_COLOR[tone] }}>
        {TONE_SHAPE[tone]}
      </span>
      {label === undefined ? <span className="sr-only">{tx(TONE_LABEL[tone])}</span> : label}
    </span>
  );
}

/** Karne notu: harf, renkli çerçeve ve (büyük boyda) açıklama. */
export function GradeBadge({ grade, size = "sm" }: { grade: Grade; size?: "sm" | "lg" }) {
  const tone = GRADE_TONE[grade];
  if (size === "lg") {
    return (
      <span className="inline-flex items-center gap-3">
        <span className="flex size-14 items-center justify-center rounded-[6px] border-2 text-[30px] font-semibold" style={{ borderColor: TONE_COLOR[tone], color: TONE_COLOR[tone], background: TONE_BG[tone] }}>
          {grade}
        </span>
        <span className="text-[14px] font-semibold" style={{ color: TONE_COLOR[tone] }}>
          {tx(GRADE_LABEL[grade])}
        </span>
      </span>
    );
  }
  return (
    <span
      title={GRADE_LABEL[grade]}
      className="inline-flex size-6 items-center justify-center rounded-[4px] border text-[13px] font-semibold"
      style={{ borderColor: TONE_COLOR[tone], color: TONE_COLOR[tone], background: TONE_BG[tone] }}
    >
      {grade}
      <span className="sr-only"> ({tx(GRADE_LABEL[grade])})</span>
    </span>
  );
}

/** Dayanak puanı: sayı ve renkli ince çubuk. */
export function ScoreBar({ score, tone, wide = false }: { score: number; tone: Tone; wide?: boolean }) {
  const v = Math.max(0, Math.min(100, score));
  return (
    <span className="inline-flex items-center gap-2">
      <span className="num w-7 text-right text-[13px] font-semibold text-ink">{Math.round(score)}</span>
      <span aria-hidden className={cn("h-[6px] overflow-hidden rounded-full bg-line", wide ? "w-28" : "w-12")}>
        <span className="block h-full rounded-full" style={{ width: `${v}%`, background: TONE_COLOR[tone] }} />
      </span>
    </span>
  );
}

/** Açık zeminli durum etiketi (uyarı listeleri için). */
export function TonePill({ tone, children, href }: { tone: Tone; children: ReactNode; href?: string }) {
  const body = (
    <span className="inline-flex items-center gap-1.5 max-w-full rounded-[5px] border px-2 text-[12px] leading-[20px] font-medium sm:whitespace-nowrap" style={{ borderColor: `color-mix(in srgb, ${TONE_COLOR[tone]} 22%, transparent)`, background: TONE_BG[tone] }}>
      <span aria-hidden style={{ color: TONE_COLOR[tone] }}>
        {TONE_SHAPE[tone]}
      </span>
      <span className="text-ink">{children}</span>
    </span>
  );
  return href ? (
    <Link href={href} className="hover:underline">
      {body}
    </Link>
  ) : (
    body
  );
}

/** İşaretlerin anlamı (sayfa altında bir kez). */
export function ToneLegend() {
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
      {(["good", "warn", "serious", "critical", "neutral"] as Tone[]).map((t) => (
        <ToneMark key={t} tone={t} label={tx(TONE_LABEL[t])} />
      ))}
    </p>
  );
}

/**
 * Karnenin tek sayfalık özeti: not, dayanak puanları, ayrılma olasılığı ve karar önerileri.
 * Yazdırma görünümü bu bloğu (data-print="karne") A4 sayfaya sığdırır.
 */
export function ScorecardSheet({
  card,
  rank,
  peers,
}: {
  card: Scorecard;
  rank: number;
  peers: number;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[220px_1fr_240px]">
      <div className="rounded-[6px] border border-line p-4">
        <p className="text-[12px] text-ink-3">Karne notu</p>
        <div className="mt-2">
          <GradeBadge grade={card.grade} size="lg" />
        </div>
        <p className="mt-3 text-[13px] text-ink-2">
          Puan <strong className="num text-ink">{Math.round(card.score)}</strong> / 100
        </p>
        <p className="text-[12px] text-ink-3">
          Kategoride {rank}. / {peers}
        </p>
      </div>
      <div className="rounded-[6px] border border-line p-4">
        <p className="text-[12px] text-ink-3">Dayanaklar</p>
        <ul className="mt-2 space-y-3">
          {card.pillars.map((p) => (
            <li key={p.key}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ToneMark tone={p.tone} label={<span className="text-[13px] font-semibold text-ink">{p.label}</span>} />
                <ScoreBar score={p.score} tone={p.tone} wide />
              </div>
              <p className="mt-0.5 text-[12px] text-ink-3">{p.summary}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className="rounded-[6px] border border-line p-4">
        <p className="text-[12px] text-ink-3">Ayrılma olasılığı (12 ay)</p>
        <p className="num mt-1 text-[28px] leading-tight font-semibold" style={{ color: TONE_COLOR[card.churn.tone] }}>
          %{Math.round(card.churn.probability)}
        </p>
        <ToneMark tone={card.churn.tone} label={<span className="text-[12px] text-ink-2">{TONE_LABEL[card.churn.tone]}</span>} />
        <ul className="mt-2 space-y-1 text-[12px] text-ink-3">
          {card.churn.contributions.slice(0, 3).map((c) => (
            <li key={c.label}>
              <span className="font-medium text-ink-2">{c.label}:</span> {c.detail}
            </li>
          ))}
          {card.churn.contributions.length === 0 ? <li>Belirgin bir ayrılma işareti yok</li> : null}
        </ul>
      </div>
    </div>
  );
}
