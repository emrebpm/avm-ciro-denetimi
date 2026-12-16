"use client";

import { useTransition } from "react";
import { Building2 } from "lucide-react";
import { setMallFilter } from "@/server/actions/preferences";

export function MallSwitcher({ malls, value }: { malls: { id: number; name: string }[]; value: string }) {
  const [pending, start] = useTransition();
  if (malls.length < 2) {
    return (
      <span className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
        <Building2 className="size-4 text-ink-3" aria-hidden />
        {malls[0]?.name}
      </span>
    );
  }
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <Building2 className="size-4 text-ink-3" aria-hidden />
      <span className="sr-only">AVM seçimi</span>
      <select
        className="h-8 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 pr-7 text-[13px] font-medium text-ink disabled:opacity-60"
        value={value}
        disabled={pending}
        onChange={(e) => start(() => setMallFilter(e.target.value))}
      >
        <option value="tum">Tüm AVM&apos;ler (portföy)</option>
        {malls.map((m) => (
          <option key={m.id} value={String(m.id)}>
            {m.name}
          </option>
        ))}
      </select>
    </label>
  );
}
