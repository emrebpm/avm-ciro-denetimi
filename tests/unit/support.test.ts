import { describe, expect, it } from "vitest";
import { awaitingSupport, canWrite, dueAt, durationLabel, outcomesFor, parseTicketCode, slaState, statusAfterMessage, ticketCode } from "@/domain/support";
import { renderSupportEmail } from "@/domain/support-mail";
import { can } from "@/lib/auth/rbac";

describe("destek: talep numarası", () => {
  it("DST- önekiyle beş haneli yazılır ve aramada çözülür", () => {
    expect(ticketCode(42)).toBe("DST-00042");
    expect(parseTicketCode("DST-00042")).toBe(42);
    expect(parseTicketCode("dst 42")).toBe(42);
    expect(parseTicketCode("#42")).toBe(42);
    expect(parseTicketCode("42")).toBe(42);
    expect(parseTicketCode("Kahve")).toBeNull();
  });
});

describe("destek: ilk yanıt hedefi", () => {
  const opened = new Date("2026-12-17T09:00:00+03:00");
  it("önceliğe göre saat eklenir", () => {
    expect(dueAt(opened, "acil").toISOString()).toBe(new Date("2026-12-17T13:00:00+03:00").toISOString());
    expect(dueAt(opened, "normal").toISOString()).toBe(new Date("2026-12-19T09:00:00+03:00").toISOString());
  });
  it("süren, aşılan ve karşılanan hedef ayrılır; denetçinin başlattığı yazışmada izlenmez", () => {
    const due = dueAt(opened, "acil");
    expect(slaState({ dueAt: due, firstResponseAt: null, status: "yeni" }, new Date("2026-12-17T12:00:00+03:00"))).toEqual({ state: "suruyor", minutesLeft: 60 });
    expect(slaState({ dueAt: due, firstResponseAt: null, status: "yeni" }, new Date("2026-12-17T14:30:00+03:00")).state).toBe("gecikti");
    expect(slaState({ dueAt: due, firstResponseAt: new Date("2026-12-17T10:00:00+03:00"), status: "inceleniyor" }, new Date()).state).toBe("karsilandi");
    expect(slaState({ dueAt: due, firstResponseAt: new Date("2026-12-17T15:00:00+03:00"), status: "cozuldu" }, new Date()).state).toBe("gecikti_karsilandi");
    expect(slaState({ dueAt: null, firstResponseAt: null, status: "bilgi_bekleniyor", origin: "denetci" }, new Date()).state).toBe("yok");
    expect(slaState({ dueAt: due, firstResponseAt: null, status: "kapandi" }, new Date("2026-12-20T00:00:00+03:00")).state).toBe("yok");
  });
  it("süre metni dakika, saat ve gün olarak kısalır", () => {
    expect(durationLabel(45)).toBe("45 dk");
    expect(durationLabel(200)).toBe("3 sa 20 dk");
    expect(durationLabel(-120)).toBe("2 sa");
    expect(durationLabel(60 * 52)).toBe("2 gün 4 sa");
  });
});

describe("destek: durum akışı", () => {
  it("denetim ekibinin yanıtı incelemeye alır ya da istenen duruma geçirir", () => {
    expect(statusAfterMessage("yeni", "destek", "mesaj")).toBe("inceleniyor");
    expect(statusAfterMessage("yeni", "destek", "mesaj", "bilgi_bekleniyor")).toBe("bilgi_bekleniyor");
    expect(statusAfterMessage("inceleniyor", "destek", "mesaj", "cozuldu")).toBe("cozuldu");
  });
  it("talep edenin yanıtı bilgi bekleyen ya da çözülmüş talebi yeniden incelemeye döndürür", () => {
    expect(statusAfterMessage("bilgi_bekleniyor", "taraf", "mesaj")).toBe("inceleniyor");
    expect(statusAfterMessage("cozuldu", "taraf", "mesaj")).toBe("inceleniyor");
    expect(statusAfterMessage("yeni", "taraf", "mesaj")).toBe("yeni");
  });
  it("iç not durumu değiştirmez (yalnız yeni talebi incelemeye alır)", () => {
    expect(statusAfterMessage("bilgi_bekleniyor", "destek", "ic_not", "cozuldu")).toBe("bilgi_bekleniyor");
    expect(statusAfterMessage("yeni", "destek", "ic_not")).toBe("inceleniyor");
  });
  it("kapanmış talebe kimse yazamaz; taraf olmayan yazamaz", () => {
    expect(canWrite("kapandi", { manage: true, party: true })).toBe(false);
    expect(canWrite("inceleniyor", { manage: false, party: false })).toBe(false);
    expect(canWrite("cozuldu", { manage: false, party: true })).toBe(true);
  });
  it("yanıt sırası: son söz talep edendeyse denetim ekibi bekleniyor", () => {
    expect(awaitingSupport({ status: "yeni", lastPartyAt: "2026-12-17T10:00:00Z", lastSupportAt: null })).toBe(true);
    expect(awaitingSupport({ status: "inceleniyor", lastPartyAt: "2026-12-17T10:00:00Z", lastSupportAt: "2026-12-17T11:00:00Z" })).toBe(false);
    expect(awaitingSupport({ status: "bilgi_bekleniyor", lastPartyAt: "2026-12-17T12:00:00Z", lastSupportAt: "2026-12-17T11:00:00Z" })).toBe(false);
  });
  it("sonuç seçenekleri konu türüne göre", () => {
    expect(outcomesFor("oneri")).toContain("planlandi");
    expect(outcomesFor("oneri")).not.toContain("kabul");
    expect(outcomesFor("bulgu")).toContain("kabul");
  });
});

describe("destek: yetki ve e-posta", () => {
  it("herkes talep açar; yalnız denetim ekibi yönetir; AVM yönetimi izler", () => {
    for (const r of ["sistem_yoneticisi", "avm_yonetimi", "finans", "denetci", "analist", "kiraci_magaza", "kiraci_merkez", "dis_denetci"] as const) expect(can(r, "destek.kullan")).toBe(true);
    expect(can("denetci", "destek.yonet")).toBe(true);
    expect(can("kiraci_merkez", "destek.yonet")).toBe(false);
    expect(can("finans", "destek.yonet")).toBe(false);
    expect(can("avm_yonetimi", "destek.izle")).toBe(true);
  });
  it("e-postaya yazışma içeriği konmaz; numara, konu ve bağlantı gider", () => {
    const m = renderSupportEmail({ kind: "yanit", ticketId: 7, subject: "Kasım farkı <itiraz>", recipientName: "Cem Aydın", from: "Ece Tunalı", url: "https://avm.example.com/destek/7" });
    expect(m.subject).toContain("DST-00007");
    expect(m.html).toContain("Kasım farkı &lt;itiraz&gt;");
    expect(m.html).not.toContain("<itiraz>");
    expect(m.text).toContain("https://avm.example.com/destek/7");
  });
});
