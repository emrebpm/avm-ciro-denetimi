"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ClipboardList,
  FileCheck2,
  Sigma,
  ArrowRight,
  BarChart3,
  CalendarRange,
  Camera,
  ClipboardCheck,
  CornerDownLeft,
  Database,
  FileText,
  FolderSearch,
  FolderUp,
  Gauge,
  Home,
  Inbox,
  Keyboard,
  Languages,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Moon,
  PenLine,
  Plug,
  Receipt,
  Scale,
  ScrollText,
  Search,
  ShieldAlert,
  Shuffle,
  Signpost,
  SlidersHorizontal,
  Store,
  Sun,
  Upload,
  Users,
  X,
  Mail,
  Workflow,
  LifeBuoy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BPM } from "@/lib/brand";
import { useLocale, useT } from "@/lib/i18n/client";
import { applyTheme, currentThemePref, HELP_EVENT, TOUR_EVENT, UserMenu, useSetLocale } from "./user-menu";
import { ShortcutHelp, useGlobalShortcuts } from "./shortcuts";
import { Tour } from "./tour";
import { InboxButton } from "./inbox";

const ICONS = {
  Activity,
  ClipboardList,
  FileCheck2,
  Sigma,
  BarChart3,
  CalendarRange,
  Camera,
  ClipboardCheck,
  Database,
  FileText,
  FolderSearch,
  FolderUp,
  Gauge,
  Home,
  Inbox,
  LayoutDashboard,
  MessageSquareText,
  Mail,
  PenLine,
  Plug,
  Receipt,
  Scale,
  ScrollText,
  ShieldAlert,
  Shuffle,
  SlidersHorizontal,
  Store,
  Upload,
  Users,
  Workflow,
  LifeBuoy,
};

export type NavIcon = keyof typeof ICONS;
export type NavSection = {
  title?: string;
  items: { href: string; label: string; icon: NavIcon; badge?: number }[];
};
export type ShellUser = { name: string; role: string; demo?: boolean; version?: string | null };

function useActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || (href !== "/portal" && pathname.startsWith(`${href}/`));
}

