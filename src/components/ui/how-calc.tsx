"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleHelp, X } from "lucide-react";
import { EXPLAIN, type ExplainTopic } from "@/domain/explain/catalog";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export type HowCalcRow = { label: string; value: string; strong?: boolean };

/**
 * "Bu rakam nasıl hesaplandı?" düğmesi: formülü, adımları ve (verildiyse) bu ekrandaki gerçek rakamları
 * küçük bir pencerede gösterir. Gösterge şeritlerinin taşma kırpmasına takılmamak için pencere body'ye çizilir.
 */
export function HowCalc({ topic, rows, note, className }: { topic: ExplainTopic; rows?: HowCalcRow[]; note?: string; className?: string }) {
  const t = useT();
  const entry = EXPLAIN[topic];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  const place = useCallback(() => {
    const b = btn.current?.getBoundingClientRect();
    if (!b) return;
    const w = Math.min(360, window.innerWidth - 16);
    const h = panel.current?.offsetHeight ?? 260;
    const left = Math.max(8, Math.min(b.left - 12, window.innerWidth - w - 8));
    const below = b.bottom + 6;
    const top = below + h > window.innerHeight - 8 && b.top - h - 6 > 8 ? b.top - h - 6 : below;
    setPos({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (setOpen(false), btn.current?.focus());
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (!panel.current?.contains(n) && !btn.current?.contains(n)) setOpen(false);
    };
    const onMove = () => place();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        data-tour="nasil"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={t("Bu rakam nasıl hesaplandı?")}
        className={cn("no-print relative inline-flex size-4 shrink-0 items-center justify-center rounded-full text-ink-3 before:absolute before:-inset-1.5 before:content-[''] hover:text-brand-500", open && "text-brand-500", className)}
      >
        <CircleHelp className="size-3.5" strokeWidth={2} aria-hidden />
        <span className="sr-only">{t("Bu rakam nasıl hesaplandı?")}</span>
      </button>
      {open
        ? createPortal(
            <div
              ref={panel}
              id={id}
              role="dialog"
              aria-label={t(entry.title)}
              style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
              className="fixed z-[60] w-[360px] max-w-[calc(100vw-16px)] animate-fade overflow-hidden rounded-[12px] border border-line bg-surface text-left text-[13px] font-normal text-ink shadow-[var(--shadow-pop)]"
            >
              <div className="flex items-start justify-between gap-2 border-b border-line bg-surface-2 px-3.5 py-2.5">
                <div>
                  <p className="text-[11px] text-ink-3">{t("Nasıl hesaplandı?")}</p>
                  <p className="font-semibold">{t(entry.title)}</p>
                </div>
                <button type="button" onClick={() => setOpen(false)} className="flex size-6 items-center justify-center rounded-[6px] text-ink-3 hover:bg-hover" aria-label={t("Kapat")}>
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
              <div className="space-y-2.5 px-3 py-2.5">
                <p className="code rounded-[4px] border border-line bg-surface-2 px-2 py-1.5 text-[12px] leading-snug">{t(entry.formula)}</p>
                {rows?.length ? (
                  <div>
                    <p className="mb-1 text-[11px] font-semibold text-ink-3">{t("Bu ekrandaki değerlerle")}</p>
                    <dl className="divide-y divide-line rounded-[4px] border border-line">
                      {rows.map((r, i) => (
                        <div key={i} className={cn("flex items-baseline justify-between gap-3 px-2 py-1", r.strong && "bg-surface-2 font-semibold")}>
                          <dt className="text-ink-2">{t(r.label)}</dt>
                          <dd className="num text-right whitespace-nowrap">{r.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : null}
                <ol className="list-decimal space-y-1 pl-4 text-ink-2">
                  {entry.steps.map((s, i) => (
                    <li key={i}>{t(s)}</li>
                  ))}
                </ol>
                {note ? <p className="text-ink-2">{t(note)}</p> : null}
                <p className="border-t border-line pt-2 text-[11.5px] text-ink-3">
                  {t("Kaynak")}: {t(entry.source)}
                </p>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
