import { describe, expect, it } from "vitest";
import { hasTranslation, translate } from "@/lib/i18n";
import { EXPLAIN } from "@/domain/explain/catalog";
import { parseLocale, parseTheme, themeAttr } from "@/lib/prefs";

describe("arayüz dili", () => {
  it("Türkçede metni olduğu gibi, İngilizcede sözlük karşılığını döndürür", () => {
    expect(translate("tr", "Genel bakış")).toBe("Genel bakış");
    expect(translate("en", "Genel bakış")).toBe("Overview");
  });

  it("sözlükte olmayan metin Türkçe kalır", () => {
    expect(translate("en", "Sözlükte olmayan bir metin")).toBe("Sözlükte olmayan bir metin");
  });

  it("yer tutucuları iki dilde de doldurur", () => {
    expect(translate("tr", "{n} AVM", { n: 3 })).toBe("3 AVM");
    expect(translate("en", "{n} AVM", { n: 3 })).toBe("3 malls");
  });

  it("her 'nasıl hesaplandı' açıklamasının İngilizcesi var", () => {
    const missing = Object.values(EXPLAIN).flatMap((e) => [e.title, e.formula, e.source, ...e.steps]).filter((s) => !s.startsWith("src/") && /[a-zçğıöşü]{3,}/i.test(s) && !hasTranslation(s));
    expect(missing).toEqual([]);
  });
});

describe("tercih çerezleri", () => {
  it("bilinmeyen değerlerde varsayılana döner", () => {
    expect(parseTheme("mor")).toBe("acik");
    expect(parseTheme("koyu")).toBe("koyu");
    expect(parseLocale("de")).toBe("tr");
    expect(parseLocale("en")).toBe("en");
  });

  it("sistem temasında html'e öznitelik yazılmaz", () => {
    expect(themeAttr("koyu")).toBe("dark");
    expect(themeAttr("acik")).toBe("light");
    expect(themeAttr("sistem")).toBeUndefined();
  });
});