/** Menü listesi: bölüm başlıkları ve bağlantılar. Masaüstünde kenar çubuğunda, mobilde çekmecede. */
function NavList({ sections, onNavigate }: { sections: NavSection[]; onNavigate?: () => void }) {
  const isActive = useActive();
  const t = useT();
  return (
    <nav aria-label={t("Ana menü")} data-tour="menu" className="space-y-3">
      {sections.map((s, i) => (
        <div key={i}>
          {s.title ? <p className="mb-0.5 px-2 text-[12px] font-semibold text-ink-3">{t(s.title)}</p> : null}
          <ul>
            {s.items.map((it) => {
              const Icon = ICONS[it.icon];
              const active = isActive(it.href);
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex h-8 items-center gap-2 rounded-[6px] px-2 text-[14px] text-ink",
                      active ? "bg-[#818b981f] font-semibold" : "hover:bg-[#818b9814]",
                    )}
                  >
                    {active ? <span aria-hidden className="absolute top-1.5 bottom-1.5 -left-2 w-1 rounded-full bg-brand-600" /> : null}
                    <Icon className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden />
                    <span className="flex-1 truncate">{t(it.label)}</span>
                    {it.badge ? <span className="num rounded-[3px] bg-hover px-1.5 text-[12px] font-medium">{it.badge}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function SidebarFooter({ user }: { user: ShellUser }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-[12px] whitespace-nowrap text-ink-3">
      <a href={BPM.site} className="hover:text-brand-500 hover:underline">
        BPM Türkiye
      </a>
      <span className="flex items-center gap-2">
        {user.demo ? <span title={t("Demo ortamı: tüm şirket, mağaza ve kişi adları kurgusaldır")}>{t("Demo ortamı")}</span> : null}
        {user.version ? (
          <span className="code text-ink-4" title={t("Yayındaki sürüm")}>
            {user.version}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** Masaüstü kenar çubuğu: üst çubuğun altında, sabit. */
export function Sidebar(props: { sections: NavSection[]; user: ShellUser }) {
  return (
    <aside className="hidden w-[232px] shrink-0 border-r border-line bg-canvas xl:block">
      <div className="sticky top-12 flex h-[calc(100vh-48px)] flex-col">
        <div className="flex-1 overflow-y-auto px-4 py-3">
          <NavList sections={props.sections} />
        </div>
        <SidebarFooter user={props.user} />
      </div>
    </aside>
  );
}

/** Üst çubuk: ürün adı, kapsam (AVM seçimi), arama (Ctrl K), kullanıcı. Mobilde menü çekmecesini açar. */
export function Topbar(props: { sections: NavSection[]; productLabel: string; scope: ReactNode; drawerScope: ReactNode; user: ShellUser; canSearchStores: boolean; tenant?: boolean; canAsk?: boolean }) {
  const t = useT();
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const openHelp = useCallback(() => setHelp(true), []);
  const openPalette = useCallback(() => setPalette(true), []);
  const pages = props.sections.flatMap((s) => s.items);
  useGlobalShortcuts({ hrefs: pages.map((p) => p.href), onHelp: openHelp, onSearch: openPalette });

  useEffect(() => {
    window.addEventListener(HELP_EVENT, openHelp);
    return () => window.removeEventListener(HELP_EVENT, openHelp);
  }, [openHelp]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = drawer ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawer]);

  return (
    <>
      <header data-topbar className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-3 bg-nav px-3 text-white sm:px-4">
        <button type="button" onClick={() => setDrawer(true)} className="flex size-8 items-center justify-center rounded-[6px] border border-white/20 text-nav-ink hover:border-white/40 xl:hidden" aria-label={t("Menüyü aç")}>
          <Menu className="size-4" strokeWidth={2} aria-hidden />
        </button>
        <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold whitespace-nowrap hover:text-nav-ink">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bpm-logo-white.png" alt="BPM Türkiye" width={47} height={20} className="h-5 w-auto" />
          <span aria-hidden className="hidden h-4 w-px bg-white/30 sm:inline" />
          <span className="hidden text-[14px] sm:inline">{t(props.productLabel)}</span>
        </Link>
        <span aria-hidden className="hidden text-white/30 md:inline">/</span>
        <div className="hidden min-w-0 md:block" data-tour="kapsam">
          {props.scope}
        </div>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => setPalette(true)}
          data-tour="arama"
          className="flex h-8 items-center gap-2 rounded-[6px] border border-white/25 px-2 text-[13px] text-nav-ink hover:border-white/45 sm:w-60"
        >
          <Search className="size-4" strokeWidth={2} aria-hidden />
          <span className="hidden flex-1 text-left sm:inline">{t("Ara veya sayfaya git")}</span>
          <kbd className="hidden rounded-[4px] border border-white/25 px-1 font-sans text-[11px] sm:inline">Ctrl K</kbd>
          <span className="sr-only sm:hidden">{t("Ara")}</span>
        </button>
        <InboxButton />
        <UserMenu user={props.user} />
      </header>

      {drawer ? (
        <div className="fixed inset-0 z-50 xl:hidden" role="dialog" aria-modal="true" aria-label={t("Menü")}>
          <button type="button" className="absolute inset-0 bg-[#0d0d47]/40" onClick={() => setDrawer(false)} aria-label={t("Menüyü kapat")} />
          <div className="absolute inset-y-0 left-0 flex w-[288px] max-w-[85vw] flex-col bg-canvas shadow-[var(--shadow-pop)]">
            <div className="flex h-12 items-center justify-between border-b border-line px-4">
              <span className="flex items-center gap-2 text-[14px] font-semibold">
                <span className="rounded-[3px] bg-nav px-1 py-px text-[10px] font-bold tracking-wide text-white">BPM</span> {t(props.productLabel)}
              </span>
              <button type="button" onClick={() => setDrawer(false)} className="flex size-8 items-center justify-center rounded-[6px] text-ink-3 hover:bg-[#818b9826]" aria-label={t("Menüyü kapat")}>
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <div className="border-b border-line px-4 py-3">{props.drawerScope}</div>
            <div className="flex-1 overflow-y-auto px-4 py-3">
              <NavList sections={props.sections} onNavigate={() => setDrawer(false)} />
            </div>
            <div className="border-t border-line px-4 py-2.5 text-[13px]">
              <p className="font-semibold">{props.user.name}</p>
              <p className="text-[12px] text-ink-3">{t(props.user.role)}</p>
            </div>
            <SidebarFooter user={props.user} />
          </div>
        </div>
      ) : null}

      {palette ? <CommandMenu sections={props.sections} canSearchStores={props.canSearchStores} canAsk={!!props.canAsk} onClose={() => setPalette(false)} /> : null}
      {help ? <ShortcutHelp pages={pages.map((p) => ({ href: p.href, label: p.label }))} onClose={() => setHelp(false)} /> : null}
      <Tour tenant={!!props.tenant} />
    </>
  );
}

type Cmd = { id: string; label: string; group: string; href?: string; run?: () => void; icon?: NavIcon | "Moon" | "Sun" | "Languages" | "Keyboard" | "Signpost" | "Ask" };

const CMD_ICONS = { Moon, Sun, Languages, Keyboard, Signpost, Ask: MessageSquareText };

const fold = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

/** Komut menüsü: sayfalar arasında klavyeyle gezinme ve mağaza araması. */
function CommandMenu({ sections, canSearchStores, canAsk, onClose }: { sections: NavSection[]; canSearchStores: boolean; canAsk: boolean; onClose: () => void }) {
  const router = useRouter();
  const t = useT();
  const locale = useLocale();
  const setLocale = useSetLocale();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  // Mağaza listesi menü açılınca bir kez alınır; marka, birim kodu ya da AVM adıyla doğrudan mağazaya gidilir.
  const [stores, setStores] = useState<{ id: number; code: string; brand: string | null; mall: string }[]>([]);
  useEffect(() => {
    if (!canSearchStores) return;
    let live = true;
    fetch("/api/magaza-listesi")
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => live && setStores(Array.isArray(list) ? list : []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [canSearchStores]);

  const pages: Cmd[] = sections.flatMap((s) => s.items.map((i) => ({ id: i.href, label: t(i.label), group: t(s.title ?? "Sayfalar"), href: i.href, icon: i.icon })));
  const dark = typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
  const actions: Cmd[] = [
    { id: "tema", label: dark ? t("Açık temaya geç") : t("Koyu temaya geç"), group: t("Tercihler"), icon: dark ? "Sun" : "Moon", run: () => applyTheme(currentThemePref() === "koyu" || dark ? "acik" : "koyu") },
    { id: "dil", label: locale === "en" ? "Türkçe arayüz" : "English interface", group: t("Tercihler"), icon: "Languages", run: () => setLocale(locale === "en" ? "tr" : "en") },
    { id: "kisayol", label: t("Klavye kısayolları"), group: t("Tercihler"), icon: "Keyboard", run: () => window.dispatchEvent(new Event(HELP_EVENT)) },
    { id: "tur", label: t("Tanıtım turu"), group: t("Tercihler"), icon: "Signpost", run: () => window.dispatchEvent(new Event(TOUR_EVENT)) },
  ];
  const fq = fold(q.trim());
  const match = (c: Cmd) => !fq || fold(c.label).includes(fq);
  const results: Cmd[] = [
    ...pages.filter(match),
    ...(canAsk && q.trim().length > 6 ? [{ id: "ask", label: t("Asistana sor: “{q}”", { q: q.trim() }), group: t("Soru sor"), href: `/asistan?q=${encodeURIComponent(q.trim())}`, icon: "Ask" as const }] : []),
    ...(fq
      ? stores
          .filter((x) => fold(`${x.brand ?? ""} ${x.code} ${x.mall}`).includes(fq))
          .slice(0, 6)
          .map((x): Cmd => ({ id: `m${x.id}`, label: `${x.brand ?? t("Boş birim")} · ${x.code} · ${x.mall}`, group: t("Mağazalar"), href: `/magazalar/${x.id}`, icon: "Store" }))
      : []),
    ...(canSearchStores && q.trim() ? [{ id: "store", label: t("Mağazalarda ara: “{q}”", { q: q.trim() }), group: t("Mağaza araması"), href: `/magazalar?q=${encodeURIComponent(q.trim())}` }] : []),
    ...actions.filter(match),
  ];
  const active = Math.min(sel, Math.max(0, results.length - 1));

  const go = (c: Cmd | undefined) => {
    if (!c) return;
    onClose();
    if (c.run) c.run();
    else if (c.href) router.push(c.href);
  };

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t("Komut menüsü")}>
      <button type="button" className="absolute inset-0 bg-[#0d0d47]/40" onClick={onClose} aria-label={t("Kapat")} tabIndex={-1} />
      <div className="relative mx-auto mt-[12vh] w-[calc(100%-24px)] max-w-[560px] overflow-hidden rounded-[6px] bg-surface shadow-[var(--shadow-pop)]">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="size-4 text-ink-3" aria-hidden />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(results.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(results[active]);
              } else if (e.key === "Escape") onClose();
            }}
            placeholder={canSearchStores ? t("Sayfa adı ya da mağaza, marka, birim kodu…") : t("Sayfa adı…")}
            className="h-12 flex-1 bg-transparent text-[14px] text-ink placeholder:text-[#818b98] focus:outline-none focus-visible:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="komut-listesi"
            aria-activedescendant={results[active] ? `komut-${active}` : undefined}
          />
          <kbd className="rounded-[4px] border border-line px-1.5 text-[10.5px] text-ink-3">Esc</kbd>
        </div>
        <ul ref={listRef} id="komut-listesi" role="listbox" className="max-h-[52vh] overflow-y-auto p-1.5">
          {results.length === 0 ? <li className="px-3 py-6 text-center text-[13px] text-ink-3">{t("Sonuç yok")}</li> : null}
          {results.map((c, i) => {
            const Icon = !c.icon ? Search : c.icon in CMD_ICONS ? CMD_ICONS[c.icon as keyof typeof CMD_ICONS] : ICONS[c.icon as NavIcon];
            const header = c.group !== lastGroup ? c.group : null;
            lastGroup = c.group;
            return (
              <li key={c.id} role="presentation">
                {header ? <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-ink-3">{header}</p> : null}
                <button
                  type="button"
                  id={`komut-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-i={i}
                  onMouseMove={() => setSel(i)}
                  onClick={() => go(c)}
                  className={cn("relative flex h-9 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-left text-[14px]", i === active ? "bg-[#818b981f] text-ink" : "text-ink-2")}
                >
                  <Icon className="size-4 text-ink-3" strokeWidth={1.75} aria-hidden />
                  <span className="flex-1 truncate">{c.label}</span>
                  {i === active ? <CornerDownLeft className="size-3.5 text-ink-3" aria-hidden /> : <ArrowRight className="size-3.5 text-transparent" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-line bg-surface-2 px-4 py-2 text-[11.5px] text-ink-3">
          <span>
            <kbd className="font-sans">↑↓</kbd> {t("seç")}
          </span>
          <span>
            <kbd className="font-sans">Enter</kbd> {t("aç")}
          </span>
          <span>
            <kbd className="font-sans">Esc</kbd> {t("kapat")}
          </span>
          <span className="ml-auto">
            <kbd className="font-sans">?</kbd> {t("kısayollar")}
          </span>
        </div>
      </div>
    </div>
  );
}
