import { describe, expect, it } from "vitest";
import {
  digestHeadline,
  formatPhone,
  isoWeekKey,
  nextReminderDay,
  normalizePhone,
  reminderParams,
  reminderStage,
  reminderText,
  renderDigestEmail,
  weekRangeLabel,
  type WeeklyDigest,
} from "@/domain/notify/messages";

const digest: WeeklyDigest = {
  userName: "Selin",
  malls: ["Lalezar AVM"],
  from: "2026-12-09",
  to: "2026-12-15",
  risky: 3,
  missing: 2,
  items: [
    { key: "riskli", count: 3, title: "{n} kiracı yüksek riskte", detail: "Kasım 2026: Vadi & <Kahve>", href: "/denetim", tone: "kritik" },
    { key: "eksik", count: 2, title: "{n} beyan eksik", href: "/beyanlar", tone: "uyari" },
  ],
  kpi: { label: "Kasım 2026 net ciro", value: "₺519.083.265" },
};

describe("haftalık özet", () => {
  it("başlık örnekteki gibi", () => {
    expect(digestHeadline(digest)).toBe("Bu hafta 3 kiracı riskli, 2 beyan eksik");
    expect(digestHeadline({ risky: 0, missing: 0, items: [] })).toBe("Bu hafta bekleyen önemli iş yok");
    expect(digestHeadline({ risky: 0, missing: 0, items: digest.items.slice(1) })).toBe("Bu hafta bakmanız gereken işler var");
  });

  it("hafta aralığı ve ISO hafta anahtarı", () => {
    expect(weekRangeLabel("2026-12-09", "2026-12-15")).toBe("9–15 Aralık 2026");
    expect(weekRangeLabel("2026-11-28", "2026-12-04")).toBe("28 Kasım – 4 Aralık 2026");
    expect(weekRangeLabel("2026-12-28", "2027-01-03")).toBe("28 Aralık 2026 – 3 Ocak 2027");
    expect(isoWeekKey("2026-12-21")).toBe("2026-H52");
    expect(isoWeekKey("2026-12-27")).toBe("2026-H52");
    expect(isoWeekKey("2027-01-04")).toBe("2027-H01");
    expect(isoWeekKey("2026-01-01")).toBe("2026-H01");
  });

  it("e-posta: tek tıkla ekran bağlantısı, kaçış, düz metin", () => {
    const m = renderDigestEmail(digest, { baseUrl: "https://avm.bpmturkey.com/", settingsUrl: "/hesap" });
    expect(m.subject).toBe("Bu hafta 3 kiracı riskli, 2 beyan eksik · Haftalık özet 9–15 Aralık 2026");
    expect(m.html).toContain('href="https://avm.bpmturkey.com/denetim"');
    expect(m.html).toContain('href="https://avm.bpmturkey.com/beyanlar"');
    expect(m.html).toContain("Vadi &amp; &lt;Kahve&gt;");
    expect(m.html).not.toContain("<Kahve>");
    expect(m.text).toContain("- 3 kiracı yüksek riskte (Kasım 2026: Vadi & <Kahve>): https://avm.bpmturkey.com/denetim");
    expect(m.text).toContain("Almak istemiyorsanız: https://avm.bpmturkey.com/hesap");
  });

  it("boş veritabanında da e-posta üretir", () => {
    const m = renderDigestEmail({ ...digest, risky: 0, missing: 0, items: [], kpi: null, malls: [] }, { baseUrl: "http://localhost:3000" });
    expect(m.html).toContain("Bu hafta bekleyen önemli iş yok");
    expect(m.text).toContain("Bu hafta bekleyen önemli iş yok.");
  });
});

describe("beyan hatırlatması", () => {
  it("aşamalar: 3 gün kala, son gün, 1 gün gecikince", () => {
    expect(reminderStage("2026-12-10", "2026-12-07")).toBe("3_gun");
    expect(reminderStage("2026-12-10", "2026-12-10")).toBe("son_gun");
    expect(reminderStage("2026-12-10", "2026-12-11")).toBe("gecikti");
    expect(reminderStage("2026-12-10", "2026-12-08")).toBeNull();
    expect(reminderStage("2026-12-10", "2026-12-12")).toBeNull();
    expect(nextReminderDay("2026-12-10", "2026-12-08")).toEqual({ day: "2026-12-10", stage: "son_gun" });
    expect(nextReminderDay("2026-12-10", "2026-12-12")).toBeNull();
  });

  it("şablon değişkenleri ve SMS metni", () => {
    const p = reminderParams({ brand: "Lale Kozmetik", unitCode: "L-020", periodLabel: "Kasım 2026", due: "2026-12-10", stage: "son_gun" });
    expect(p).toEqual(["Lale Kozmetik L-020", "Kasım 2026", "bugün (10 Aralık 2026)"]);
    expect(reminderText(p, "https://avm.bpmturkey.com/portal/beyan")).toBe(
      "Merhaba, Lale Kozmetik L-020 mağazanızın Kasım 2026 ciro beyanı için son gün bugün (10 Aralık 2026). Beyan: https://avm.bpmturkey.com/portal/beyan",
    );
  });

  it("telefon numarası", () => {
    for (const v of ["0532 123 45 67", "5321234567", "+90 532 123 45 67", "905321234567", "0090 532 123 4567"]) expect(normalizePhone(v)).toBe("+905321234567");
    expect(normalizePhone("0212 123 45 67")).toBeNull();
    expect(normalizePhone("123")).toBeNull();
    expect(formatPhone("+905321234567")).toBe("+90 532 123 45 67");
  });
});
