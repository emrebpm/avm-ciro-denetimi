"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { SIDEBAR_COOKIE, writePrefCookie, type SidebarMode } from "@/lib/prefs";
import { isTypingTarget } from "./shortcuts";

type ShellState = {
  /** Masaüstü kenar menüsü: geniş (ad ve simge), dar (yalnız simge) ya da gizli. */
  sidebar: SidebarMode;
  setSidebar: (m: SidebarMode) => void;
  /** Gizli ↔ son görünür biçim (üst çubuktaki menü düğmesi). */
  toggleHidden: () => void;
  /** Geniş ↔ dar ([ tuşu ve panel altındaki düğme). */
  toggleNarrow: () => void;
};

const Ctx = createContext<ShellState | null>(null);

/**
 * Kabuk tercihleri (kenar menüsü biçimi) tek yerde: üst çubuk, kenar menüsü ve kullanıcı menüsü aynı durumu okur.
 * Tercih çerezde tutulur; sunucu ilk çizimde okuduğu için sayfa yanlış genişlikte açılıp kaymaz.
 */
export function ShellStateProvider({ initialSidebar, children }: { initialSidebar: SidebarMode; children: ReactNode }) {
  const [sidebar, setState] = useState<SidebarMode>(initialSidebar);
  const [lastVisible, setLastVisible] = useState<Exclude<SidebarMode, "gizli">>(initialSidebar === "dar" ? "dar" : "genis");

  const setSidebar = useCallback((m: SidebarMode) => {
    setState(m);
    if (m !== "gizli") setLastVisible(m);
    writePrefCookie(SIDEBAR_COOKIE, m);
  }, []);
  const toggleHidden = useCallback(() => setSidebar(sidebar === "gizli" ? lastVisible : "gizli"), [sidebar, lastVisible, setSidebar]);
  const toggleNarrow = useCallback(() => setSidebar(sidebar === "genis" ? "dar" : "genis"), [sidebar, setSidebar]);

  // [ tuşu: menüyü daralt / genişlet (yazı alanında ve açık pencerede çalışmaz).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isTypingTarget(e.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      toggleNarrow();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleNarrow]);

  return <Ctx.Provider value={{ sidebar, setSidebar, toggleHidden, toggleNarrow }}>{children}</Ctx.Provider>;
}

export function useShell(): ShellState {
  const v = useContext(Ctx);
  if (!v) return { sidebar: "genis", setSidebar: () => {}, toggleHidden: () => {}, toggleNarrow: () => {} };
  return v;
}
