"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { setMallFilter } from "@/server/actions/preferences";
import { cn } from "@/lib/utils";

type Mall = { id: number; name: string; city: string | null };

/** Kenar çubuğundaki AVM seçici: portföy ya da tek AVM. Seçim çerez olarak saklanır. */
export function MallSwitcher({ malls, value }: { malls: Mall[]; value: string }) {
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
  const options = [{ value: "tum", label: "Tüm AVM'ler", sub: `Portföy · ${malls.length} AVM` }, ...malls.map((m) => ({ value: String(m.id), label: m.name, sub: m.city ?? "" }))];

  if (malls.length < 2) {
    return (
      <div className="rounded-[8px] border border-line-strong/70 bg-surface px-2.5 py-2">
        <p className="truncate text-[13px] font-medium text-ink">{malls[0]?.name}</p>
        <p className="truncate text-[11.5px] text-ink-3">{malls[0]?.city}</p>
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
        className="flex w-full items-center gap-2.5 rounded-[8px] border border-line-strong/70 bg-surface px-2.5 py-2 text-left shadow-[0_1px_1px_rgba(14,17,19,0.04)] transition-colors hover:border-line-strong disabled:opacity-60"
      >
        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-[#eef0f2] font-display text-[11px] font-bold text-ink-2">
          {current ? current.name.slice(0, 2).toLocaleUpperCase("tr") : malls.length}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-ink">{current?.name ?? "Tüm AVM'ler"}</span>
          <span className="block truncate text-[11.5px] text-ink-3">{current ? current.city : `Portföy · ${malls.length} AVM`}</span>
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-ink-3" aria-hidden />
        <span className="sr-only">AVM seçimini değiştir</span>
      </button>
      {open ? (
        <ul role="listbox" aria-label="AVM seçimi" className="absolute inset-x-0 top-full z-40 mt-1 animate-fade rounded-[8px] bg-surface p-1 shadow-[var(--shadow-pop)]">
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
                className={cn("flex w-full items-center gap-2 rounded-[5px] px-2 py-1.5 text-left hover:bg-[#f1f3f5]", o.value === value && "bg-[#f1f3f5]")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{o.label}</span>
                  <span className="block truncate text-[11.5px] text-ink-3">{o.sub}</span>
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
