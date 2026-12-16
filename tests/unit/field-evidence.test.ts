import { describe, expect, it } from "vitest";
import { distanceM, evaluateEvidence, integrityFlags } from "@/domain/field-evidence";

describe("saha kanıtı", () => {
  it("yalnız 'hayır' cevaplarından bulgu üretir", () => {
    const f = evaluateEvidence({ okc: "evet", fis: "hayir", pos_vkn: "hayir", kampanya: "gozlenmedi" }, "3 satışta fiş yok");
    expect(f.map((x) => x.code).sort()).toEqual(["SAH-1", "SAH-2"]);
    expect(f.find((x) => x.code === "SAH-2")!.certainty).toBe("kesin");
    expect(f[0].message).toContain("3 satışta fiş yok");
    expect(evaluateEvidence({})).toEqual([]);
  });

  it("haversine uzaklığı makul", () => {
    expect(distanceM(41, 29, 41, 29)).toBe(0);
    // 0,01 derece enlem ≈ 1.112 m
    expect(distanceM(41, 29, 41.01, 29)).toBeGreaterThan(1100);
    expect(distanceM(41, 29, 41.01, 29)).toBeLessThan(1125);
  });

  const base = { hasLocation: true, distanceM: 80, accuracyM: 20, clockSkewSec: 3, capturedAt: "2026-12-10T12:00:00Z", receivedAt: "2026-12-10T12:01:00Z", photoCount: 2, photosReceived: 2 };

  it("tutarlı kayıtta tüm işaretler olağan", () => {
    expect(integrityFlags(base).every((f) => f.tone === "good")).toBe(true);
  });

  it("uzak konum ciddi, saat farkı, gecikme ve eksik fotoğraf izlenmeli", () => {
    const f = integrityFlags({ ...base, distanceM: 2300, clockSkewSec: -900, receivedAt: "2026-12-12T12:00:00Z", photosReceived: 1 });
    const tone = Object.fromEntries(f.map((x) => [x.key, x.tone]));
    expect(tone).toEqual({ konum: "serious", saat: "warn", gecikme: "warn", foto: "warn" });
  });

  it("konum yoksa ya da AVM koordinatı tanımlı değilse ayrı uyarı verir", () => {
    expect(integrityFlags({ ...base, hasLocation: false, distanceM: null }).find((x) => x.key === "konum")!.text).toContain("Cihaz konumu");
    expect(integrityFlags({ ...base, distanceM: null }).find((x) => x.key === "konum")!.text).toContain("AVM koordinatı");
  });
});
