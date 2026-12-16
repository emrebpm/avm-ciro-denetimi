/**
 * Omnikanal satış ayrıştırması: mağazaya dokunan online ve dijital kanalların, sözleşmedeki ciro
 * tanımına göre kira matrahına dahil olup olmadığını belirler ve kiracının beyanıyla karşılaştırır.
 *
 * Kanal tutarları KDV hariç nettir. `inDeclaration` kiracının bu tutarı aylık beyanına dahil edip
 * etmediğini (iade kanalında: beyandan düşüp düşmediğini) gösterir.
 *
 * Sözleşmede kanal bazında açık hüküm yoksa varsayılanlar:
 *  - Tıkla-al, mağazada sipariş (merkezden teslim), QR sipariş, paket servis: mağazada gerçekleşen satıştır, dahil.
 *  - Mağaza stoğundan gönderim: sözleşmedeki "online satış dahil" hükmüne bağlı.
 *  - Mağazada iade edilen online sipariş: yalnız online satış ciroya dahilse beyandan düşülebilir.
 *  - Mağazaya dokunmayan online satış: açık hüküm yoksa hariç (bilgi amaçlı izlenir).
 */
import type { TurnoverDefinition } from "@/db/schema";

export const CHANNELS = ["tikla_al", "magazadan_gonderim", "magazada_siparis", "qr_siparis", "paket_servis", "online_iade_magazada", "online_genel"] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_INFO: Record<Channel, { label: string; short: string; kind: "satis" | "iade"; hint: string }> = {
  tikla_al: { label: "Tıkla-al (online sipariş, mağazadan teslim)", short: "Tıkla-al", kind: "satis", hint: "Müşteri online öder ya da mağazada öder, ürünü mağazadan alır" },
  magazadan_gonderim: { label: "Mağaza stoğundan kargo", short: "Mağazadan gönderim", kind: "satis", hint: "Online sipariş mağaza stoğundan hazırlanıp gönderilir" },
  magazada_siparis: { label: "Mağazada sipariş, merkezden teslim", short: "Mağazada sipariş", kind: "satis", hint: "Mağazada tablet/kasa ile alınan, depodan eve gönderilen sipariş" },
  qr_siparis: { label: "QR ile sipariş", short: "QR sipariş", kind: "satis", hint: "Masa ya da raf QR kodu ile uygulama üzerinden sipariş ve ödeme" },
  paket_servis: { label: "Paket servis platformu", short: "Paket servis", kind: "satis", hint: "Yemek platformu siparişi, mağaza mutfağından çıkar (komisyon düşülmeden)" },
  online_iade_magazada: { label: "Online siparişin mağazada iadesi", short: "Mağazada online iade", kind: "iade", hint: "Online alınan ürün mağazaya iade edilir; tutar mağaza cirosundan düşülebilir mi?" },
  online_genel: { label: "Mağazaya dokunmayan online satış", short: "Diğer online", kind: "satis", hint: "Merkez depodan gönderilen, mağazayla ilgisi olmayan online satış" },
};

export type ChannelPolicy = Record<Channel, boolean>;
export type ChannelDefinition = TurnoverDefinition & { kanallar?: Partial<Record<Channel, boolean>> };

/** Sözleşmenin kanal politikası: açık hüküm varsa o, yoksa varsayılan. */
export function channelPolicy(def: ChannelDefinition): ChannelPolicy {
  const online = def.onlineSatisDahil;
  const base: ChannelPolicy = {
    tikla_al: true,
    magazadan_gonderim: online,
    magazada_siparis: true,
    qr_siparis: true,
    paket_servis: true,
    online_iade_magazada: online,
    online_genel: false,
  };
  return { ...base, ...(def.kanallar ?? {}) };
}

/** Sözleşmede açıkça yazılan kanallar (varsayılan dışı). */
export const explicitChannels = (def: ChannelDefinition) => new Set(Object.keys(def.kanallar ?? {}) as Channel[]);

export type ChannelRow = { channel: Channel; net: number; orderCount: number; inDeclaration: boolean; source: string };

export type ChannelLine = ChannelRow & {
  /** Sözleşmeye göre ciroya dahil mi (iade kanalında: beyandan düşülebilir mi). */
  contractIncluded: boolean;
  /** Kira matrahına etkisi: pozitif = eksik beyan, negatif = fazla beyan. */
  effect: number;
  status: "uyumlu" | "eksik" | "fazla" | "bilgi";
};

export type ChannelReconciliation = {
  lines: ChannelLine[];
  /** Beyana eklenmesi gereken tutar (eksik beyan). */
  underDeclared: number;
  /** Beyandan çıkarılabilecek tutar (fazla beyan). */
  overDeclared: number;
  /** Kanallardaki toplam satış (iade hariç). */
  channelSales: number;
  /** Sözleşmeye göre ciroya dahil kanal satışı. */
  includedSales: number;
};

export function reconcileChannels(rows: ChannelRow[], policy: ChannelPolicy): ChannelReconciliation {
  const lines: ChannelLine[] = rows.map((r) => {
    const included = policy[r.channel];
    const kind = CHANNEL_INFO[r.channel].kind;
    let effect = 0;
    let status: ChannelLine["status"] = "uyumlu";
    if (kind === "satis") {
      if (included && !r.inDeclaration) {
        effect = r.net;
        status = "eksik";
      } else if (!included && r.inDeclaration) {
        effect = -r.net;
        status = "fazla";
      } else if (!included) status = "bilgi";
    } else {
      // İade: beyandan düşülmüşse (inDeclaration) ama sözleşme izin vermiyorsa eksik beyandır.
      if (!included && r.inDeclaration) {
        effect = r.net;
        status = "eksik";
      } else if (included && !r.inDeclaration) {
        effect = -r.net;
        status = "fazla";
      }
    }
    return { ...r, contractIncluded: included, effect: round2(effect), status };
  });
  const sales = lines.filter((l) => CHANNEL_INFO[l.channel].kind === "satis");
  return {
    lines,
    underDeclared: round2(lines.filter((l) => l.effect > 0).reduce((a, l) => a + l.effect, 0)),
    overDeclared: round2(-lines.filter((l) => l.effect < 0).reduce((a, l) => a + l.effect, 0)),
    channelSales: round2(sales.reduce((a, l) => a + l.net, 0)),
    includedSales: round2(sales.filter((l) => l.contractIncluded).reduce((a, l) => a + l.net, 0)),
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;
