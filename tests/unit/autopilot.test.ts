import { describe, expect, it } from "vitest";
import { AUTO_STATUS, AUTO_STEPS, AUTO_STEP_KEYS, analysisIsStale, isResumable, lineText, nextAutoStep, RUN_STATUS } from "@/domain/wizard/autopilot";
import { makeT, hasTranslation } from "@/lib/i18n";

describe("AI ile yap koşusu", () => {
  it("adımlar sabit sırada ve tekil; sıradaki adım tamamlanan sayıdan bulunur", () => {
    expect(AUTO_STEP_KEYS).toEqual(["veri", "tahakkuk", "analiz", "kontroller", "vaka", "plan", "hukuk", "rapor", "eposta", "ozet"]);
    expect(new Set(AUTO_STEP_KEYS).size).toBe(AUTO_STEPS.length);
    expect(nextAutoStep(0)).toBe("veri");
    expect(nextAutoStep(4)).toBe("vaka");
    expect(nextAutoStep(AUTO_STEPS.length)).toBeNull();
  });

  it("analiz yalnız eskidiyse yeniden çalışır", () => {
    const run = { toMonth: "2026-11-01", finishedAt: "2026-12-16T03:00:00.000Z" };
    expect(analysisIsStale(null, "2026-11-01", null)).toBe(true);
    expect(analysisIsStale({ ...run, finishedAt: null }, "2026-11-01", null)).toBe(true);
    expect(analysisIsStale({ ...run, toMonth: "2026-10-01" }, "2026-11-01", null)).toBe(true);
    expect(analysisIsStale(run, "2026-11-01", "2026-12-16T05:00:00.000Z")).toBe(true);
    expect(analysisIsStale(run, "2026-11-01", "2026-12-15T22:00:00.000Z")).toBe(false);
    expect(analysisIsStale(run, "2026-11-01", null)).toBe(false);
  });

  it("yarım koşu 30 dakika içinde sürdürülür", () => {
    const now = Date.parse("2026-12-17T10:00:00Z");
    expect(isResumable({ status: "calisiyor", startedAt: "2026-12-17T09:45:00Z" }, now)).toBe(true);
    expect(isResumable({ status: "calisiyor", startedAt: "2026-12-17T09:20:00Z" }, now)).toBe(false);
    expect(isResumable({ status: "tamamlandi", startedAt: "2026-12-17T09:59:00Z" }, now)).toBe(false);
  });

  it("koşu satırları ve içindeki adlar İngilizceye çevrilir", () => {
    const en = makeT("en");
    expect(lineText(en, { t: "{test}: {n} şüpheli", v: { test: "Benford ve tutar örüntüsü", n: 2 } })).toBe("Benford and amount pattern: 2 suspicious");
    expect(lineText(en, { t: "Vakası açılmamış kesin bulgu yok." })).toBe("No certain findings without a case.");
    // Çevirisi olmayan değer (marka adı) olduğu gibi kalır.
    expect(lineText(en, { t: "Yeni vakalar: {list}", v: { list: "Vadi L-120" } })).toBe("New cases: Vadi L-120");
    for (const s of AUTO_STEPS) {
      expect(hasTranslation(s.title), s.title).toBe(true);
      expect(hasTranslation(s.desc), s.desc).toBe(true);
    }
    for (const s of [...Object.values(AUTO_STATUS), ...Object.values(RUN_STATUS)]) expect(hasTranslation(s.label), s.label).toBe(true);
  });
});
