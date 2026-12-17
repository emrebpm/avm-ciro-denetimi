/**
 * Kullanıcı arayüz tercihleri (tema, dil). Çerezde tutulur, sunucu ilk çizimde okur;
 * böylece sayfa yanlış temayla açılıp sonra değişmez. Çerezler httpOnly değildir:
 * tarayıcı değiştirip sayfayı yeniler, gizli bilgi içermez.
 */
export const THEME_COOKIE = "tema";
export const LOCALE_COOKIE = "dil";
/** Tablo ve form satır aralığı: sık (varsayılan, ERP yoğunluğu) ya da rahat (projektör, dokunmatik). */
export const DENSITY_COOKIE = "yogunluk";
export type Density = "sik" | "rahat";
export const parseDensity = (v: string | undefined | null): Density => (v === "rahat" ? "rahat" : "sik");
/** Masaüstü kenar menüsü: geniş (varsayılan), dar (yalnız simge) ya da gizli. */
export const SIDEBAR_COOKIE = "kenar";
export type SidebarMode = "genis" | "dar" | "gizli";
export const parseSidebar = (v: string | undefined | null): SidebarMode => (v === "dar" || v === "gizli" ? v : "genis");

export type ThemePref = "acik" | "koyu" | "sistem";
export type Locale = "tr" | "en";

export const parseTheme = (v: string | undefined | null): ThemePref => (v === "koyu" || v === "sistem" ? v : "acik");
export const parseLocale = (v: string | undefined | null): Locale => (v === "en" ? "en" : "tr");

/** html etiketindeki data-theme değeri; "sistem" için öznitelik konmaz, CSS işletim sistemine bakar. */
export const themeAttr = (t: ThemePref) => (t === "koyu" ? "dark" : t === "acik" ? "light" : undefined);

/** Tarayıcıda tercih çerezini yazar (1 yıl). */
export function writePrefCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}
