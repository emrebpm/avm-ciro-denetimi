import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hasTranslation } from "@/lib/i18n";

/** Kaynak dosyadaki t("…") çağrılarının Türkçe anahtarları (çok satırlı çağrılar dahil). */
function keysOf(file: string) {
  const src = readFileSync(join(process.cwd(), file), "utf8");
  return [...src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);
}

describe("açılış sayfası ve giriş kartı", () => {
  it("ekrandaki her metnin İngilizcesi var", () => {
    const keys = ["src/app/giris/landing.tsx", "src/app/giris/login-form.tsx", "src/app/giris/page.tsx", "src/app/giris/demo-start.tsx"].flatMap(keysOf);
    expect(keys.length).toBeGreaterThan(80);
    expect(keys.filter((k) => !hasTranslation(k))).toEqual([]);
  });

  it("sayfadaki ürün ekranları repoda", () => {
    const src = readFileSync(join(process.cwd(), "src/app/giris/landing.tsx"), "utf8") + readFileSync(join(process.cwd(), "src/app/giris/page.tsx"), "utf8");
    const files = [...src.matchAll(/"\/giris\/acilis\/([\w.-]+)"/g)].map((m) => m[1]);
    // Genel bakış (koyu tema), kiracı portalı ve paylaşım görseli.
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const f of files) expect(() => readFileSync(join(process.cwd(), "public/giris/acilis", f)), f).not.toThrow();
  });
});
