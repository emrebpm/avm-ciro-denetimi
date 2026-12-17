"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { useT } from "@/lib/i18n/client";

/** "g" ve ardından bu harf: sayfaya git. Yalnız kullanıcının menüsünde olan sayfalar etkindir. */
export const NAV_KEYS: Record<string, string> = {
  "/panel": "g",
  "/denetim": "d",
  "/vakalar": "v",
  "/magazalar": "m",
  "/kiraci-karnesi": "k",
  "/asistan": "a",
  "/beyanlar": "b",
  "/veri-yukleme": "y",
  "/raporlar": "r",
  "/ciro-kirasi": "c",
  "/sozlesmeler": "s",
  "/yonetim/bildirimler": "e",
  "/portal": "o",
  "/portal/beyan": "b",
  "/portal/excel": "e",
  "/portal/belgeler": "l",
  "/portal/talepler": "t",
  "/portal/raporlar": "r",
};

/** Yazı alanındayken kısayollar çalışmaz. */
export function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

const dialogOpen = () => !!document.querySelector('[aria-modal="true"]');

/** Genel kısayollar: ? yardım, / arama, g + harf sayfaya git. */
export function useGlobalShortcuts({ hrefs, onHelp, onSearch }: { hrefs: string[]; onHelp: () => void; onSearch: () => void }) {
  const router = useRouter();
  const pendingG = useRef(0);
  const keyKey = hrefs.join("|");

  useEffect(() => {
    const map = new Map<string, string>();
    for (const h of keyKey.split("|")) if (NAV_KEYS[h]) map.set(NAV_KEYS[h], h);
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target) || dialogOpen()) return;
      if (pendingG.current && Date.now() - pendingG.current < 1500) {
        pendingG.current = 0;
        const href = map.get(e.key.toLowerCase());
        if (href) {
          e.preventDefault();
          router.push(href);
        }
        return;
      }
      if (e.key === "g") {
        pendingG.current = Date.now();
      } else if (e.key === "?") {
        e.preventDefault();
        onHelp();
      } else if (e.key === "/") {
        e.preventDefault();
        onSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keyKey, router, onHelp, onSearch]);
}

function Kbd({ children }: { children: string }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-line-strong bg-surface-2 px-1 font-sans text-[11px] text-ink shadow-[inset_0_-1px_0_var(--color-line-strong)]">{children}</kbd>;
}

function Row({ keys, label }: { keys: string[]; label: string }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <span className="text-ink-2">{t(label)}</span>
      <span className="flex shrink-0 items-center gap-1">
        {keys.map((k, i) =>
          k === "+" || k === "|" ? (
            <span key={i} className="text-[11px] text-ink-3">
              {k === "|" ? t("veya") : t("sonra")}
            </span>
          ) : (
            <Kbd key={i}>{k}</Kbd>
          ),
        )}
      </span>
    </div>
  );
}

/** Kısayol yardımı (? tuşu). */
export function ShortcutHelp({ pages, onClose }: { pages: { href: string; label: string }[]; onClose: () => void }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const nav = pages.filter((p) => NAV_KEYS[p.href]);
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t("Klavye kısayolları")}>
      <button type="button" className="absolute inset-0 bg-[#1f2328]/40" onClick={onClose} aria-label={t("Kapat")} tabIndex={-1} />
      <div className="relative mx-auto mt-[8vh] max-h-[84vh] w-[calc(100%-24px)] max-w-[640px] overflow-y-auto rounded-[6px] bg-surface text-[13px] shadow-[var(--shadow-pop)]">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="text-[14px] font-semibold">{t("Klavye kısayolları")}</h2>
          <button type="button" onClick={onClose} className="flex size-7 items-center justify-center rounded-[6px] text-ink-3 hover:bg-hover" aria-label={t("Kapat")}>
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <div className="grid gap-x-8 px-4 py-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-[12px] font-semibold text-ink-3">{t("Genel")}</p>
            <div className="divide-y divide-line">
              <Row keys={["Ctrl", "K", "|", "/"]} label="Ara veya sayfaya git" />
              <Row keys={["?"]} label="Bu yardımı aç" />
              <Row keys={["["]} label="Kenar menüsünü daralt / genişlet" />
              <Row keys={["Esc"]} label="Pencereyi kapat" />
            </div>
            <p className="mt-4 mb-1 text-[12px] font-semibold text-ink-3">{t("Listelerde")}</p>
            <div className="divide-y divide-line">
              <Row keys={["j", "|", "k"]} label="Sonraki / önceki satır" />
              <Row keys={["Enter"]} label="Satırı aç" />
              <Row keys={["x"]} label="Satırı seç (toplu işlem)" />
              <Row keys={["Shift", "A"]} label="Tümünü seç / bırak" />
            </div>
          </div>
          <div>
            <p className="mt-4 mb-1 text-[12px] font-semibold text-ink-3 sm:mt-0">{t("Sayfaya git")}</p>
            <div className="divide-y divide-line">
              {nav.map((p) => (
                <Row key={p.href} keys={["g", "+", NAV_KEYS[p.href]]} label={p.label} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
