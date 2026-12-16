import { describe, expect, it } from "vitest";
import { nextCaseStep, suggestDocuments } from "@/domain/case-flow";

const today = "2026-12-16";

describe("vaka akışı: sıradaki adım", () => {
  it("açık vakada önce belge istenir", () => {
    expect(nextCaseStep({ status: "acik", docs: [], eventKinds: ["olusturuldu"], today })?.step).toBe("belge");
  });
  it("süresi dolmamış talepte beklenir, kalan gün verilir", () => {
    const n = nextCaseStep({ status: "belge_istendi", docs: [{ status: "beklemede", due_date: "2026-12-20" }], eventKinds: [], today });
    expect(n?.step).toBe("bekle");
    expect(n?.daysLeft).toBe(4);
  });
  it("süresi geçen talepte yerinde denetim önerilir", () => {
    const n = nextCaseStep({ status: "belge_istendi", docs: [{ status: "beklemede", due_date: "2026-12-10" }], eventKinds: [], today });
    expect(n?.step).toBe("yerinde");
    expect(n?.vars).toEqual({ n: 6 });
  });
  it("yanıtlanan talepten ve yerinde denetimden sonra karar", () => {
    expect(nextCaseStep({ status: "belge_istendi", docs: [{ status: "yanitlandi", due_date: "2026-12-10" }], eventKinds: [], today })?.step).toBe("karar");
    expect(nextCaseStep({ status: "yerinde_denetim", docs: [{ status: "beklemede", due_date: "2026-12-20" }], eventKinds: ["yerinde_denetim"], today })?.step).toBe("karar");
  });
  it("kısmen yanıtlanan talepte kalan belgeler beklenir; süre dolunca yerinde denetim", () => {
    expect(nextCaseStep({ status: "belge_istendi", docs: [{ status: "kismen", due_date: "2026-12-20" }], eventKinds: [], today })?.step).toBe("bekle");
    expect(nextCaseStep({ status: "belge_istendi", docs: [{ status: "kismen", due_date: "2026-12-10" }], eventKinds: [], today })?.step).toBe("yerinde");
  });
  it("kapalı vakada adım yok", () => {
    expect(nextCaseStep({ status: "kapandi", docs: [], eventKinds: [], today })).toBeNull();
  });
});

describe("önerilen belgeler", () => {
  it("bulgu yoksa Z raporu ve POS ekstresi", () => {
    expect(suggestDocuments([])).toEqual(["z_raporlari", "pos_ekstresi"]);
  });
  it("Z sayaç boşluğunda mali hafıza, dönem farkında KDV beyannamesi", () => {
    expect(suggestDocuments(["R04"])).toEqual(["z_raporlari", "mali_hafiza"]);
    expect(suggestDocuments(["R24", "R01"])).toEqual(["pos_ekstresi", "kdv_beyannamesi"]);
  });
  it("istatistiksel kurallarda temel set, sıra sabit", () => {
    expect(suggestDocuments(["R09", "R14"])).toEqual(["z_raporlari", "pos_ekstresi", "e_arsiv"]);
  });
});
