import { describe, expect, it } from "vitest";
import { normalizePlan, parseQuestionDemo, resolvePeriod, type QueryPlan } from "@/domain/assistant/plan";

const ctx = { categories: ["Giyim", "Yeme-İçme", "Kozmetik ve Kişisel Bakım"], malls: ["Lalezar AVM", "Defne AVM"] };

describe("demo soru ayrıştırıcısı", () => {
  it("geçen yıla göre en çok düşen 5 kiracı", () => {
    const p = parseQuestionDemo("Geçen yıla göre cirosu en çok düşen 5 kiracı hangisi?", ctx)!;
    expect(p).toMatchObject({ metric: "net_ciro", grain: "kiraci", compare: "gecen_yil", rank_by: "degisim_yuzde", sort: "artan", limit: 5, period: "son_12_ay" });
  });
  it("son 3 ay m² verimi en düşük 10 mağaza: dönemdeki sayı satır sayısı sayılmaz", () => {
    const p = parseQuestionDemo("Son 3 ayda m² verimi en düşük 10 mağaza", ctx)!;
    expect(p).toMatchObject({ metric: "ciro_m2", period: "son_3_ay", limit: 10, sort: "artan", rank_by: "deger" });
  });
  it("kategori kırılımı, aylık seyir ve filtre", () => {
    expect(parseQuestionDemo("Kategorilere göre son 12 ay net ciro", ctx)).toMatchObject({ grain: "kategori", compare: "yok" });
    expect(parseQuestionDemo("Aylık net ciro seyri, geçen yılla kıyaslı", ctx)).toMatchObject({ grain: "ay", compare: "gecen_yil" });
    expect(parseQuestionDemo("Lalezar'da giyim kiracılarının cirosu", ctx)).toMatchObject({ category: "Giyim", mall: "Lalezar AVM" });
  });
  it("ilgisiz soruyu anlamaz", () => {
    expect(parseQuestionDemo("Bugün hava nasıl?", ctx)).toBeNull();
  });
});

describe("dönem çözümü", () => {
  const base = { from: null, to: null } as const;
  it("son 12 ay ve geçen yıl kıyası", () => {
    expect(resolvePeriod({ ...base, period: "son_12_ay", compare: "gecen_yil" }, "2026-11-01")).toEqual({ from: "2025-12-01", to: "2026-11-01", months: 12, cmpFrom: "2024-12-01", cmpTo: "2025-11-01" });
  });
  it("önceki dönem aynı uzunlukta", () => {
    expect(resolvePeriod({ ...base, period: "son_3_ay", compare: "onceki_donem" }, "2026-11-01")).toMatchObject({ from: "2026-09-01", cmpFrom: "2026-06-01", cmpTo: "2026-08-01" });
  });
  it("aralık son kapanan ayı aşamaz", () => {
    expect(resolvePeriod({ period: "aralik", from: "2026-06", to: "2027-02", compare: "yok" }, "2026-11-01")).toMatchObject({ from: "2026-06-01", to: "2026-11-01", months: 6 });
  });
});

describe("plan sınırları", () => {
  it("satır sayısı 1-50, kıyas yoksa değere göre", () => {
    const p = normalizePlan({ title: " x ", metric: "net_ciro", grain: "kiraci", period: "son_ay", from: "2026-01", to: null, compare: "yok", rank_by: "degisim_yuzde", sort: "azalan", limit: 500, category: " ", mall: null, brand: null, unsupported: null } as QueryPlan);
    expect(p).toMatchObject({ limit: 50, rank_by: "deger", from: null, category: null, title: "x" });
  });
});
