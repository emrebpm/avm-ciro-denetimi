import { describe, expect, it } from "vitest";
import { can, homePath, isTenantRole } from "@/lib/auth/rbac";
import { riskLevel, scoreUnitMonth } from "@/domain/risk";
import type { FindingOut } from "@/domain/analytics/types";

describe("rol bazlı yetki", () => {
  it("kiracı rolleri portala, yönetim rolleri panele gider", () => {
    expect(isTenantRole("kiraci_magaza")).toBe(true);
    expect(homePath("kiraci_merkez")).toBe("/portal");
    expect(homePath("denetci")).not.toBe("/portal");
  });

  it("kiracı denetim verisini göremez", () => {
    for (const p of ["denetim.gor", "magaza.gor", "vaka.yonet", "kural.yonet", "kullanici.yonet"] as const) {
      expect(can("kiraci_magaza", p)).toBe(false);
      expect(can("kiraci_merkez", p)).toBe(false);
    }
    expect(can("kiraci_merkez", "api_anahtari.yonet")).toBe(true);
    expect(can("kiraci_magaza", "api_anahtari.yonet")).toBe(false);
  });

  it("görevler ayrılığı: denetçi kira onaylamaz, finans kural değiştirmez", () => {
    expect(can("denetci", "kira.onayla")).toBe(false);
    expect(can("finans", "kural.yonet")).toBe(false);
    expect(can("analist", "vaka.yonet")).toBe(false);
  });
});

const finding = (o: Partial<FindingOut>): FindingOut => ({
  unitId: 1,
  month: "2026-11-01",
  ruleCode: "R09",
  certainty: "zayif",
  severity: 0.5,
  metric: null,
  threshold: null,
  gapAmount: null,
  message: "",
  details: {},
  suppressed: false,
  suppressionReason: null,
  ...o,
});

describe("risk skoru", () => {
  const base = { unitId: 1, month: "2026-11-01", declaredTurnover: 900_000, minRent: 60_000, tiers: [{ from: 0, rate: 0.08 }] };

  it("bağımsız sinyalleri 1 − Π(1 − w·s) ile birleştirir", () => {
    const r = scoreUnitMonth({
      ...base,
      findings: [finding({ ruleCode: "A", certainty: "guclu", severity: 0.5 }), finding({ ruleCode: "B", certainty: "guclu", severity: 0.4 })],
      weights: new Map([
        ["A", 0.6],
        ["B", 0.5],
      ]),
      weakRepeated: () => true,
    });
    // 1 − (1 − 0,3)(1 − 0,2) = 0,44
    expect(r.probability).toBe(44);
    expect(riskLevel(r.probability)).toBe("orta");
  });

  it("tekrarlanmayan zayıf sinyal yarı ağırlıkla sayılır", () => {
    const args = { ...base, findings: [finding({ severity: 0.8 })], weights: new Map([["R09", 0.5]]) };
    expect(scoreUnitMonth({ ...args, weakRepeated: () => true }).probability).toBe(40);
    expect(scoreUnitMonth({ ...args, weakRepeated: () => false }).probability).toBe(20);
  });

  it("kesin bulgu skoru kritik düzeye taşır ve kira kaybını hesaplar", () => {
    const r = scoreUnitMonth({
      ...base,
      findings: [finding({ ruleCode: "R02", certainty: "kesin", severity: 0.8, gapAmount: 100_000 })],
      weights: new Map([["R02", 1]]),
      weakRepeated: () => true,
    });
    expect(r.hasCertain).toBe(true);
    expect(r.probability).toBeGreaterThanOrEqual(90);
    expect(riskLevel(r.probability)).toBe("kritik");
    expect(r.estRentLoss).toBe(8_000);
  });

  it("bastırılmış bulgular skora girmez", () => {
    const r = scoreUnitMonth({ ...base, findings: [finding({ suppressed: true, severity: 1 })], weights: new Map([["R09", 1]]), weakRepeated: () => true });
    expect(r.probability).toBe(0);
  });
});
