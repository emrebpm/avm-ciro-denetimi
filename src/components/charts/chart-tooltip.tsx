"use client";

import type { ReactNode } from "react";

export type TooltipRow = { color?: string; label: string; value: ReactNode; shape?: "line" | "dot" | "band" };

export function TooltipBox({ title, rows }: { title: ReactNode; rows: TooltipRow[] }) {
  return (
    <div className="min-w-44 rounded-[8px] border border-line bg-surface px-3 py-2 text-[12.5px] shadow-[var(--shadow-pop)]">
      <p className="mb-1 font-semibold text-ink">{title}</p>
      <ul className="space-y-0.5">
        {rows.map((r, i) => (
          <li key={i} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-ink-2">
              {r.color ? <Key color={r.color} shape={r.shape} /> : null}
              {r.label}
            </span>
            <span className="num font-medium text-ink">{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Key({ color, shape = "line" }: { color: string; shape?: "line" | "dot" | "band" }) {
  if (shape === "dot") return <span aria-hidden className="inline-block size-2.5 rounded-full" style={{ background: color }} />;
  if (shape === "band") return <span aria-hidden className="inline-block h-2.5 w-3.5 rounded-[2px]" style={{ background: color }} />;
  return <span aria-hidden className="inline-block h-[3px] w-3.5 rounded-full" style={{ background: color }} />;
}

export function Legend({ items }: { items: { label: string; color: string; shape?: "line" | "dot" | "band" }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <Key color={i.color} shape={i.shape} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
