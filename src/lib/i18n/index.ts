/**
 * Arayüz dili. Türkçe metnin kendisi anahtardır: t("Genel bakış") İngilizcede sözlükteki karşılığı,
 * karşılığı yoksa Türkçe metni döndürür. Böylece yeni ekranlar çeviri beklemeden çalışır,
 * çeviri sözlüğe eklendikçe İngilizce arayüz tamamlanır.
 *
 * Değişken: t("{n} kiracı", { n: 3 }). Sözlükteki karşılık da aynı {ad} yer tutucularını kullanır.
 * Sayı, tutar ve tarih biçimi iki dilde de Türkiye biçimidir (TL, gg.aa.yyyy).
 */
import type { Locale } from "@/lib/prefs";
import { EN } from "./en";

export type TFunc = (text: string, vars?: Record<string, string | number>) => string;

function interpolate(s: string, vars?: Record<string, string | number>) {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function translate(locale: Locale, text: string, vars?: Record<string, string | number>): string {
  const s = locale === "en" ? (EN[text] ?? text) : text;
  return interpolate(s, vars);
}

export const makeT =
  (locale: Locale): TFunc =>
  (text, vars) =>
    translate(locale, text, vars);

/** Sözlükte karşılığı olmayan metinleri bulmak için (testlerde ve geliştirmede). */
export const hasTranslation = (text: string) => text in EN;
