"use client";

import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

export type UploadTab = { key: string; label: string; count?: string | null; locked?: boolean; children: ReactNode };

/**
 * Toplu yükleme sekmeleri (Excel, Z/POS, banka ekstresi). Sekmeler istemcide değişir; seçilen dosya ve kontrol
 * sonucu sekme değişince kaybolmasın diye tüm paneller sayfada kalır, yalnız görünürlük değişir.
 */
export function UploadTabs({ tabs, initial }: { tabs: UploadTab[]; initial: string }) {
  const t = useT();
  const id = useId();
  const [active, setActive] = useState(tabs.some((x) => x.key === initial) ? initial : tabs[0]?.key);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    setActive(next.key);
    document.getElementById(`${id}-tab-${next.key}`)?.focus();
  };
  return (
    <div>
      <div role="tablist" aria-label={t("Yüklenecek veri")} className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
        {tabs.map((x, i) => {
          const on = x.key === active;
          return (
            <button
              key={x.key}
              id={`${id}-tab-${x.key}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`${id}-panel-${x.key}`}
              tabIndex={on ? 0 : -1}
              onClick={() => setActive(x.key)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn(
                "-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 px-2.5 py-2 text-[13.5px] whitespace-nowrap",
                on ? "border-brand-600 font-semibold text-ink" : "border-transparent text-ink-2 hover:border-line-strong hover:text-ink",
              )}
            >
              {t(x.label)}
              {x.count ? <span className="num rounded-[3px] bg-hover px-1.5 text-[12px] leading-[18px] font-medium text-ink">{x.count}</span> : null}
              {x.locked ? <span className="text-[11.5px] font-normal text-ink-3">· {t("bilgi")}</span> : null}
            </button>
          );
        })}
      </div>
      {tabs.map((x) => (
        <div key={x.key} id={`${id}-panel-${x.key}`} role="tabpanel" aria-labelledby={`${id}-tab-${x.key}`} hidden={x.key !== active} className="pt-3">
          {x.children}
        </div>
      ))}
    </div>
  );
}
