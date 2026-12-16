"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { cn } from "@/lib/utils";

/**
 * URL parametresini değiştiren seçim kutusu. Filtre durumu URL'de tutulur;
 * bağlantı paylaşılabilir ve tarayıcı geri tuşu beklendiği gibi çalışır.
 */
export function ParamSelect({
  name,
  value,
  options,
  label,
  reset = [],
  className,
}: {
  name: string;
  value: string;
  options: { value: string; label: string }[];
  label: string;
  /** Bu filtre değişince sıfırlanacak diğer parametreler (ör. sayfa). */
  reset?: string[];
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <label className={cn("flex items-center gap-2 text-[12.5px] text-ink-3", className)}>
      <span className="whitespace-nowrap">{label}</span>
      <select
        className="h-8 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2.5 text-[13px] font-medium text-ink shadow-[0_1px_1px_rgba(14,17,19,0.03)] hover:border-[#b9c1c8] focus:border-ink focus:ring-[3px] focus:ring-ink/[0.07] focus:outline-none disabled:opacity-60"
        value={value}
        disabled={pending}
        onChange={(e) => {
          const next = new URLSearchParams(sp.toString());
          if (e.target.value) next.set(name, e.target.value);
          else next.delete(name);
          for (const r of reset) next.delete(r);
          start(() => router.push(`${pathname}?${next.toString()}`));
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Filtre çubuğu: tüm filtreler grafiklerin/tabloların üstünde tek satırda. */
export function FilterBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mb-4 flex flex-wrap items-center gap-x-5 gap-y-2", className)}>{children}</div>;
}
