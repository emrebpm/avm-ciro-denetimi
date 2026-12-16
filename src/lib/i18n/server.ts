import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { LOCALE_COOKIE, parseLocale, parseTheme, THEME_COOKIE, type Locale, type ThemePref } from "@/lib/prefs";
import { makeT, type TFunc } from "./index";

/** İstek başına bir kez: dil çerezi. */
export const getLocale = cache(async (): Promise<Locale> => parseLocale((await cookies()).get(LOCALE_COOKIE)?.value));

export const getThemePref = cache(async (): Promise<ThemePref> => parseTheme((await cookies()).get(THEME_COOKIE)?.value));

/** Sunucu bileşenlerinde: const t = await getT(); t("Genel bakış") */
export async function getT(): Promise<TFunc> {
  return makeT(await getLocale());
}
