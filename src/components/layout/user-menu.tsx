"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { BookOpenText, EyeOff, KeyRound, Keyboard, LogOut, Monitor, Moon, PanelLeft, PanelLeftClose, Signpost, Sun } from "lucide-react";
import { STORY_EVENT } from "./events";
import { logout } from "@/app/giris/actions";
import { useLocale, useT } from "@/lib/i18n/client";
import { DENSITY_COOKIE, LOCALE_COOKIE, THEME_COOKIE, writePrefCookie, type Density, type Locale, type ThemePref } from "@/lib/prefs";
import { cn } from "@/lib/utils";
import { useShell } from "./shell-state";

export const TOUR_EVENT = "avm:tanitim-turu";
export const HELP_EVENT = "avm:kisayollar";

/** Temayı hemen uygular ve tercihi çereze yazar (sayfa yenilenmeden). */
export function applyTheme(p: ThemePref) {
  writePrefCookie(THEME_COOKIE, p);
  const d = document.documentElement;
  d.dataset.theme = p === "koyu" ? "dark" : p === "acik" ? "light" : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Satır aralığını hemen uygular (CSS değişkenleri) ve tercihi çereze yazar. */
export function applyDensity(d: Density) {
  writePrefCookie(DENSITY_COOKIE, d);
  if (d === "rahat") document.documentElement.dataset.density = "rahat";
  else delete document.documentElement.dataset.density;
}

export function currentThemePref(): ThemePref {
  const m = document.cookie.match(/(?:^|; )tema=([^;]+)/);
  const v = m ? decodeURIComponent(m[1]) : "acik";
  return v === "koyu" || v === "sistem" ? v : "acik";
}

/** Dili değiştirir: çerez yazılır, sunucu bileşenleri yeni dille yeniden çizilir. */
export function useSetLocale() {
  const router = useRouter();
  return (l: Locale) => {
    writePrefCookie(LOCALE_COOKIE, l);
    router.refresh();
  };
}

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase("tr");
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { key: T; label: string; icon?: React.ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-[6px] border border-line-strong bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "flex h-6 flex-1 items-center justify-center gap-1 rounded-[4px] text-[12px] whitespace-nowrap",
            value === o.key ? "bg-surface font-semibold text-ink shadow-[0_0_0_1px_var(--color-line-strong)]" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Üst çubuktaki kullanıcı menüsü: tema, dil, kısayollar, tanıtım turu ve çıkış. */
export function UserMenu({ user }: { user: { name: string; role: string; version?: string | null; story?: unknown } }) {
  const t = useT();
  const locale = useLocale();
  const setLocale = useSetLocale();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePref>("acik");
  const [density, setDensity] = useState<Density>("sik");
  const shell = useShell();
  const ref = useRef<HTMLDivElement>(null);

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

  const item = "flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-left text-[13px] text-ink hover:bg-hover";

  return (
    <div ref={ref} className="relative border-l border-line pl-2 sm:pl-3" data-tour="kullanici">
      <button
        type="button"
        onClick={() => {
          if (!open) {
            setTheme(currentThemePref());
            setDensity(document.documentElement.dataset.density === "rahat" ? "rahat" : "sik");
          }
          setOpen((o) => !o);
        }}
        aria-expanded={open} aria-haspopup="menu" className="flex items-center gap-2 rounded-[10px] py-1 pr-1.5 pl-1 text-left hover:bg-hover-soft">
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11.5px] font-bold text-brand-700">
          {initials(user.name)}
        </span>
        <span className="hidden leading-tight xl:block">
          <span className="block text-[13px] font-semibold">{user.name}</span>
          <span className="block text-[11px] text-ink-3">{t(user.role)}</span>
        </span>
        <span className="sr-only">{t("Kullanıcı menüsü")}</span>
      </button>
      {open ? (
        <div role="menu" className="absolute top-[calc(100%+10px)] right-0 z-50 w-[272px] animate-fade rounded-[12px] border border-line bg-surface p-1.5 text-ink shadow-[var(--shadow-pop)]">
          <div className="border-b border-line px-2 pt-1 pb-2">
            <p className="text-[13px] font-semibold">{user.name}</p>
            <p className="text-[12px] text-ink-3">{t(user.role)}</p>
          </div>
          <div className="space-y-2 border-b border-line px-2 py-2.5">
            <div>
              <p className="mb-1 text-[12px] text-ink-3">{t("Tema")}</p>
              <Seg
                label={t("Tema")}
                value={theme}
                onChange={(v) => {
                  setTheme(v);
                  applyTheme(v);
                }}
                options={[
                  // "Açık" sözlükte durum anlamında (Open); tema seçeneği ayrı çevrilir.
                  { key: "acik", label: locale === "en" ? "Light" : "Açık", icon: <Sun className="size-3.5" aria-hidden /> },
                  { key: "koyu", label: t("Koyu"), icon: <Moon className="size-3.5" aria-hidden /> },
                  { key: "sistem", label: t("Sistem"), icon: <Monitor className="size-3.5" aria-hidden /> },
                ]}
              />
            </div>
            <div>
              <p className="mb-1 text-[12px] text-ink-3">{t("Dil")}</p>
              <Seg
                label={t("Dil")}
                value={locale}
                onChange={(v) => v !== locale && setLocale(v)}
                options={[
                  { key: "tr", label: "Türkçe" },
                  { key: "en", label: "English" },
                ]}
              />
            </div>
            <div className="hidden xl:block">
              <p className="mb-1 text-[12px] text-ink-3">{t("Kenar menüsü")}</p>
              <Seg
                label={t("Kenar menüsü")}
                value={shell.sidebar}
                onChange={(v) => shell.setSidebar(v)}
                options={[
                  { key: "genis", label: t("Geniş"), icon: <PanelLeft className="size-3.5" aria-hidden /> },
                  { key: "dar", label: t("Dar"), icon: <PanelLeftClose className="size-3.5" aria-hidden /> },
                  { key: "gizli", label: t("Gizli"), icon: <EyeOff className="size-3.5" aria-hidden /> },
                ]}
              />
            </div>
            <div>
              <p className="mb-1 text-[12px] text-ink-3">{t("Satır aralığı")}</p>
              <Seg
                label={t("Satır aralığı")}
                value={density}
                onChange={(v) => {
                  setDensity(v);
                  applyDensity(v);
                }}
                options={[
                  { key: "sik", label: t("Sık") },
                  { key: "rahat", label: t("Rahat") },
                ]}
              />
            </div>
          </div>
          <div className="border-b border-line py-1">
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event(HELP_EVENT));
              }}
            >
              <Keyboard className="size-4 text-ink-3" aria-hidden />
              <span className="flex-1">{t("Klavye kısayolları")}</span>
              <kbd className="rounded-[4px] border border-line-strong px-1 font-sans text-[11px] text-ink-3">?</kbd>
            </button>
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event(TOUR_EVENT));
              }}
            >
              <Signpost className="size-4 text-ink-3" aria-hidden />
              {t("Tanıtım turu")}
            </button>
            {user.story ? (
              <button
                type="button"
                role="menuitem"
                className={item}
                onClick={() => {
                  setOpen(false);
                  window.dispatchEvent(new Event(STORY_EVENT));
                }}
              >
                <BookOpenText className="size-4 text-ink-3" aria-hidden />
                {t("Hikâye turu")}
              </button>
            ) : null}
          </div>
          <div className="border-b border-line py-1">
            <Link href="/hesap" role="menuitem" className={item} onClick={() => setOpen(false)}>
              <KeyRound className="size-4 text-ink-3" aria-hidden />
              {t("Hesabım ve şifre")}
            </Link>
          </div>
          <form action={logout} className="pt-1">
            <button type="submit" role="menuitem" className={item}>
              <LogOut className="size-4 text-ink-3" aria-hidden />
              {t("Çıkış yap")}
            </button>
          </form>
          {user.version ? (
            <p className="border-t border-line px-3 pt-2 pb-1 text-[11.5px] text-ink-3" title={t("Yayındaki sürüm")}>
              {t("Sürüm")} <span className="code">{user.version}</span>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
