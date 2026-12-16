"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  ClipboardCheck,
  CornerDownLeft,
  Database,
  FileText,
  FolderSearch,
  FolderUp,
  Home,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  PenLine,
  Plug,
  Receipt,
  ScrollText,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Store,
  Upload,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { logout } from "@/app/giris/actions";
import { LogoMark } from "./logo";
import { BPM } from "@/lib/brand";

const ICONS = {
  Activity,
  BarChart3,
  ClipboardCheck,
  Database,
  FileText,
  FolderSearch,
  FolderUp,
  Home,
  Inbox,
  LayoutDashboard,
  PenLine,
  Plug,
  Receipt,
  ScrollText,
  ShieldAlert,
  SlidersHorizontal,
  Store,
  Upload,
  Users,
};

export type NavIcon = keyof typeof ICONS;
export type NavSection = {
  title?: string;
  items: { href: string; label: string; icon: NavIcon; badge?: number }[];
};
export type ShellUser = { name: string; role: string; demo?: boolean };

function useActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || (href !== "/portal" && pathname.startsWith(`${href}/`));
}

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase("tr");
}

/** Menü listesi: bölüm başlıkları ve bağlantılar. Masaüstünde kenar çubuğunda, mobilde çekmecede. */
function NavList({ sections, onNavigate }: { sections: NavSection[]; onNavigate?: () => void }) {
  const isActive = useActive();
  return (
    <nav aria-label="Ana menü" className="space-y-3">
      {sections.map((s, i) => (
        <div key={i}>
          {s.title ? <p className="mb-0.5 px-2 text-[12px] font-semibold text-ink-3">{s.title}</p> : null}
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
                    {active ? <span aria-hidden className="absolute top-1.5 bottom-1.5 -left-2 w-1 rounded-full bg-brand-500" /> : null}
                    <Icon className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} aria-hidden />
                    <span className="flex-1 truncate">{it.label}</span>
                    {it.badge ? <span className="num rounded-full bg-[#818b981f] px-1.5 text-[12px] font-medium">{it.badge}</span> : null}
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
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-[12px] whitespace-nowrap text-ink-3">
      <a href={BPM.site} className="hover:text-brand-500 hover:underline">
        BPM Türkiye
      </a>
      {user.demo ? <span title="Demo ortamı: tüm şirket, mağaza ve kişi adları kurgusaldır">Demo ortamı</span> : null}
    </div>
  );
}

/** Masaüstü kenar çubuğu: üst çubuğun altında, sabit. */
export function Sidebar(props: { sections: NavSection[]; user: ShellUser }) {
  return (
    <aside className="hidden w-[232px] shrink-0 border-r border-line bg-canvas lg:block">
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
export function Topbar(props: { sections: NavSection[]; productLabel: string; scope: ReactNode; drawerScope: ReactNode; user: ShellUser; canSearchStores: boolean }) {
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);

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
        <button type="button" onClick={() => setDrawer(true)} className="flex size-8 items-center justify-center rounded-[6px] border border-white/20 text-nav-ink hover:border-white/40 lg:hidden" aria-label="Menüyü aç">
          <Menu className="size-4" strokeWidth={2} aria-hidden />
        </button>
        <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold whitespace-nowrap hover:text-nav-ink">
          <LogoMark className="size-5" />
          <span className="hidden text-[14px] sm:inline">{props.productLabel}</span>
        </Link>
        <span aria-hidden className="hidden text-white/30 md:inline">/</span>
        <div className="hidden min-w-0 md:block">{props.scope}</div>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => setPalette(true)}
          className="flex h-8 items-center gap-2 rounded-[6px] border border-white/25 px-2 text-[13px] text-nav-ink hover:border-white/45 sm:w-60"
        >
          <Search className="size-4" strokeWidth={2} aria-hidden />
          <span className="hidden flex-1 text-left sm:inline">Ara veya sayfaya git</span>
          <kbd className="hidden rounded-[4px] border border-white/25 px-1 font-sans text-[11px] sm:inline">Ctrl K</kbd>
          <span className="sr-only sm:hidden">Ara</span>
        </button>
        <div className="flex items-center gap-2 border-l border-white/15 pl-3">
          <Link href="/hesap" title="Hesabım ve şifre" className="flex items-center gap-2 rounded-[6px] py-0.5 pr-1 hover:bg-white/10">
            <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-[11px] font-semibold">
              {initials(props.user.name)}
            </span>
            <span className="hidden leading-tight xl:block">
              <span className="block text-[13px] font-semibold">{props.user.name}</span>
              <span className="block text-[11px] text-nav-ink">{props.user.role}</span>
            </span>
            <span className="sr-only xl:hidden">Hesabım</span>
          </Link>
          <form action={logout}>
            <button type="submit" className="flex size-8 items-center justify-center rounded-[6px] text-nav-ink hover:bg-white/10 hover:text-white" title="Çıkış yap">
              <LogOut className="size-4" strokeWidth={1.75} aria-hidden />
              <span className="sr-only">Çıkış yap</span>
            </button>
          </form>
        </div>
      </header>

      {drawer ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menü">
          <button type="button" className="absolute inset-0 bg-[#1f2328]/40" onClick={() => setDrawer(false)} aria-label="Menüyü kapat" />
          <div className="absolute inset-y-0 left-0 flex w-[288px] max-w-[85vw] flex-col bg-canvas shadow-[var(--shadow-pop)]">
            <div className="flex h-12 items-center justify-between border-b border-line px-4">
              <span className="flex items-center gap-2 text-[14px] font-semibold">
                <LogoMark className="size-5" /> {props.productLabel}
              </span>
              <button type="button" onClick={() => setDrawer(false)} className="flex size-8 items-center justify-center rounded-[6px] text-ink-3 hover:bg-[#818b9826]" aria-label="Menüyü kapat">
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <div className="border-b border-line px-4 py-3">{props.drawerScope}</div>
            <div className="flex-1 overflow-y-auto px-4 py-3">
              <NavList sections={props.sections} onNavigate={() => setDrawer(false)} />
            </div>
            <div className="border-t border-line px-4 py-2.5 text-[13px]">
              <p className="font-semibold">{props.user.name}</p>
              <p className="text-[12px] text-ink-3">{props.user.role}</p>
            </div>
            <SidebarFooter user={props.user} />
          </div>
        </div>
      ) : null}

      {palette ? <CommandMenu sections={props.sections} canSearchStores={props.canSearchStores} onClose={() => setPalette(false)} /> : null}
    </>
  );
}

