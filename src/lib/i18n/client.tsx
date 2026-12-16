"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Locale } from "@/lib/prefs";
import { makeT, type TFunc } from "./index";

const LocaleContext = createContext<Locale>("tr");

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export const useLocale = () => useContext(LocaleContext);

/** İstemci bileşenlerinde: const t = useT(); */
export function useT(): TFunc {
  const locale = useLocale();
  return useMemo(() => makeT(locale), [locale]);
}
