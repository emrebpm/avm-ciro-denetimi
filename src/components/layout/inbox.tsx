"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Bell, CheckCircle2, ChevronRight } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type Item = { key: string; count: number; label: string; hint?: string; href: string; tone: "critical" | "warn" | "info" };

const TONE = { critical: "text-critical", warn: "text-warn", info: "text-ink" } as const;

/**
 * Üst çubukta "Bekleyen işler": rolüne göre kullanıcının yapması gereken işler (onay, yanıt, süre).
 * Liste her sayfa geçişinde tazelenir; sayılar küçük sorgulardan gelir, sayfa çizimini bekletmez.
 */
export function InboxButton() {
  const t = useT();
  const pathname = usePathname();
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/bekleyen-isler", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: Item[] }) => live && setItems(Array.isArray(d.items) ? d.items : []))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const total = items?.reduce((a, i) => a + i.count, 0) ?? 0;
  const urgent = items?.some((i) => i.tone === "critical") ?? false;
  const badge = total > 99 ? "99+" : String(total);

  return (
    <div ref={ref} className="relative" data-tour="isler">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={total ? `${t("Bekleyen işler")}: ${total}` : t("Bekleyen işler")}
        title={total ? t("Bekleyen işler: onay, yanıt ya da süre bekleyen {n} iş", { n: total }) : t("Bekleyen işler")}
        className="relative flex size-9 items-center justify-center rounded-[10px] text-ink-3 hover:bg-hover-soft hover:text-ink"
      >
        <Bell className="size-[18px]" strokeWidth={1.8} aria-hidden />
        {total ? (
          <span
            aria-hidden
            className={cn(
              "num absolute top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-[5px] px-1 text-[10.5px] leading-none font-semibold ring-2 ring-surface",
              urgent ? "bg-alarm text-white" : "bg-ink-3 text-white",
            )}
          >
            {badge}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={t("Bekleyen işler")}
          className="absolute top-[calc(100%+6px)] right-0 z-50 w-[340px] max-w-[calc(100vw-24px)] animate-fade rounded-[6px] border border-line bg-surface text-ink shadow-[var(--shadow-pop)]"
        >
          <div className="flex items-baseline justify-between gap-3 border-b border-line px-3.5 py-2.5">
            <p className="text-[13px] font-semibold">{t("Bekleyen işler")}</p>
            <p className="text-[12px] text-ink-3">{total ? t("{n} iş · rolünüze göre", { n: total }) : t("Rolünüze göre")}</p>
          </div>
          {items === null ? (
            <p className="px-3.5 py-4 text-[13px] text-ink-3">{t("Yükleniyor…")}</p>
          ) : items.length === 0 ? (
            <p className="flex items-center gap-2 px-3.5 py-4 text-[13px] text-ink-2">
              <CheckCircle2 className="size-4 text-good" aria-hidden />
              {t("Bekleyen iş yok.")}
            </p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto py-1">
              {items.map((i) => (
                <li key={i.key}>
                  <Link href={i.href} onClick={() => setOpen(false)} className="flex items-center gap-3 px-3.5 py-2 hover:bg-hover-soft">
                    <span className={cn("num w-7 shrink-0 text-right text-[15px] font-semibold", TONE[i.tone])}>{i.count}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] leading-snug">{t(i.label)}</span>
                      {i.hint ? <span className="block text-[12px] text-ink-3">{t(i.hint)}</span> : null}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
