import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { DENSITY_COOKIE, LOCALE_COOKIE, parseDensity, parseLocale, parseTheme, THEME_COOKIE, type Density, type Locale, type ThemePref } from "@/lib/prefs";
import { makeT, type TFunc } from "./index";

/** İstek başına bir kez: dil çerezi. */
export const getLocale = cache(async (): Promise<Locale> => parseLocale((await cookies()).get(LOCALE_COOKIE)?.value));

export const getThemePref = cache(async (): Promise<ThemePref> => parseTheme((await cookies()).get(THEME_COOKIE)?.value));

export const getDensityPref = cache(async (): Promise<Density> => parseDensity((await cookies()).get(DENSITY_COOKIE)?.value));

/** Sunucu bileşenlerinde: const t = await getT(); t("Genel bakış") */
export async function getT(): Promise<TFunc> {
  return makeT(await getLocale());
}
