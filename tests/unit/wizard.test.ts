import { describe, expect, it } from "vitest";
import { BASE_SCENARIO, parseScenario, simulateLease, simulatePortfolio, type SimLease } from "@/domain/wizard/simulate";
import { matchStore, parseIntent, parseTenantTopic } from "@/domain/wizard/qa";
import { personaFor, resolveStep } from "@/domain/wizard/personas";
import { requestMonths } from "@/domain/wizard/narrative";
import { draftSha } from "@/domain/wizard/draft-hash";
import { can } from "@/lib/auth/rbac";

const lease = (net: number[], over: Partial<SimLease> = {}): SimLease => ({
  leaseId: 1,
  label: "Test L-1",
  category: "giyim",
  months: net.map((n, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}-01`, net: n })),
  minRent: 100_000,
  tiers: [{ from: 0, rate: 0.08 }],
  gap12: 0,
  ...over,
});

describe("senaryo simülasyonu", () => {
  it("temel senaryoda kira değişmez", () => {
    const r = simulateLease(lease([1_000_000, 2_000_000]), BASE_SCENARIO);
    expect(r.delta).toBe(0);
    // 1 mn → ciro kirası 80 bin < asgari 100 bin; 2 mn → 160 bin.
    expect(r.rent).toBe(260_000);
    expect(r.monthsAbove).toBe(1);
  });

  it("oran 1 puan artınca yalnız asgari kiranın üstündeki ay etkilenir", () => {
    const r = simulateLease(lease([1_000_000, 2_000_000]), { ...BASE_SCENARIO, ratePoints: 1 });
    // 1 mn × %9 = 90 bin (asgari 100 bin kalır); 2 mn × %9 = 180 bin.
    expect(r.rentAfter).toBe(280_000);
    expect(r.delta).toBe(20_000);
  });

  it("eksik beyanın düzeltilmesi aylara eşit dağıtılır", () => {
    const r = simulateLease(lease(Array(12).fill(2_000_000), { gap12: 1_200_000 }), { ...BASE_SCENARIO, gapRecovery: 1 });
    expect(r.turnoverAfter - r.turnover).toBe(1_200_000);
    expect(r.delta).toBeCloseTo(96_000, 0);
  });

  it("portföy özeti kritik kira/ciro oranını sayar", () => {
    const s = simulatePortfolio([lease([500_000]), lease([5_000_000], { leaseId: 2 })], { ...BASE_SCENARIO, minRentPct: 0.5 }, () => 0.15);
    expect(s.leases).toBe(2);
    // 500 bin ciroda kira 100 bin → %20; asgari %50 artınca %30.
    expect(s.stressed).toBe(1);
    expect(s.stressedAfter).toBe(1);
    expect(s.delta).toBe(50_000);
  });

  it("URL parametrelerini sınırlar içinde okur", () => {
    const p = new URLSearchParams("oran=9&asgari=-80&ciro=5,5&duzeltme=abc");
    expect(parseScenario((k) => p.get(k))).toEqual({ ratePoints: 5, minRentPct: -0.5, turnoverPct: 0.055, gapRecovery: 0 });
  });
});

describe("soru-cevap niyeti", () => {
  const stores = [
    { leaseId: 24, brand: "Vadi", unit: "L-120" },
    { leaseId: 3, brand: "Kahve Durağı", unit: "DF-02" },
  ];
  const ctx = { stores, categories: ["Giyim", "Yeme-içme"] };

  it("mağaza adı geçen soruyu mağaza dosyasına yönlendirir", () => {
    expect(parseIntent("Vadi neden riskli?", ctx)).toMatchObject({ intent: "neden", store: "Vadi L-120" });
    expect(parseIntent("l120 ne durumda", ctx).intent).toBe("neden");
  });

  it("“neden riskli” içindeki “en riskli”yi saymaz, gerçek “en riskli”yi sayar", () => {
    expect(parseIntent("En riskli 7 mağaza hangisi?", ctx)).toMatchObject({ intent: "en_riskli", n: 7 });
    expect(parseIntent("Hangi mağaza neden riskli olabilir?", ctx).intent).toBe("en_riskli");
  });

  it("konu sözcüklerini tanır", () => {
    expect(parseIntent("Z raporu gelmeyen mağazalar", ctx).intent).toBe("z_eksik");
    expect(parseIntent("Ne yapmalıyız?", ctx).intent).toBe("ne_yapmali");
    expect(parseIntent("Vadesi geçen kira borcu olanlar", ctx).intent).toBe("odeme");
    expect(parseIntent("Yeme-içme kategorisi nasıl?", ctx)).toMatchObject({ intent: "kategori", category: "Yeme-içme" });
    expect(parseIntent("2025 yılında en yüksek m2 verimi", ctx)).toMatchObject({ intent: "sorgu", n: 5 });
  });

  it("birim kodunu ve marka adını eşler", () => {
    expect(matchStore("DF 02 için belge", stores)?.leaseId).toBe(3);
    expect(matchStore("kahve durağı ne yaptı", stores)?.leaseId).toBe(3);
    expect(matchStore("genel durum", stores)).toBeNull();
  });

  it("kiracı sorusunu konuya bağlar", () => {
    expect(parseTenantTopic("Geç beyan edersem ne olur?")).toBe("ceza");
    expect(parseTenantTopic("Yanlış beyanı nasıl düzeltirim")).toBe("duzelt");
    expect(parseTenantTopic("Z raporu nereye yüklenir")).toBe("belge");
    expect(parseTenantTopic("kiram neden bu kadar")).toBe("kira");
    expect(parseTenantTopic("merhaba")).toBeNull();
  });
});

describe("rol görünümleri", () => {
  it("kiracı ve dış denetçi sihirbazı görmez", () => {
    expect(personaFor("kiraci_magaza")).toBeNull();
    expect(personaFor("dis_denetci")).toBeNull();
    expect(can("kiraci_merkez", "sihirbaz.kullan")).toBe(false);
  });

  it("analist taslak hazırlar ama onaylayamaz", () => {
    expect(personaFor("analist")?.canApprove).toBe(false);
    expect(can("analist", "sihirbaz.kullan")).toBe(true);
    expect(can("analist", "sihirbaz.onayla")).toBe(false);
    expect(can("denetci", "sihirbaz.onayla")).toBe(true);
  });

  it("görünümde olmayan adım ilk adıma döner", () => {
    const p = personaFor("avm_yonetimi")!;
    expect(resolveStep(p, "derin")).toBe(p.steps[0]);
    expect(resolveStep(p, "rapor")).toBe("rapor");
  });
});

describe("yazışma ve onay", () => {
  it("belge talebi ilk işaret ayından başlar, işaret yoksa son 3 ay", () => {
    const sig = (lastPeriod: string | null) => ({ lastPeriod }) as never;
    expect(requestMonths({ signals: [sig("2026-06-01"), sig("2026-09-01")] }, "2026-11-01")).toEqual(["2026-06-01", "2026-11-01"]);
    expect(requestMonths({ signals: [sig("2024-01-01")] }, "2026-11-01")).toEqual(["2026-09-01", "2026-11-01"]);
    expect(requestMonths({ signals: [] }, "2026-11-01")).toEqual(["2026-09-01", "2026-11-01"]);
  });

  it("onay özeti içerik değişince değişir, ek sırasından etkilenmez", () => {
    const d = { subject: "Konu", body: "Metin", recipients: ["a@b.com"], cc: [], attachments: ["rapor_docx", "sunum_pptx"] };
    expect(draftSha(d)).toBe(draftSha({ ...d, attachments: ["sunum_pptx", "rapor_docx"] }));
    expect(draftSha(d)).not.toBe(draftSha({ ...d, body: "Metin." }));
    expect(draftSha(d)).not.toBe(draftSha({ ...d, recipients: ["c@d.com"] }));
  });
});
