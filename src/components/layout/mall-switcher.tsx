"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { setMallFilter } from "@/server/actions/preferences";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

type Mall = { id: number; name: string; city: string | null };

/** AVM seçici: portföy ya da tek AVM. Seçim çerez olarak saklanır. Üst çubukta koyu, çekmecede açık görünür. */
export function MallSwitcher({ malls, value, variant = "panel" }: { malls: Mall[]; value: string; variant?: "header" | "panel" }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const current = malls.find((m) => String(m.id) === value);
  const options = [{ value: "tum", label: t("Tüm AVM'ler"), sub: t("Portföy · {n} AVM", { n: malls.length }) }, ...malls.map((m) => ({ value: String(m.id), label: m.name, sub: m.city ?? "" }))];

  if (malls.length < 2) {
    return variant === "header" ? (
      <span className="truncate text-[14px] font-semibold">{malls[0]?.name}</span>
    ) : (
      <div>
        <p className="truncate text-[14px] font-semibold text-ink">{malls[0]?.name}</p>
        <p className="truncate text-[12px] text-ink-3">{malls[0]?.city}</p>
      </div>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        disabled={pending}
        className={cn(
          "flex items-center gap-1.5 rounded-[6px] text-left disabled:opacity-60",
          variant === "header" ? "h-8 px-2 text-[14px] font-semibold text-white hover:bg-white/10" : "h-8 w-full border border-line-strong bg-surface-2 px-2 text-[14px] text-ink hover:bg-hover",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{current?.name ?? t("Tüm AVM'ler")}</span>
        {!current ? <span className={cn("num text-[12px] font-normal", variant === "header" ? "text-nav-ink" : "text-ink-3")}>{t("{n} AVM", { n: malls.length })}</span> : null}
        <ChevronsUpDown className={cn("size-3.5 shrink-0", variant === "header" ? "text-nav-ink" : "text-ink-3")} aria-hidden />
        <span className="sr-only">{t("AVM seçimini değiştir")}</span>
      </button>
      {open ? (
        <ul role="listbox" aria-label={t("AVM seçimi")} className={cn("absolute top-full z-40 mt-1 rounded-[6px] bg-surface p-1 text-ink shadow-[var(--shadow-pop)]", variant === "header" ? "left-0 w-64" : "inset-x-0")}>
          {options.map((o) => (
            <li key={o.value}>
              <button
                type="button"
                role="option"
                aria-selected={o.value === value}
                onClick={() => {
                  setOpen(false);
                  if (o.value !== value) start(() => setMallFilter(o.value));
                }}
                className={cn("flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left hover:bg-[#818b9814]", o.value === value && "bg-[#818b981f]")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-ink">{o.label}</span>
                  <span className="block truncate text-[12px] text-ink-3">{o.sub}</span>
                </span>
                {o.value === value ? <Check className="size-3.5 text-ink" aria-hidden /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
