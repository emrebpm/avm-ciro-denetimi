"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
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
} from "lucide-react";
import { cn } from "@/lib/utils";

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

export function Sidebar({
  sections,
  productLabel,
}: {
  sections: NavSection[];
  productLabel: string;
}) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href ||
    (href !== "/portal" && pathname.startsWith(`${href}/`));
  return (
    <div className="hidden w-[248px] shrink-0 bg-nav lg:block">
      <aside className="sticky top-0 flex h-screen flex-col text-nav-ink">
        <div className="flex h-14 items-center gap-2.5 px-5">
          <span className="flex size-7 items-center justify-center rounded-[7px] bg-brand-600">
            <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
              <path
                d="M8 22V12l8-4 8 4v10"
                fill="none"
                stroke="#fff"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path
                d="M12 22v-5h8v5"
                fill="none"
                stroke="#fff"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-white">
            {productLabel}
          </span>
        </div>
        <nav
          aria-label="Ana menü"
          className="flex-1 space-y-5 overflow-y-auto px-3 py-3"
        >
          {sections.map((s, i) => (
            <div key={i}>
              {s.title ? (
                <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-nav-ink/60">
                  {s.title}
                </p>
              ) : null}
              <ul className="space-y-0.5">
                {s.items.map((it) => {
                  const Icon = ICONS[it.icon];
                  const active = isActive(it.href);
                  return (
                    <li key={it.href}>
                      <Link
                        href={it.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-2.5 rounded-[7px] px-2.5 py-[7px] text-[13.5px] font-medium transition-colors",
                          active
                            ? "bg-nav-2 text-white"
                            : "hover:bg-nav-2/60 hover:text-white",
                        )}
                      >
                        <Icon
                          className={cn(
                            "size-[17px]",
                            active ? "text-brand-200" : "text-nav-ink/80",
                          )}
                          aria-hidden
                        />
                        <span className="flex-1">{it.label}</span>
                        {it.badge ? (
                          <span className="rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold text-white">
                            {it.badge}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-t border-white/5 px-5 py-3 text-[11.5px] text-nav-ink/60">
          Demo ortamı · v0.1 MVP
        </div>
      </aside>
    </div>
  );
}

export function MobileNav({ sections }: { sections: NavSection[] }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Ana menü"
      className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-3 py-2 lg:hidden"
    >
      {sections
        .flatMap((s) => s.items)
        .map((it) => (
          <Link
            key={it.href}
            href={it.href}
            aria-current={pathname === it.href || (it.href !== "/portal" && pathname.startsWith(`${it.href}/`)) ? "page" : undefined}
            className={cn(
              "whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-medium",
              pathname === it.href || (it.href !== "/portal" && pathname.startsWith(`${it.href}/`))
                ? "bg-brand-600 text-white"
                : "text-ink-2 hover:bg-surface-2",
            )}
          >
            {it.label}
          </Link>
        ))}
    </nav>
  );
}
