"use client";

import { useT } from "@/lib/i18n/client";

/** Metni seçili arayüz diline çevirir (sözlükte yoksa olduğu gibi). Sunucu bileşenlerinden de kullanılabilir. */
export function Tx({ children, vars }: { children: string; vars?: Record<string, string | number> }) {
  const t = useT();
  return <>{t(children, vars)}</>;
}
