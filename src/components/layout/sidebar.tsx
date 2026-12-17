"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Activity,
  ClipboardList,
  FileCheck2,
  FileSpreadsheet,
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
  LifeBuoy,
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
  ChevronDown,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  Star,
  Workflow,
  Bot,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BPM } from "@/lib/brand";
import { useLocale, useT } from "@/lib/i18n/client";
import { applyTheme, currentThemePref, HELP_EVENT, TOUR_EVENT, UserMenu, useSetLocale } from "./user-menu";
import { MeetingRequest } from "./meeting-request";
import { StoryTour, TourInvite, type StoryInfo } from "./story-tour";
import { ShortcutHelp, useGlobalShortcuts } from "./shortcuts";
import { Tour } from "./tour";
import { InboxButton } from "./inbox";
import { useShell } from "./shell-state";

const ICONS = {
  Activity,
  ClipboardList,
  FileCheck2,
  FileSpreadsheet,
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
  LifeBuoy,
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
  Bot,
};

export type NavIcon = keyof typeof ICONS;
export type NavSection = {
  title?: string;
  /** Denetim akışındaki adım numarası (1 veri → 5 rapor); bölüm başlığında küçük kare içinde görünür. */
  step?: number;
  /** Bölümün ne işe yaradığını anlatan kısa açıklama (başlığın ipucu). */
  hint?: string;
  /** İlk açılışta katlı (kullanıcı açınca tercihi saklanır). */
  collapsed?: boolean;
  items: { href: string; label: string; icon: NavIcon; badge?: number; tag?: string }[];
};
/** cta: demoda "Görüşme talep edin" düğmesi (sunum modunda gizli); story: demodaki hikâye turu mağazası. */
export type ShellUser = { name: string; role: string; demo?: boolean; demoDate?: string | null; version?: string | null; cta?: boolean; story?: StoryInfo | null };

function useActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || (href !== "/portal" && pathname.startsWith(`${href}/`));
}

const FAV_KEY = "menu-sik-kullanilan";
const FOLD_KEY = "menu-katli-bolumler";
const MAX_FAVS = 6;

const LIST_EVENT = "avm:menu-listesi";

/** Tarayıcıda saklanan kısa liste (sık kullanılanlar, katlanmış bölümler); sunucu çiziminde boş. */
function useStoredList(key: string) {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      window.addEventListener(LIST_EVENT, cb);
      return () => {
        window.removeEventListener("storage", cb);
        window.removeEventListener(LIST_EVENT, cb);
      };
    },
    () => {
      try {
        return localStorage.getItem(key) ?? "[]";
      } catch {
        return "[]";
      }
    },
    () => "[]",
  );
  const list = useMemo(() => {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }, [raw]);
  const save = useCallback(
    (next: string[]) => {
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {}
      window.dispatchEvent(new Event(LIST_EVENT));
    },
    [key],
  );
  return [list, save] as const;
}

/**
 * Menü listesi: bölüm başlıkları ve bağlantılar. Masaüstünde kenar menüsünde, mobilde çekmecede.
 * Bölümler katlanabilir, sayfalar yıldızla "Sık kullanılanlar"a alınır; dar biçimde yalnız simge ve ipucu görünür.
 */
