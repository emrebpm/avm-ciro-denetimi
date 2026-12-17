import { describe, expect, it } from "vitest";
import { lastSpokenWord, possessive, withPeriod } from "@/lib/tr";
import { buildNoticeText, notaryKey } from "@/domain/legal";

describe("Türkçe sayı ekleri", () => {
  it("son okunan sözcüğü bulur", () => {
    expect(lastSpokenWord("%7,0")).toBe("sıfır");
    expect(lastSpokenWord("%10,6")).toBe("altı");
    expect(lastSpokenWord("1.250")).toBe("elli");
    expect(lastSpokenWord("300")).toBe("yüz");
    expect(lastSpokenWord("20.000")).toBe("bin");
    expect(lastSpokenWord("4.000.000")).toBe("milyon");
  });

  it("iyelik ekini ünlü uyumuna göre seçer", () => {
    expect(possessive("4")).toBe("4'ü");
    expect(possessive("%7,0")).toBe("%7,0'ı");
    expect(possessive("%62")).toBe("%62'si");
    expect(possessive("%5")).toBe("%5'i");
    expect(possessive("%6")).toBe("%6'sı");
    expect(possessive("%9")).toBe("%9'u");
    expect(possessive("%40")).toBe("%40'ı");
    expect(possessive("%3")).toBe("%3'ü");
    expect(possessive("%100")).toBe("%100'ü");
    expect(possessive("0")).toBe("0'ı");
  });

  it("şirket unvanından sonra ikinci nokta koymaz", () => {
    expect(withPeriod("Tekno Nokta Elektronik A.Ş.")).toBe("Tekno Nokta Elektronik A.Ş.");
    expect(withPeriod("Kuşak Giyim Ltd. Şti")).toBe("Kuşak Giyim Ltd. Şti.");
  });
});

describe("hukuki takip metinleri", () => {
  it("aynı noter ve yevmiye numarasını yazım farkına rağmen tanır", () => {
    expect(notaryKey("Beşiktaş 5. Noterliği, yevmiye 20431")).toBe(notaryKey("beşiktaş 5. noterliği yevmiye no: 20431"));
    expect(notaryKey("Beşiktaş 5. Noterliği, yevmiye 20431")).not.toBe(notaryKey("Beşiktaş 5. Noterliği, yevmiye 20432"));
    expect(notaryKey("Beşiktaş 5. Noterliği, yevmiye 20431")).not.toBe(notaryKey("Kadıköy 3. Noterliği, yevmiye 20431"));
  });

  it("kira kalemi olan ihtarname KDV'nin hariç olduğunu yazar", () => {
    const text = buildNoticeText({
      kind: "odeme_ihtari",
      orgName: "Örnek Yönetim A.Ş.",
      mallName: "Lalezar İstanbul",
      tenantName: "Ev Sanat Ltd. Şti.",
      taxNo: "1234567890",
      taxOffice: "Kadıköy",
      brand: "Ev Sanat",
      unitCode: "D-030",
      contractNo: "S-2024-030",
      startDate: "2024-01-01",
      items: [{ label: "Kasım 2026 kira", period: "2026-11-01", due: "2026-12-15", amount: 120000, kind: "kira" }],
      interestRate: 0.4,
      noticeDays: 30,
      today: "2026-12-16",
    });
    expect(text).toContain("KDV hariçtir");
  });
});
