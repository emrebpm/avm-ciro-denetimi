import { describe, expect, it } from "vitest";
import { checkDeclaration, needsConfirmation, type HistoryRow } from "@/domain/declaration-check";
import { addMonths } from "@/lib/dates";

/** 2025-01'den itibaren her ay 100.000, 2026'da %20 artışla 120.000 ve 1.000 fiş. */
function history(until: string): HistoryRow[] {
  const out: HistoryRow[] = [];
  for (let m = "2025-01-01"; m < until; m = addMonths(m, 1)) {
    const net = m.startsWith("2026") ? 120_000 : 100_000;
    out.push({ type: "aylik", start: m, net, receipts: 1_000 });
  }
  return out;
}

describe("beyan öncesi kıyas", () => {
  it("geçen ay ve geçen yılla kıyaslar, beklenene yakın tutarda uyarmaz", () => {
    const r = checkDeclaration({ type: "aylik", start: "2026-11-01", net: 121_000, receipts: 1_000, history: history("2026-11-01") });
    expect(r.level).toBe("normal");
    expect(r.comparisons.map((c) => c.key)).toEqual(["gecen_ay", "gecen_yil", "beklenen"]);
    expect(r.expected).toBeCloseTo(120_000, 0);
  });

  it("eksik sıfırı yazım hatası olarak işaretler", () => {
    const r = checkDeclaration({ type: "aylik", start: "2026-11-01", net: 12_100, history: history("2026-11-01") });
    expect(r.level).toBe("yazim_hatasi");
    expect(r.deviation).toBeLessThan(-0.85);
  });

  it("%35'ten büyük sapmayı olağandışı sayar", () => {
    expect(checkDeclaration({ type: "aylik", start: "2026-11-01", net: 70_000, history: history("2026-11-01") }).level).toBe("olagandisi");
  });

  it("sepet tutarı geçmişten çok farklıysa uyarır", () => {
    const r = checkDeclaration({ type: "aylik", start: "2026-11-01", net: 120_000, receipts: 300, history: history("2026-11-01") });
    expect(r.level).toBe("olagandisi");
    expect(r.basketDeviation).toBeGreaterThan(2);
  });

  it("geçmişi olmayan mağazada kıyas göstermez", () => {
    expect(checkDeclaration({ type: "aylik", start: "2026-11-01", net: 50_000, history: [] }).level).toBe("yok");
  });

  it("3 aylık beyanı aynı dönemin aylıklarının toplamıyla karşılaştırır", () => {
    const h = history("2026-10-01");
    expect(checkDeclaration({ type: "uc_aylik", start: "2026-07-01", net: 360_000, history: h }).level).toBe("normal");
    const r = checkDeclaration({ type: "uc_aylik", start: "2026-07-01", net: 350_000, history: h });
    expect(r.level).toBe("fark");
    expect(r.comparisons[0].value).toBe(360_000);
  });

  it("aylık beyanı eksik dönemde fark uyarısı vermez, eksik ay sayısını bildirir", () => {
    const h = history("2026-09-01");
    const r = checkDeclaration({ type: "uc_aylik", start: "2026-07-01", net: 350_000, history: h });
    expect(r.level).toBe("normal");
    expect(r.missingMonths).toBe(1);
  });

  it("geçmişi olmayan eski dönemi sonraki aylarla kıyaslar ve teyit ister", () => {
    const later: HistoryRow[] = Array.from({ length: 12 }, (_, i) => ({ type: "aylik" as const, start: addMonths("2025-01-01", i), net: i === 11 ? 21_907_233 : 12_000_000, receipts: 20_000 }));
    const r = checkDeclaration({ type: "aylik", start: "2024-12-01", net: 950_000, receipts: 12, history: later });
    expect(r.comparisons.map((c) => c.key)).toEqual(["sonraki_ay", "gelecek_yil"]);
    expect(r.level).toBe("yazim_hatasi");
    expect(needsConfirmation(r)).toBe(true);
    const ok = checkDeclaration({ type: "aylik", start: "2024-12-01", net: 12_500_000, receipts: 20_500, history: later });
    expect(needsConfirmation(ok)).toBe(false);
  });
});