function NavList({ sections, onNavigate, rail = false, pinnable = false }: { sections: NavSection[]; onNavigate?: () => void; rail?: boolean; pinnable?: boolean }) {
  const isActive = useActive();
  const t = useT();
  const [favs, setFavs] = useStoredList(FAV_KEY);
  const [folded, setFolded] = useStoredList(FOLD_KEY);
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const all = sections.flatMap((s) => s.items);
  const favItems = favs.map((h) => all.find((i) => i.href === h)).filter((i): i is NavSection["items"][number] => Boolean(i));
  const groups: (NavSection & { key: string })[] = [
    ...(favItems.length ? [{ key: "__sik", title: "Sık kullanılanlar", items: favItems }] : []),
    ...sections.map((s, i) => ({ ...s, key: s.title ?? `__${i}` })),
  ];
  const toggleFav = (href: string) => setFavs(favs.includes(href) ? favs.filter((h) => h !== href) : [...favs, href].slice(-MAX_FAVS));
  const toggleFold = (key: string) => setFolded(folded.includes(key) ? folded.filter((k) => k !== key) : [...folded, key]);
  const showTip = (el: HTMLElement, label: string) => {
    if (!rail) return;
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2 });
  };

  return (
    <nav aria-label={t("Ana menü")} data-tour="menu" className={rail ? "space-y-1" : "space-y-3"}>
      {groups.map((s, gi) => {
        // Katlı başlayan bölümde listede olmak "açıldı" demektir.
        const isFolded = !rail && !!s.title && (s.collapsed ? !folded.includes(s.key) : folded.includes(s.key));
        // Katlanmış bölümde bulunulan sayfa yine görünür kalır.
        const items = isFolded ? s.items.filter((it) => isActive(it.href)) : s.items;
        return (
          <div key={s.key}>
            {s.title && !rail ? (
              <button
                type="button"
                onClick={() => toggleFold(s.key)}
                aria-expanded={!isFolded}
                title={s.hint ? t(s.hint) : undefined}
                className="group/sec mb-1 flex w-full items-center justify-between rounded-[8px] px-2.5 py-1 text-left text-[11.5px] font-semibold tracking-[0.01em] text-ink-4 hover:bg-hover-soft hover:text-ink-2"
              >
                <span className="flex items-center gap-1.5">
                  {s.key === "__sik" ? <Star className="size-3 fill-current" aria-hidden /> : null}
                  {s.step ? (
                    <span aria-hidden className="num flex size-[18px] items-center justify-center rounded-[5px] border border-brand-200 bg-brand-50 text-[10.5px] leading-none font-bold text-brand-600">
                      {s.step}
                    </span>
                  ) : null}
                  {s.step ? <span className="sr-only">{t("Adım")} {s.step}:</span> : null}
                  {t(s.title)}
                </span>
                <ChevronDown className={cn("size-3.5 opacity-60 transition-transform group-hover/sec:opacity-100", isFolded && "-rotate-90")} aria-hidden />
              </button>
            ) : s.title && rail && gi > 0 ? (
              s.step ? (
                <div aria-hidden title={t(s.title)} className="num mx-auto mt-3 mb-1 flex size-[18px] items-center justify-center rounded-[5px] border border-brand-200 bg-brand-50 text-[10.5px] leading-none font-bold text-brand-600">
                  {s.step}
                </div>
              ) : (
                <div aria-hidden className="mx-1.5 my-2 h-px bg-line" />
              )
            ) : null}
            {items.length ? (
              <ul>
                {items.map((it) => {
                  const Icon = ICONS[it.icon];
                  const active = isActive(it.href);
                  const label = t(it.label);
                  const fav = favs.includes(it.href);
                  return (
                    <li key={it.href} className="group/item relative">
                      <Link
                        href={it.href}
                        onClick={onNavigate}
                        onMouseEnter={(e) => showTip(e.currentTarget, label)}
                        onMouseLeave={() => setTip(null)}
                        onFocus={(e) => showTip(e.currentTarget, label)}
                        onBlur={() => setTip(null)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "relative flex h-9 items-center gap-2.5 rounded-[10px] text-[13.5px] transition-colors duration-100",
                          rail ? "justify-center" : "px-2.5",
                          !rail && pinnable && "group-focus-within/item:pr-8 group-hover/item:pr-8",
                          active ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-2 hover:bg-hover-soft hover:text-ink",
                        )}
                      >
                        <Icon className={cn("size-[17px] shrink-0", active ? "text-brand-600" : "text-ink-4 group-hover/item:text-ink-2")} strokeWidth={1.75} aria-hidden />
                        {rail ? <span className="sr-only">{label}</span> : <span className="flex-1 truncate">{label}</span>}
                        {!rail && it.tag ? <span className="rounded-[4px] bg-action px-1 text-[10.5px] leading-4 font-bold tracking-wide text-white">{it.tag}</span> : null}
                        {!rail && it.badge ? <span className="num rounded-[5px] bg-hover px-1.5 text-[12px] font-semibold text-ink-2">{it.badge}</span> : null}
                      </Link>
                      {!rail && pinnable ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => toggleFav(it.href)}
                          aria-pressed={fav}
                          aria-label={fav ? t("Sık kullanılanlardan çıkar") : t("Sık kullanılanlara ekle")}
                          title={fav ? t("Sık kullanılanlardan çıkar") : t("Sık kullanılanlara ekle")}
                          className={cn(
                            "absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-[6px] text-ink-4 opacity-0 group-hover/item:opacity-100 hover:bg-hover hover:text-ink-2 focus-visible:opacity-100",
                            fav && "text-brand-600",
                          )}
                        >
                          <Star className={cn("size-3.5", fav && "fill-current")} aria-hidden />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        );
      })}
      {rail && tip ? (
        <div role="tooltip" style={{ top: tip.top }} className="pointer-events-none fixed left-[96px] z-50 -translate-y-1/2 animate-fade rounded-[6px] bg-nav px-2 py-1 text-[12px] font-medium whitespace-nowrap text-white shadow-[var(--shadow-pop)]">
          {tip.label}
        </div>
      ) : null}
    </nav>
  );
}

function SidebarFooter({ user, rail = false, onToggle }: { user: ShellUser; rail?: boolean; onToggle?: () => void }) {
  const t = useT();
  const demoTitle = `${t("Demo ortamı: tüm şirket, mağaza ve kişi adları kurgusaldır")}${user.demoDate ? ` · ${t("Demo tarihi")} ${user.demoDate}` : ""}`;
  return (
    <div className="border-t border-line-soft">
      {!rail ? (
        <div className="flex items-center justify-between gap-2 px-5 py-2.5 text-[12px] whitespace-nowrap text-ink-3">
          <a href={BPM.site} className="hover:text-ink hover:underline">
            BPM Türkiye
          </a>
          {user.demo ? <span title={demoTitle}>{t("Demo ortamı")}</span> : null}
        </div>
      ) : null}
      {onToggle ? (
        <button
          type="button"
          onClick={onToggle}
          title={`${rail ? t("Menüyü genişlet") : t("Menüyü daralt")} ([)`}
          aria-label={rail ? t("Menüyü genişlet") : t("Menüyü daralt")}
          className={cn("flex h-10 w-full items-center gap-2 text-[12.5px] text-ink-3 hover:bg-hover-soft hover:text-ink", rail ? "justify-center" : "border-t border-line-soft px-5")}
        >
          {rail ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
          {!rail ? (
            <>
              <span className="flex-1 text-left">{t("Menüyü daralt")}</span>
              <kbd className="rounded-[4px] border border-line-strong px-1 font-sans text-[11px]">[</kbd>
            </>
          ) : null}
        </button>
      ) : null}
    </div>
  );
}

/** BPM logosu: temaya göre lacivert ya da açık renk (globals.css .brand-logo). */
function BrandLogo({ className }: { className?: string }) {
  return <span role="img" aria-label="BPM Türkiye" className={cn("brand-logo shrink-0", className)} />;
}

/**
 * Masaüstü kenar menüsü: zeminden ayrı, yapışkan beyaz kart (logo, menü, alt bilgi). Geniş, dar (yalnız simge) ya da
 * gizli; tercih hatırlanır.
 */
export function Sidebar(props: { sections: NavSection[]; user: ShellUser; productLabel: string }) {
  const { sidebar, toggleNarrow } = useShell();
  const t = useT();
  if (sidebar === "gizli") return null;
  const rail = sidebar === "dar";
  return (
    <aside
      className={cn(
        // z-[25]: daraltılmış menünün ipucu sayfadaki sabit tablo başlıklarının üstünde kalsın (üst çubuk z-30).
        "sticky top-5 z-[25] my-5 hidden h-[calc(100vh-40px)] shrink-0 flex-col overflow-hidden rounded-[var(--radius-shell)] bg-surface shadow-[var(--shadow-float)] xl:flex",
        rail ? "w-[64px]" : "w-[240px]",
      )}
    >
      <Link href="/" title={t(props.productLabel)} className={cn("flex h-16 shrink-0 items-center gap-2.5 border-b border-line-soft whitespace-nowrap", rail ? "justify-center px-2" : "px-5")}>
        <BrandLogo className={rail ? "h-[17px]" : "h-[21px]"} />
        {!rail ? (
          <>
            <span aria-hidden className="h-5 w-px bg-line-strong" />
            <span className="font-display text-[14.5px] font-bold tracking-[-0.01em] text-ink">{t(props.productLabel)}</span>
          </>
        ) : null}
      </Link>
      <div className={cn("nav-scroll flex-1 overflow-y-auto py-4", rail ? "px-2" : "px-3")}>
        <NavList sections={props.sections} rail={rail} pinnable />
      </div>
      <SidebarFooter user={props.user} rail={rail} onToggle={toggleNarrow} />
    </aside>
  );
}

/** Üst çubuk: ürün adı, kapsam (AVM seçimi), arama (Ctrl K), kullanıcı. Mobilde menü çekmecesini açar. */
export function Topbar(props: { sections: NavSection[]; productLabel: string; scope: ReactNode; drawerScope: ReactNode; user: ShellUser; canSearchStores: boolean; tenant?: boolean; canAsk?: boolean }) {
  const t = useT();
  const shell = useShell();
  useRecordRecent();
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

  // Mobil menü bir diyalogdur: açılınca odak menüye geçer, Tab menü içinde döner, Escape kapatır, kapanınca odak açan
  // düğmeye döner. Arka plan karartması fareyle kapatır ama klavye durağı değildir (tek "Menüyü kapat" düğmesi).
  const drawerRef = useRef<HTMLDivElement>(null);
  const drawerOpener = useRef<HTMLButtonElement>(null);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useEffect(() => {
    if (!drawer) return;
    const panel = drawerRef.current;
    const opener = drawerOpener.current;
    const focusables = () =>
      [...(panel?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])') ?? [])].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeDrawer();
        return;
      }
      if (e.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !panel?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel?.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener && document.contains(opener) && opener.offsetParent !== null) opener.focus();
    };
  }, [drawer, closeDrawer]);

  return (
    <>
      {/* Üst çubuk zeminden ayrı beyaz bir kart; kayan içerik üstteki zemin şeridinin altından geçer. */}
      <div data-topbar className="sticky top-0 z-30 bg-canvas px-3 pt-3 sm:px-5 sm:pt-4 xl:px-0 xl:pt-5">
      <header className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 rounded-[16px] bg-surface px-2.5 text-ink shadow-[var(--shadow-float)] sm:gap-3 sm:px-3">
        <button ref={drawerOpener} type="button" onClick={() => setDrawer(true)} aria-expanded={drawer} aria-haspopup="dialog" className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line text-ink-2 hover:border-line-strong hover:bg-hover-soft xl:hidden" aria-label={t("Menüyü aç")}>
          <Menu className="size-4" strokeWidth={2} aria-hidden />
        </button>
        <button
          type="button"
          onClick={shell.toggleHidden}
          aria-pressed={shell.sidebar !== "gizli"}
          aria-label={shell.sidebar === "gizli" ? t("Menüyü göster") : t("Menüyü gizle")}
          title={shell.sidebar === "gizli" ? t("Menüyü göster") : t("Menüyü gizle")}
          className="hidden size-9 shrink-0 items-center justify-center rounded-[10px] text-ink-3 hover:bg-hover-soft hover:text-ink xl:flex"
        >
          {shell.sidebar === "gizli" ? <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} aria-hidden /> : <PanelLeftClose className="size-[18px]" strokeWidth={1.75} aria-hidden />}
        </button>
        {/* Logo masaüstünde kenar menüsünün başında; menü gizliyse ya da çekmece düzenindeyse burada. */}
        <Link href="/" className={cn("flex shrink-0 items-center gap-2.5 whitespace-nowrap", shell.sidebar !== "gizli" && "xl:hidden")}>
          <BrandLogo className="h-5" />
          <span aria-hidden className="hidden h-5 w-px bg-line-strong sm:inline" />
          <span className="hidden font-display text-[15px] font-bold tracking-[-0.01em] text-ink sm:inline">{t(props.productLabel)}</span>
        </Link>
        <span aria-hidden className={cn("hidden text-line-strong md:inline", shell.sidebar !== "gizli" && "xl:hidden")}>/</span>
        <div className="hidden min-w-0 overflow-hidden md:block" data-tour="kapsam">
          {props.scope}
        </div>
        <div className="flex-1" />
        {props.user.cta ? <MeetingRequest /> : null}
        {pages.some((p) => p.href === "/sihirbaz") ? (
          <Link
            href="/sihirbaz/otomatik"
            data-tour="ai"
            title={t("Verileri yükleyin; AI tüm denetim testlerini çalıştırıp sonuca ulaşsın")}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-brand-200 bg-brand-50 px-3 text-[13px] font-semibold text-brand-700 transition-colors hover:border-brand-500 hover:bg-brand-100"
          >
            <Bot className="size-4" strokeWidth={2} aria-hidden />
            <span className="hidden lg:inline">{t("AI ile denetim")}</span>
            <span className="sr-only lg:hidden">{t("AI ile denetim")}</span>
          </Link>
        ) : null}
        <button
          type="button"
          onClick={() => setPalette(true)}
          data-tour="arama"
          className="flex h-9 shrink-0 items-center gap-2 rounded-[10px] border border-line bg-surface-2 px-2.5 text-[13px] text-ink-3 hover:border-line-strong hover:bg-hover-soft hover:text-ink-2 sm:w-44 lg:w-64"
        >
          <Search className="size-4" strokeWidth={2} aria-hidden />
          <span className="hidden min-w-0 flex-1 truncate text-left sm:inline">{t("Ara veya sayfaya git")}</span>
          <kbd className="hidden rounded-[4px] border border-line-strong px-1 font-sans text-[11px] whitespace-nowrap text-ink-4 lg:inline">Ctrl K</kbd>
          <span className="sr-only sm:hidden">{t("Ara")}</span>
        </button>
        <InboxButton />
        <UserMenu user={props.user} />
      </header>
      </div>
      {/* Telefonda AVM seçici üst çubuğa sığmaz: başlığın altında, sayfayla birlikte kayan ince bir kart (GPT incelemesi). */}
      <div className="px-3 pt-3 sm:px-5 md:hidden">
        <div className="flex h-11 items-center gap-2 rounded-[14px] bg-surface pr-1.5 pl-3.5 shadow-[var(--shadow-float)]">
          <span className="shrink-0 text-[12px] text-ink-3">{props.tenant ? t("AVM'ler") : t("AVM")}</span>
          <div className="min-w-0 flex-1">{props.scope}</div>
        </div>
      </div>

      {drawer ? (
        <div className="fixed inset-0 z-50 xl:hidden" role="dialog" aria-modal="true" aria-label={t("Menü")}>
          <div aria-hidden className="absolute inset-0 bg-[#0a111f]/50" onClick={closeDrawer} />
          <div ref={drawerRef} className="absolute inset-y-0 left-0 flex w-[296px] max-w-[85vw] flex-col rounded-r-[var(--radius-shell)] bg-surface text-ink shadow-[var(--shadow-pop)]">
            <div className="flex h-16 items-center justify-between border-b border-line-soft px-4">
              <span className="flex items-center gap-2.5 text-[14px] font-semibold">
                <BrandLogo className="h-5" />
                <span aria-hidden className="h-4 w-px bg-line-strong" />
                <span className="font-display font-bold">{t(props.productLabel)}</span>
              </span>
              <button type="button" onClick={() => setDrawer(false)} className="flex size-8 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover-soft hover:text-ink" aria-label={t("Menüyü kapat")}>
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <div className="border-b border-line-soft px-3 py-3">
              <div className="rounded-[10px] border border-line bg-surface-2 px-2.5 py-2 text-ink">{props.drawerScope}</div>
            </div>
            <div className="nav-scroll flex-1 overflow-y-auto px-3 py-3">
              <NavList sections={props.sections} onNavigate={() => setDrawer(false)} />
            </div>
            <div className="border-t border-line-soft px-5 py-2.5 text-[13px]">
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
      {props.user.story ? <StoryTour story={props.user.story} /> : null}
      <TourInvite story={props.user.story ?? null} />
    </>
  );
}

type Cmd = { id: string; label: string; group: string; href?: string; run?: () => void; icon?: NavIcon | "Moon" | "Sun" | "Languages" | "Keyboard" | "Signpost" | "Ask" | "History" };

const CMD_ICONS = { Moon, Sun, Languages, Keyboard, Signpost, Ask: MessageSquareText, History };

const RECENT_KEY = "son-acilan-sayfalar";
type Recent = { href: string; label: string };

/** Son açılan sayfalar (komut menüsünde boş aramada en üstte): sekme başlığından okunur, en çok 6. */
function useRecordRecent() {
  const pathname = usePathname();
  useEffect(() => {
    const id = window.setTimeout(() => {
      const label = document.title.split(" · ").slice(0, -1).join(" · ").trim();
      if (!label) return;
      const href = window.location.pathname + window.location.search;
      try {
        const list: Recent[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
        const next = [{ href, label }, ...(Array.isArray(list) ? list : []).filter((r) => r && r.href !== href)].slice(0, 6);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {}
    }, 400);
    return () => window.clearTimeout(id);
  }, [pathname]);
}

function readRecent(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((r): r is Recent => typeof r?.href === "string" && typeof r?.label === "string") : [];
  } catch {
    return [];
  }
}

const fold = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

/** Komut menüsü: sayfalar arasında klavyeyle gezinme ve mağaza araması. */
function CommandMenu({ sections, canSearchStores, canAsk, onClose }: { sections: NavSection[]; canSearchStores: boolean; canAsk: boolean; onClose: () => void }) {
  const router = useRouter();
  const t = useT();
  const locale = useLocale();
  const setLocale = useSetLocale();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [recent] = useState<Recent[]>(readRecent);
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
  const here = typeof window !== "undefined" ? window.location.pathname + window.location.search : "";
  const results: Cmd[] = [
    ...(!fq ? recent.filter((r) => r.href !== here).slice(0, 5).map((r): Cmd => ({ id: `son:${r.href}`, label: r.label, group: t("Son açılanlar"), href: r.href, icon: "History" })) : []),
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
      <button type="button" className="absolute inset-0 bg-[#0a111f]/50" onClick={onClose} aria-label={t("Kapat")} tabIndex={-1} />
      <div className="relative mx-auto mt-[12vh] w-[calc(100%-24px)] max-w-[560px] overflow-hidden rounded-[14px] bg-surface shadow-[var(--shadow-pop)]">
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
                  className={cn("relative flex h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[14px]", i === active ? "bg-brand-50 text-ink" : "text-ink-2")}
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
