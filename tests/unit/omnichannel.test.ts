import { describe, expect, it } from "vitest";
import { channelPolicy, reconcileChannels, type ChannelDefinition } from "@/domain/omnichannel";

const def = (online: boolean, kanallar?: ChannelDefinition["kanallar"]): ChannelDefinition => ({
  kdvHaric: true,
  iadeDusulur: true,
  indirimDusulur: true,
  hediyeKartiDahil: false,
  onlineSatisDahil: online,
  personelSatisiDahil: false,
  kanallar,
});

describe("omnikanal ayrıştırması", () => {
  it("varsayılan politika online satış hükmüne bağlı kanalları ayırır", () => {
    const off = channelPolicy(def(false));
    expect(off.tikla_al).toBe(true);
    expect(off.magazadan_gonderim).toBe(false);
    expect(off.online_iade_magazada).toBe(false);
    expect(off.online_genel).toBe(false);
    expect(channelPolicy(def(true)).magazadan_gonderim).toBe(true);
  });

  it("sözleşmedeki açık hüküm varsayılanı geçersiz kılar", () => {
    expect(channelPolicy(def(false, { magazadan_gonderim: true })).magazadan_gonderim).toBe(true);
    expect(channelPolicy(def(true, { paket_servis: false })).paket_servis).toBe(false);
  });

  it("ciroya dahil ama beyan dışı satış eksik beyandır", () => {
    const r = reconcileChannels([{ channel: "tikla_al", net: 42_000, orderCount: 30, inDeclaration: false, source: "eticaret_api" }], channelPolicy(def(true)));
    expect(r.underDeclared).toBe(42_000);
    expect(r.lines[0].status).toBe("eksik");
  });

  it("online satış hariçken mağazada iade edilen online sipariş beyandan düşülemez", () => {
    const r = reconcileChannels([{ channel: "online_iade_magazada", net: 8_000, orderCount: 5, inDeclaration: true, source: "eticaret_api" }], channelPolicy(def(false)));
    expect(r.underDeclared).toBe(8_000);
    expect(r.lines[0].status).toBe("eksik");
  });

  it("ciroya dahil olmayan kanal beyana eklenmişse fazla beyan (kiracı lehine) görünür", () => {
    const r = reconcileChannels([{ channel: "magazadan_gonderim", net: 50_000, orderCount: 10, inDeclaration: true, source: "eticaret_api" }], channelPolicy(def(false)));
    expect(r.underDeclared).toBe(0);
    expect(r.overDeclared).toBe(50_000);
    expect(r.lines[0].status).toBe("fazla");
  });

  it("mağazaya dokunmayan online satış bilgi amaçlıdır", () => {
    const r = reconcileChannels(
      [
        { channel: "online_genel", net: 300_000, orderCount: 200, inDeclaration: false, source: "eticaret_api" },
        { channel: "paket_servis", net: 90_000, orderCount: 220, inDeclaration: true, source: "platform_raporu" },
      ],
      channelPolicy(def(true)),
    );
    expect(r.lines.map((l) => l.status)).toEqual(["bilgi", "uyumlu"]);
    expect(r.channelSales).toBe(390_000);
    expect(r.includedSales).toBe(90_000);
    expect(r.underDeclared).toBe(0);
  });
});
