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

/** Kenar çubuğunun içeriği: ürün, kapsam seçici, menü ve kullanıcı. Masaüstünde sabit, mobilde çekmecede. */
function SidebarContent({ sections, productLabel, scope, user, onNavigate }: { sections: NavSection[]; productLabel: string; scope: ReactNode; user: ShellUser; onNavigate?: () => void }) {
  const isActive = useActive();
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 items-center gap-2.5 px-4">
        <LogoMark />
        <span className="font-display text-[14.5px] font-semibold tracking-[-0.02em] text-ink">{productLabel}</span>
      </div>
      <div className="px-3 pt-1 pb-3">{scope}</div>
      <nav aria-label="Ana menü" className="flex-1 space-y-4 overflow-y-auto px-3 pb-4">
        {sections.map((s, i) => (
          <div key={i}>
            {s.title ? <p className="mb-1 px-2 text-[11.5px] font-medium text-ink-3/90">{s.title}</p> : null}
            <ul className="space-y-px">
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
                        "group flex h-8 items-center gap-2.5 rounded-[6px] px-2 text-[13.5px] transition-colors",
                        active ? "bg-surface font-medium text-ink shadow-[0_1px_2px_rgba(14,17,19,0.08),0_0_0_1px_rgba(14,17,19,0.05)]" : "text-ink-2 hover:bg-black/[0.045] hover:text-ink",
                      )}
                    >
                      <Icon className={cn("size-4 shrink-0", active ? "text-ink" : "text-ink-3 group-hover:text-ink-2")} strokeWidth={1.75} aria-hidden />
                      <span className="flex-1 truncate">{it.label}</span>
                      {it.badge ? <span className="num rounded-[4px] bg-alarm px-1 text-[11px] font-semibold text-white">{it.badge}</span> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-black/[0.06] p-3">
        <div className="flex items-center gap-2.5 rounded-[8px] px-1.5 py-1">
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink font-display text-[11.5px] font-semibold text-white">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] leading-tight font-medium text-ink">{user.name}</p>
            <p className="truncate text-[11.5px] leading-tight text-ink-3">{user.role}</p>
          </div>
          <form action={logout}>
            <button type="submit" className="flex size-8 items-center justify-center rounded-[6px] text-ink-3 transition-colors hover:bg-black/[0.05] hover:text-ink" title="Çıkış yap">
              <LogOut className="size-4" strokeWidth={1.75} aria-hidden />
              <span className="sr-only">Çıkış yap</span>
            </button>
          </form>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 px-1.5 text-[11px] whitespace-nowrap text-ink-3">
          <a href={BPM.site} className="font-medium hover:text-ink">
            BPM Türkiye
          </a>
          {user.demo ? (
            <span className="rounded-[4px] px-1.5 py-px ring-1 ring-black/10 ring-inset" title="Demo ortamı: tüm şirket, mağaza ve kişi adları kurgusaldır">
              Demo · kurgusal veri
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function Sidebar(props: { sections: NavSection[]; productLabel: string; scope: ReactNode; user: ShellUser }) {
  return (
    <div className="hidden w-[244px] shrink-0 lg:block">
      <aside className="sticky top-0 h-screen">
        <SidebarContent {...props} />
      </aside>
    </div>
  );
}

/** Üst çubuk: konum izi, arama (Ctrl K) ve mobilde menü çekmecesi. */
export function Topbar(props: { sections: NavSection[]; productLabel: string; scope: ReactNode; user: ShellUser; canSearchStores: boolean }) {
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const isActive = useActive();

  const trail = (() => {
    for (const s of props.sections) {
      const it = s.items.find((i) => isActive(i.href));
      if (it) return { section: s.title, item: it, deeper: pathname !== it.href };
    }
    return null;
  })();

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
      <header data-topbar className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-3 backdrop-blur-md sm:px-5 lg:rounded-t-[11px]">
        <button type="button" onClick={() => setDrawer(true)} className="-ml-1 flex size-8 items-center justify-center rounded-[6px] text-ink-2 hover:bg-[#eef0f2] lg:hidden" aria-label="Menüyü aç">
          <Menu className="size-[18px]" strokeWidth={1.75} aria-hidden />
        </button>
        <nav aria-label="Konum" className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
          <span className="lg:hidden">
            <LogoMark className="size-6" />
          </span>
          {trail?.section ? (
            <>
              <span className="hidden truncate text-ink-3 sm:inline">{trail.section}</span>
              <span aria-hidden className="hidden text-line-strong sm:inline">/</span>
            </>
          ) : null}
          {trail ? (
            trail.deeper ? (
              <Link href={trail.item.href} className="truncate font-medium text-ink hover:underline hover:underline-offset-[3px]">
                {trail.item.label}
              </Link>
            ) : (
              <span className="truncate font-medium text-ink">{trail.item.label}</span>
            )
          ) : null}
        </nav>
        <button
          type="button"
          onClick={() => setPalette(true)}
          className="flex h-8 items-center gap-2 rounded-[7px] border border-line bg-surface-2 pr-1.5 pl-2.5 text-[12.5px] text-ink-3 transition-colors hover:border-line-strong hover:text-ink-2 sm:w-64"
        >
          <Search className="size-3.5" strokeWidth={2} aria-hidden />
          <span className="hidden flex-1 text-left sm:inline">Ara veya sayfaya git…</span>
          <kbd className="hidden rounded-[4px] border border-line bg-surface px-1 font-sans text-[10.5px] font-medium text-ink-3 sm:inline">Ctrl K</kbd>
          <span className="sr-only sm:hidden">Ara</span>
        </button>
      </header>

      {drawer ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menü">
          <button type="button" className="absolute inset-0 animate-fade bg-ink/30" onClick={() => setDrawer(false)} aria-label="Menüyü kapat" />
          <div className="absolute inset-y-0 left-0 w-[284px] max-w-[85vw] animate-fade bg-canvas shadow-[var(--shadow-pop)]">
            <button type="button" onClick={() => setDrawer(false)} className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-[6px] text-ink-3 hover:bg-black/[0.05]" aria-label="Menüyü kapat">
              <X className="size-4" aria-hidden />
            </button>
            <SidebarContent sections={props.sections} productLabel={props.productLabel} scope={props.scope} user={props.user} onNavigate={() => setDrawer(false)} />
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
      <button type="button" className="absolute inset-0 animate-fade bg-ink/25" onClick={onClose} aria-label="Kapat" tabIndex={-1} />
      <div className="relative mx-auto mt-[12vh] w-[calc(100%-24px)] max-w-[560px] animate-rise overflow-hidden rounded-[12px] bg-surface shadow-[var(--shadow-pop)]">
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
            className="h-12 flex-1 bg-transparent text-[15px] text-ink placeholder:text-[#8a939b] focus:outline-none focus-visible:outline-none"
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
                  className={cn("flex h-9 w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[13.5px]", i === active ? "bg-[#f0f2f4] text-ink" : "text-ink-2")}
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
