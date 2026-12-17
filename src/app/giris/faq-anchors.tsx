"use client";

import { useEffect } from "react";

/**
 * Alt bilgideki SSS bağlantıları (#sss-1 …) ilgili soruyu açar ve odağı onun başlığına taşır (K12). Aynı bağlantıya
 * ikinci kez tıklanınca (adres değişmediği için hashchange gelmez) de çalışır.
 */
export function FaqAnchors() {
  useEffect(() => {
    const reveal = (hash: string) => {
      const id = decodeURIComponent(hash.replace(/^#/, ""));
      if (!/^sss-\d+$/.test(id)) return;
      const el = document.getElementById(id);
      if (!(el instanceof HTMLDetailsElement)) return;
      el.open = true;
      el.scrollIntoView({ block: "start", behavior: "smooth" });
      el.querySelector("summary")?.focus({ preventScroll: true });
    };
    const onHash = () => reveal(location.hash);
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#sss-"]');
      if (a) setTimeout(() => reveal(a.getAttribute("href") ?? ""), 0);
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, []);
  return null;
}
