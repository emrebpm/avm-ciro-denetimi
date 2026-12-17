"use client";

import { useRouter } from "next/navigation";
import { useLocale } from "@/lib/i18n/client";
import { LOCALE_COOKIE, writePrefCookie, type Locale } from "@/lib/prefs";
import { cn } from "@/lib/utils";

/** Açılış sayfasının üst çubuğundaki TR / EN seçimi: dil çerezini yazar, sayfa yeni dille çizilir. */
export function LangSwitch() {
  const locale = useLocale();
  const router = useRouter();
  const set = (l: Locale) => {
    if (l === locale) return;
    writePrefCookie(LOCALE_COOKIE, l);
    router.refresh();
  };
  return (
    <div role="group" aria-label={locale === "en" ? "Language" : "Dil"} className="flex items-center text-[12.5px] font-semibold">
      {(["tr", "en"] as const).map((l, i) => (
        <span key={l} className="flex items-center">
          {i ? <span aria-hidden className="mx-1.5 h-3 w-px bg-white/25" /> : null}
          <button
            type="button"
            lang={l}
            onClick={() => set(l)}
            aria-pressed={locale === l}
            className={cn("rounded-[4px] px-1 py-0.5 tracking-[0.04em]", locale === l ? "text-white" : "text-white/50 hover:text-white")}
          >
            {l === "tr" ? "TR" : "EN"}
          </button>
        </span>
      ))}
    </div>
  );
}
