import { describe, expect, it } from "vitest";
import { buildNoticeText, claimTotals, justifiedNotices, leaseYear, parsePenaltyRate, simpleInterest } from "@/domain/legal";

describe("hukuki takip hesapları", () => {
  it("gecikme faizi basit faizdir: tutar × oran × gün / 365", () => {
    expect(simpleInterest(100_000, "2026-01-01", "2026-12-31", 0.365)).toEqual({ days: 364, interest: 36_400 });
    expect(simpleInterest(100_000, "2026-12-31", "2026-12-01", 0.4).interest).toBe(0);
  });

  it("sözleşmedeki ceza metninden oranı okur, yoksa %5", () => {
    expect(parsePenaltyRate("Aylık beyan süresinde verilmezse o ayın asgari kirasının %10'u oranında cezai şart")).toBe(0.1);
    expect(parsePenaltyRate("% 2,5 oranında")).toBe(0.025);
    expect(parsePenaltyRate(null)).toBe(0.05);
  });

  it("alacak dökümü: cezai şarta faiz işlemez, tahsilat bakiyeden düşer", () => {
    const t = claimTotals(
      {
        interestRate: 0.365,
        status: "teblig_edildi",
        items: [
          { label: "Kira", due: "2026-11-15", amount: 10_000, kind: "kira" },
          { label: "Ceza", due: "2026-11-15", amount: 1_000, kind: "ceza" },
        ],
      },
      [{ amount: 2_000, date: "2026-12-01" }],
      "2026-12-15",
    );
    expect(t.principal).toBe(10_000);
    expect(t.penalty).toBe(1_000);
    expect(t.interest).toBe(300);
    expect(t.balance).toBe(9_300);
  });

  it("kira yılı ve iki haklı ihtar (TBK 352/2)", () => {
    expect(leaseYear("2023-03-01", "2026-12-16")).toEqual({ from: "2026-03-01", to: "2027-02-28" });
    expect(leaseYear("2023-03-01", "2026-02-10")).toEqual({ from: "2025-03-01", to: "2026-02-28" });
    const n = justifiedNotices(
      "2023-03-01",
      [
        { kind: "odeme_ihtari", servedAt: "2026-05-10" },
        { kind: "odeme_ihtari", servedAt: "2026-11-10" },
        { kind: "beyan_ihtari", servedAt: "2026-11-12" },
        { kind: "odeme_ihtari", servedAt: "2026-01-10" },
      ],
      "2026-12-16",
    );
    expect(n.count).toBe(2);
    expect(n.suitUntil).toBe("2027-03-30");
  });

  it("ödeme ihtarı taslağı TBK 315 süresini ve kalemleri içerir", () => {
    const text = buildNoticeText({
      kind: "odeme_ihtari",
      orgName: "Örnek Yönetim A.Ş.",
      mallName: "Örnek AVM",
      tenantName: "Örnek Kiracı Ltd.",
      taxNo: "1234567890",
      taxOffice: "Kadıköy",
      brand: "Örnek",
      unitCode: "L-001",
      contractNo: "K-1",
      startDate: "2024-01-01",
      items: [{ label: "Ekim 2026 kira faturası", due: "2026-11-15", amount: 1_234.5, kind: "kira" }],
      interestRate: 0.4,
      noticeDays: 30,
      today: "2026-12-16",
    });
    expect(text).toContain("İHTARNAME");
    expect(text).toContain("30 gün");
    expect(text).toContain("m.315");
    expect(text).toContain("1.234,50 TL");
    expect(text).not.toContain("m.22");
  });
});
