"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Play, Square } from "lucide-react";
import type { AiRunStep } from "@/db/schema";
import { AUTO_STATUS, lineText, type AutoStepKey } from "@/domain/wizard/autopilot";
import { runAutoStep, startAutoRun, stopAutoRun } from "@/server/actions/autopilot";
import { buttonClass } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export type RunnerStep = { key: AutoStepKey; title: string; desc: string; note?: string | null };

const MARK_CLASS: Record<AiRunStep["status"], string> = {
  tamam: "border-good text-good",
  uyari: "border-warn text-warn",
  atlandi: "border-line-strong text-ink-3",
  hata: "border-critical text-critical",
};

/**
 * "AI ile yap" koşusunu tarayıcıdan adım adım yürütür: her adım ayrı sunucu çağrısıdır, ilerleme canlı görünür.
 * Bitince koşu sonuç sayfasına geçilir. Yarım koşu (sayfa yenilendi) "Devam et" ile sürdürülür.
 */
export function AutoRunner({ steps, resume, disabled }: { steps: RunnerStep[]; resume?: { runId: number; steps: AiRunStep[] } | null; disabled?: string | null }) {
  const t = useT();
  const router = useRouter();
  const [done, setDone] = useState<AiRunStep[]>(resume?.steps ?? []);
  const [current, setCurrent] = useState<AutoStepKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const stopRef = useRef(false);
  const started = useRef<number | null>(null);

  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setElapsed(Date.now() - (started.current ?? Date.now())), 250);
    return () => clearInterval(id);
  }, [busy]);

  async function go() {
    setBusy(true);
    setError(null);
    stopRef.current = false;
    setStopping(false);
    started.current = Date.now();
    try {
      const s = await startAutoRun();
      if (s.error || !s.runId) throw new Error(s.error ?? "Koşu başlatılamadı");
      const runId = s.runId;
      setDone(s.steps ?? []);
      let next = s.next ?? null;
      while (next) {
        if (stopRef.current) {
          await stopAutoRun(runId);
          router.push(`/sihirbaz/otomatik?kosu=${runId}`);
          return;
        }
        setCurrent(next);
        const r = await runAutoStep(runId, next);
        if (r.error) throw new Error(r.error);
        setDone(r.steps ?? []);
        next = r.next ?? null;
      }
      setCurrent(null);
      router.push(`/sihirbaz/otomatik?kosu=${runId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCurrent(null);
      setBusy(false);
    }
  }

  const byKey = new Map(done.map((s) => [s.key, s]));
  const finished = done.length;
  const pct = Math.round((finished / steps.length) * 100);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        {busy ? (
          <button type="button" onClick={() => {
              stopRef.current = true;
              setStopping(true);
            }}
            className={buttonClass("secondary", "md")}
            disabled={stopping}
          >
            <Square aria-hidden />
            {stopping ? t("Bu adımdan sonra durur") : t("Durdur")}
          </button>
        ) : (
          <button type="button" onClick={go} disabled={!!disabled} className={buttonClass("primary", "md")}>
            <Play aria-hidden />
            {resume ? t("Koşuya devam et") : finished ? t("Yeniden başlat") : t("AI ile başlat")}
          </button>
        )}
        <div className="min-w-48 flex-1">
          <div className="flex items-baseline justify-between text-[12.5px] text-ink-3">
            <span aria-live="polite">
              {busy && current ? t("Çalışıyor: {adim}", { adim: t(steps.find((s) => s.key === current)?.title ?? "") }) : disabled ? t(disabled) : t("{n} / {m} adım", { n: finished, m: steps.length })}
            </span>
            {busy ? <span className="num">{t("{s} sn", { s: (elapsed / 1000).toFixed(0) })}</span> : null}
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-[2px] bg-hover" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={finished} aria-label={t("İlerleme")}>
            <div className="h-full bg-action transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>
      {error ? (
        <p role="alert" className="border-b border-line bg-critical-bg px-4 py-2 text-[13px] text-critical">
          {t(error)}
        </p>
      ) : null}
      <ol className="divide-y divide-line">
        {steps.map((s, i) => {
          const r = byKey.get(s.key);
          const running = current === s.key;
          const meta = r ? AUTO_STATUS[r.status] : null;
          return (
            <li key={s.key} className={cn("grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 px-4 py-2.5", running && "bg-hover-soft")}>
              <span
                className={cn(
                  "num mt-px inline-flex size-6 items-center justify-center rounded-[3px] border text-[12px] font-semibold",
                  r ? MARK_CLASS[r.status] : running ? "border-action text-action" : "border-line-strong text-ink-3",
                )}
                aria-label={meta ? t(meta.label) : running ? t("Çalışıyor") : t("Sırada")}
              >
                {running ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : meta ? meta.mark : i + 1}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[13.5px] font-semibold text-ink">{t(s.title)}</span>
                  {r ? <span className="num text-[12px] text-ink-3">{t("{s} sn", { s: (r.ms / 1000).toFixed(1) })}</span> : null}
                  {r?.href ? (
                    <Link href={r.href} className="text-[12.5px] font-medium text-brand-500 hover:underline">
                      {t("Ekranı aç")}
                    </Link>
                  ) : null}
                </div>
                {r ? (
                  <ul className="mt-0.5 space-y-0.5 text-[12.5px] text-ink-2">
                    {r.lines.map((l, j) => (
                      <li key={j}>{lineText(t, l)}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12.5px] text-ink-3">
                    {t(s.desc)}
                    {s.note ? <span className="text-ink-3"> · {t(s.note)}</span> : null}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
