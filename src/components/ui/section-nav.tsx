"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export type SectionLink = { id: string; label: string; count?: number | null };

/**
 * Uzun ayrıntı sayfasında bölüm çubuğu (SAP Fiori nesne sayfasındaki gibi): üst çubuğun altında sabit kalır,
 * bölüme atlar ve kaydırdıkça bulunulan bölümü işaretler. Bölümler sayfada aynı id ile işaretlenir.
 */
export function SectionNav({ items }: { items: SectionLink[] }) {
  const t = useT();
  const [active, setActive] = useState(items[0]?.id ?? "");
  const key = items.map((i) => i.id).join("|");

  useEffect(() => {
    const ids = key.split("|");
    const onScroll = () => {
      const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
      if (!els.length) return;
      // Etkin bölüm: üst kenarı sabit çubukların altına gelmiş son bölüm; sayfa sonunda son bölüm.
      let cur = els[0].id;
      for (const el of els) if (el.getBoundingClientRect().top <= 140) cur = el.id;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = els[els.length - 1].id;
      setActive(cur);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [key]);

  return (
    <nav data-section-nav aria-label={t("Sayfa bölümleri")} className="no-print sticky top-[76px] z-20 mb-4 rounded-[12px] border border-line bg-surface px-4 shadow-[var(--shadow-card)] sm:top-[80px] sm:px-5 xl:top-[84px]">
      <ul className="flex gap-6 overflow-x-auto">
        {items.map((i) => (
          <li key={i.id} className="shrink-0">
            <a
              href={`#${i.id}`}
              onClick={() => setActive(i.id)}
              aria-current={active === i.id ? "location" : undefined}
              className={cn(
                "flex h-10 items-center gap-1.5 border-b-2 text-[13px] whitespace-nowrap",
                active === i.id ? "border-brand-500 font-semibold text-ink" : "border-transparent text-ink-2 hover:border-line-strong hover:text-ink",
              )}
            >
              {t(i.label)}
              {i.count != null ? <span className="num rounded-[5px] bg-hover px-1 text-[11.5px] font-medium text-ink-3">{i.count}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
