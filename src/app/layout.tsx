import type { Metadata } from "next";
import "./globals.css";
import { getDensityPref, getLocale, getThemePref } from "@/lib/i18n/server";
import { LocaleProvider } from "@/lib/i18n/client";
import { themeAttr } from "@/lib/prefs";

export const metadata: Metadata = {
  title: { default: "AVM Ciro Denetimi", template: "%s · AVM Ciro Denetimi" },
  description: "AVM kiracılarının dönemsel ciro beyanlarını toplayan ve belgelerle çapraz denetleyen platform.",
  robots: { index: false, follow: false },
};

/** "Sistem" teması: ilk çizimden önce işletim sisteminin tercihine bakar (yanıp sönme olmaz). */
const SYSTEM_THEME_SCRIPT = `(function(){try{var d=document.documentElement;if(!d.dataset.theme){d.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}}catch(e){}})()`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [locale, theme, density] = await Promise.all([getLocale(), getThemePref(), getDensityPref()]);
  return (
    <html lang={locale} className="h-full" data-theme={themeAttr(theme)} data-density={density === "rahat" ? "rahat" : undefined} suppressHydrationWarning>
      <head>{theme === "sistem" ? <script dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }} /> : null}</head>
      <body className="min-h-full">
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
      </body>
    </html>
  );
}