type Cmd = { id: string; label: string; group: string; href: string; icon?: NavIcon };

const fold = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

/** Komut menüsü: sayfalar arasında klavyeyle gezinme ve mağaza araması. */
function CommandMenu({ sections, canSearchStores, onClose }: { sections: NavSection[]; canSearchStores: boolean; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const pages: Cmd[] = sections.flatMap((s) => s.items.map((i) => ({ id: i.href, label: i.label, group: s.title ?? "Sayfalar", href: i.href, icon: i.icon })));
  const fq = fold(q.trim());
  const results: Cmd[] = [
    ...pages.filter((p) => !fq || fold(p.label).includes(fq)),
    ...(canSearchStores && q.trim() ? [{ id: "store", label: `Mağazalarda ara: “${q.trim()}”`, group: "Mağaza araması", href: `/magazalar?q=${encodeURIComponent(q.trim())}` }] : []),
  ];
  const active = Math.min(sel, Math.max(0, results.length - 1));

  const go = (c: Cmd | undefined) => {
    if (!c) return;
    onClose();
    router.push(c.href);
  };

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Komut menüsü">
      <button type="button" className="absolute inset-0 bg-[#1f2328]/40" onClick={onClose} aria-label="Kapat" tabIndex={-1} />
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
            placeholder={canSearchStores ? "Sayfa adı ya da mağaza, marka, birim kodu…" : "Sayfa adı…"}
            className="h-12 flex-1 bg-transparent text-[14px] text-ink placeholder:text-[#818b98] focus:outline-none focus-visible:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="komut-listesi"
            aria-activedescendant={results[active] ? `komut-${active}` : undefined}
          />
          <kbd className="rounded-[4px] border border-line px-1.5 text-[10.5px] text-ink-3">Esc</kbd>
        </div>
        <ul ref={listRef} id="komut-listesi" role="listbox" className="max-h-[52vh] overflow-y-auto p-1.5">
          {results.length === 0 ? <li className="px-3 py-6 text-center text-[13px] text-ink-3">Sonuç yok</li> : null}
          {results.map((c, i) => {
            const Icon = c.icon ? ICONS[c.icon] : Search;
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
            <kbd className="font-sans">↑↓</kbd> seç
          </span>
          <span>
            <kbd className="font-sans">Enter</kbd> aç
          </span>
          <span>
            <kbd className="font-sans">Esc</kbd> kapat
          </span>
        </div>
      </div>
    </div>
  );
}
