/**
 * Ciro yeniden hesaplama ve fark: her ay için
 *
 *   yeniden hesaplanan ciro = Z raporları net toplamı
 *                           + birbiriyle örtüşebilen satış ve tahsilat kaynaklarından belgelenen en yüksek ek tutar
 *
 * Bağımsız kaynaklar (600 hesap, KDV matrahı payı, franchise raporu, royalty ve reklam fonundan geri hesap,
 * manuel liste) ayrı ayrı beyanla kıyaslanır. Denetim cirosu seçilen esasa göre belirlenir (varsayılan:
 * belgeye dayanan kaynakların en yükseği). Fark, sözleşmedeki kademeli orana göre ek ciro kirasına çevrilir.
 */
import { calculateRent, contractTurnover, round2 } from "@/domain/rent";
import type { RentTier, TurnoverDefinition } from "@/db/schema";
import type { Certainty } from "@/domain/analytics/types";
import { DOC_KINDS, docNet, normalizeDocumentNo, type AuditDoc, type DocKind } from "./documents";
import { possessive } from "@/lib/tr";
import { channelPolicy, CHANNEL_INFO, type Channel, type ChannelDefinition } from "@/domain/omnichannel";

/**
 * Ek satış belgesinin sözleşmedeki satış kanalı (B02). Kanalı olan belge, sözleşmenin kanal hükmüne (omnikanal ekranındaki
 * açık hüküm, yoksa varsayılan) göre matraha girer ya da girmez. Kanalı olmayan belge (ÖKC dışı fatura, başka unvanla
 * kesilen mağaza satışı, yemek kartı) mağazada gerçekleşen satıştır ve her zaman matraha girer.
 */
const DOC_CHANNEL: Partial<Record<DocKind, Channel>> = { paket_servis: "paket_servis" };

/** Belgenin sözleşmeye göre kira matrahına girip girmediği; hariçse nedeni. */
export function docChannelExclusion(kind: DocKind, definition: TurnoverDefinition): string | null {
  const channel = DOC_CHANNEL[kind];
  if (!channel) return null;
  return channelPolicy(definition as ChannelDefinition)[channel] ? null : `Sözleşmeye göre ${CHANNEL_INFO[channel].short.toLocaleLowerCase("tr-TR")} satışı ciroya dahil değil`;
}

export type MonthDeclared = { net: number; refunds: number; discounts: number; vat: number; cash: number; card: number; other: number };
export type MonthZ = { net: number; card: number; cash: number; other: number; days: number; openDays: number };
export type MonthBank = { posOver: number; cashExcess: number; foreignPos: number };

export type RecalcFinding = { code: string; month: string; certainty: Certainty; title: string; message: string; gap: number };

export const RECON_RULES: Record<string, { title: string; certainty: Certainty }> = {
  M01: { title: "600 Yurt İçi Satışlar beyandan yüksek", certainty: "kesin" },
  M02: { title: "610 İadeler olağandışı yüksek", certainty: "guclu" },
  M03: { title: "KDV matrahındaki mağaza payı beyandan yüksek", certainty: "guclu" },
  M04: { title: "Form Bs toplamı beyandan yüksek", certainty: "kesin" },
  M05: { title: "Royalty'den geri hesaplanan ciro beyandan yüksek", certainty: "kesin" },
  M06: { title: "Franchise raporu beyandan yüksek", certainty: "kesin" },
  M07: { title: "Reklam fonundan geri hesaplanan ciro beyandan yüksek", certainty: "guclu" },
  M08: { title: "Alış ve brüt kâr marjına göre beklenen ciro beyandan yüksek", certainty: "zayif" },
  M09: { title: "Paket servis satışları beyana girmemiş", certainty: "kesin" },
  M10: { title: "Yemek kartı tahsilatı Z'deki diğer ödemelerden yüksek", certainty: "guclu" },
  M11: { title: "Banka POS tahsilatı Z kart satışından yüksek", certainty: "kesin" },
  M12: { title: "Yatırılan nakit Z nakit satışından yüksek", certainty: "kesin" },
  M13: { title: "Başka vergi numarasına kayıtlı POS tahsilatı", certainty: "kesin" },
  M14: { title: "Başka unvanla kesilen mağaza satışları", certainty: "kesin" },
  M15: { title: "Satış sonrası iptal örüntüsü", certainty: "guclu" },
  M16: { title: "Manuel ciro listesi beyandan yüksek", certainty: "guclu" },
  M17: { title: "ÖKC dışı faturalı satışlar beyana girmemiş", certainty: "kesin" },
  M18: { title: "Nakit eşik altına bölünerek yatırılmış", certainty: "zayif" },
  M19: { title: "Satış ve tahsilat belgeleri örtüşebilir", certainty: "zayif" },
};

const COMPARE: Partial<Record<DocKind, string>> = {
  muhasebe_600: "M01",
  kdv_beyannamesi: "M03",
  ba_bs: "M04",
  royalty: "M05",
  franchise_raporu: "M06",
  reklam_fonu: "M07",
  alis_faturasi: "M08",
  manuel_liste: "M16",
};

export type Basis = "en_yuksek" | "yeniden_hesaplama" | DocKind;

export type RecalcMonth = {
  month: string;
  declared: number | null;
  declaredTurnover: number | null;
  zNet: number | null;
  zCoverage: number | null;
  /** Mağazanın açık olduğu, Z raporu gelmeyen gün sayısı. */
  zMissingDays: number | null;
  /** Yeniden hesabın başladığı tutar: Z toplamı ya da (Z kapsamı eksik ve beyan daha yüksekse) beyan. */
  recalcBase: { label: string; net: number } | null;
  additions: { kind: DocKind | "banka_pos" | "banka_nakit" | "yabanci_pos"; label: string; net: number }[];
  /** Sözleşmenin kanal hükmüyle matrah dışında kalan ek satış belgeleri (eklenmez, bilgi için gösterilir). */
  excluded: { kind: DocKind; label: string; net: number; reason: string }[];
  recalculated: number | null;
  sources: { kind: DocKind; label: string; net: number; diff: number | null; role: string }[];
  audited: number | null;
  auditedSource: string | null;
  gap: number;
  additionalTurnover: number;
  additionalRent: number;
  findings: RecalcFinding[];
};

/**
 * Ayın belgeleri (K03). Aynı tür ve karşı taraf için:
 * - belge numarası (fatura no / ETTN) olanlar numarasına göre tekilleşir: aynı numaranın son yüklemesi geçerlidir, farklı
 *   numaralı faturalar ayrı belgedir ve toplanır;
 * - numarasız belge aylık toplamdır: ikinci yükleme ya da yeni sürüm öncekinin yerine geçer (K3). Aynı mizan iki kez
 *   yüklense de kaynak tutarı değişmez;
 * - ikisi birlikte varsa aynı satışları içerebilirler: numaralıların toplamı ile numarasız aylık toplamın büyüğü alınır.
 */
export function selectMonthDocs(docs: AuditDoc[], vatRate: number): AuditDoc[] {
  const groups = new Map<string, { total: AuditDoc | null; numbered: Map<string, AuditDoc> }>();
  for (const x of docs) {
    const key = JSON.stringify([x.kind, x.counterparty?.trim().toLocaleLowerCase("tr-TR") ?? ""]);
    const g = groups.get(key) ?? { total: null, numbered: new Map<string, AuditDoc>() };
    groups.set(key, g);
    const no = normalizeDocumentNo(x.documentNo);
    if (no) {
      const prev = g.numbered.get(no);
      if (!prev || x.id > prev.id) g.numbered.set(no, x);
    } else if (!g.total || x.id > g.total.id) g.total = x;
  }
  const out: AuditDoc[] = [];
  for (const g of groups.values()) {
    const numbered = [...g.numbered.values()];
    if (!g.total) out.push(...numbered);
    else if (!numbered.length) out.push(g.total);
    else {
      const numberedNet = numbered.reduce((s, d) => s + (docNet(d, vatRate) ?? 0), 0);
      if (numberedNet >= (docNet(g.total, vatRate) ?? 0)) out.push(...numbered);
      else out.push(g.total);
    }
  }
  return out.sort((a, b) => a.id - b.id);
}

export function recalculate(args: {
  months: string[];
  declared: Map<string, MonthDeclared>;
  z: Map<string, MonthZ>;
  docs: AuditDoc[];
  bank: Map<string, MonthBank>;
  receiptFlags: Map<string, string[]>; // ay → satış sonrası iptal işaretleri
  structuring: Map<string, number>; // ay → bölünmüş yatırma günü
  vatRate: number;
  definition: TurnoverDefinition;
  termsFor: (month: string) => { minRent: number; tiers: RentTier[] };
  basis?: Basis;
}): { months: RecalcMonth[]; totals: { declared: number; audited: number; gap: number; additionalRent: number; findings: number } } {
  const basis = args.basis ?? "en_yuksek";
  const tol = (v: number) => Math.max(500, Math.abs(v) * 0.01);
  const out: RecalcMonth[] = args.months.map((month) => {
    const d = args.declared.get(month) ?? null;
    const z = args.z.get(month) ?? null;
    const docs = selectMonthDocs(args.docs.filter((x) => x.month === month), args.vatRate);
    const bank = args.bank.get(month);
    const findings: RecalcFinding[] = [];
    const declaredNet = d?.net ?? null;
    const flag = (code: string, message: string, gap: number) => findings.push({ code, month, certainty: RECON_RULES[code].certainty, title: RECON_RULES[code].title, message, gap: round2(gap) });
    const tl = (v: number) => `${Math.round(v).toLocaleString("tr-TR")}\u00a0₺`;

    // Eklemeler (ÖKC dışı satış ve banka farkları)
    const documentSources = new Map<DocKind, RecalcMonth["additions"]>();
    const documentKeys = new Set<string>();
    const excluded: RecalcMonth["excluded"] = [];
    for (const doc of docs) {
      const spec = DOC_KINDS[doc.kind];
      const net = docNet(doc, args.vatRate);
      if (net == null) continue;
      const additive = spec.role === "ek_satis" && (doc.kind !== "paket_servis" || doc.outsideOkc);
      const cardAdd = doc.kind === "yemek_karti" && doc.outsideOkc;
      if ((!additive && !cardAdd) || net <= 0) continue;
      const label = doc.counterparty ? `${spec.label} (${doc.counterparty})` : spec.label;
      // Sözleşmenin ciro tanımı bu kanalı dışarıda bırakıyorsa belge ek kira doğurmaz (B02).
      const reason = docChannelExclusion(doc.kind, args.definition);
      if (reason) {
        excluded.push({ kind: doc.kind, label, net: round2(net), reason });
        continue;
      }
      const key = JSON.stringify([doc.kind, doc.counterparty?.trim().toLocaleLowerCase("tr-TR") ?? "", round2(net), normalizeDocumentNo(doc.documentNo) ?? ""]);
      if (documentKeys.has(key)) continue;
      documentKeys.add(key);
      const source = documentSources.get(doc.kind) ?? [];
      source.push({ kind: doc.kind, label, net: round2(net) });
      documentSources.set(doc.kind, source);
    }
    const bankAdditions: RecalcMonth["additions"] = [];
    if (bank?.posOver && bank.posOver > 0) bankAdditions.push({ kind: "banka_pos", label: "Bankada olup Z'de olmayan kartlı tahsilat", net: round2(bank.posOver / (1 + args.vatRate)) });
    if (bank?.cashExcess && bank.cashExcess > 0) bankAdditions.push({ kind: "banka_nakit", label: "Z nakdini aşan yatırılan nakit", net: round2(bank.cashExcess / (1 + args.vatRate)) });
    if (bank?.foreignPos && bank.foreignPos > 0) bankAdditions.push({ kind: "yabanci_pos", label: "Başka VKN'li POS'tan geçen tahsilat", net: round2(bank.foreignPos / (1 + args.vatRate)) });
    // Dönem toplamları arasında satış/ödeme kimliği yok. Ayrı olduğu kanıtlanamayan kaynaklar toplanmaz.
    const sum = (source: RecalcMonth["additions"]) => round2(source.reduce((total, line) => total + line.net, 0));
    const alternatives = [...documentSources.values(), ...(bankAdditions.length ? [bankAdditions] : [])];
    const additions = alternatives.reduce((best, source) => sum(source) > sum(best) ? source : best, []);
    if (alternatives.length > 1) {
      // Belirsiz tutar (K03): diğer kaynakların toplamı. Ayrı satış olduğu kanıtlanırsa eklenir; o zamana kadar kiraya girmez.
      const open = round2(alternatives.reduce((s, source) => s + sum(source), 0) - sum(additions));
      flag("M19", `Satış ve tahsilat belgelerinin aynı işlemleri içerme ihtimali var. Ayrı satışlar belgelenene kadar en yüksek kaynak toplamı kullanıldı; diğer kaynaklardaki ${tl(open)} ayrı satış olduğu kanıtlanırsa eklenir.`, 0);
    }
    const addSum = additions.reduce((s, a) => s + a.net, 0);
    const zCoverage = z && z.openDays > 0 ? Math.min(1, z.days / z.openDays) : null;
    const zMissingDays = z ? Math.max(0, z.openDays - z.days) : null;
    // Hesap Z toplamından başlar. Z'si eksik gün varsa beyan da bir alt sınırdır (kiracının kendi bildirimi):
    // ikisinin büyüğü esas alınır. Eksik günler için tahmin eklenmez; ekranda ayrı satır olarak gösterilir.
    let recalcBase: RecalcMonth["recalcBase"] = null;
    if (z && (!zMissingDays || declaredNet == null || z.net >= declaredNet)) recalcBase = { label: zMissingDays ? `Z raporları (${z.days} gün)` : "Z raporları", net: round2(z.net) };
    else if (z && declaredNet != null) recalcBase = { label: `Beyan (Z ${z.days}/${z.openDays} gün, Z toplamından yüksek)`, net: round2(declaredNet) };
    else if (addSum > 0 && declaredNet != null) recalcBase = { label: "Beyan (Z raporu yok)", net: round2(declaredNet) };
    const recalculated = recalcBase ? round2(recalcBase.net + addSum) : null;

    // Bağımsız kaynaklar
    const sources: RecalcMonth["sources"] = [];
    const sumBy = (kind: DocKind) => docs.filter((x) => x.kind === kind).reduce<number | null>((s, x) => {
      const v = docNet(x, args.vatRate);
      return v == null ? s : (s ?? 0) + v;
    }, null);
    for (const kind of Object.keys(COMPARE) as DocKind[]) {
      let v = sumBy(kind);
      if (v == null) continue;
      let label: string = DOC_KINDS[kind].label;
      if (kind === "muhasebe_600") {
        const ret = sumBy("muhasebe_610");
        // İadeler düşülünce rakam artık 600 hesabın kendisi değil, net satıştır; metin bunu söylemeli.
        if (ret != null && args.definition.iadeDusulur) {
          v -= ret;
          label = "e-Defter / mizan: 600 − 610 net satış";
        }
      }
      const diff = declaredNet != null ? v - declaredNet : null;
      sources.push({ kind, label, net: round2(v), diff: diff == null ? null : round2(diff), role: DOC_KINDS[kind].role });
      if (diff != null && diff > tol(declaredNet!)) {
        const code = COMPARE[kind]!;
        const strong = kind === "alis_faturasi" && declaredNet! > 0 && v / declaredNet! > 1.3;
        flag(code, `${label}: ${tl(v)}, beyan ${tl(declaredNet!)} (fark ${tl(diff)}).`, diff);
        if (strong) findings[findings.length - 1].certainty = "guclu";
      }
    }

    // Kontroller
    const s600 = sumBy("muhasebe_600");
    const s610 = sumBy("muhasebe_610");
    if (s600 && s610 != null && d) {
      const rate610 = s610 / s600;
      const declRate = d.refunds / Math.max(1, d.net + d.refunds + d.discounts);
      if (rate610 > Math.max(0.08, declRate * 1.5)) flag("M02", `610 İadeler 600 hesabın ${possessive(`%${(rate610 * 100).toFixed(1).replace(".", ",")}`)}; beyandaki iade oranı %${(declRate * 100).toFixed(1).replace(".", ",")}.`, 0);
    }
    for (const doc of docs.filter((x) => x.kind === "paket_servis" && !docChannelExclusion(x.kind, args.definition))) {
      const net = docNet(doc, args.vatRate) ?? 0;
      if (doc.outsideOkc && declaredNet != null && z && declaredNet < z.net + net - tol(declaredNet))
        flag("M09", `${doc.counterparty ?? "Platform"} hakedişi ${tl(net)} (KDV hariç) ÖKC dışında; beyan Z toplamı + platform satışını karşılamıyor.`, Math.min(net, z.net + net - declaredNet));
    }
    const meal = docs.filter((x) => x.kind === "yemek_karti").reduce((s, x) => s + x.amount * (x.vatIncluded ? 1 : 1 + args.vatRate), 0);
    if (meal > 0 && z && meal > z.other + tol(meal)) flag("M10", `Yemek kartı / hediye çeki tahsilatı ${tl(meal)}, Z raporundaki diğer ödemeler ${tl(z.other)}.`, (meal - z.other) / (1 + args.vatRate));
    if (bank?.posOver) flag("M11", `Bankaya geçen kartlı tahsilat, aynı günlerin Z kart satışını ${tl(bank.posOver)} aşıyor.`, bank.posOver / (1 + args.vatRate));
    if (bank?.cashExcess) flag("M12", `Bankaya yatırılan nakit, Z raporundaki nakit satışı ${tl(bank.cashExcess)} aşıyor.`, bank.cashExcess / (1 + args.vatRate));
    if (bank?.foreignPos) flag("M13", `Kiracı dışındaki bir vergi numarasına kayıtlı POS'tan ${tl(bank.foreignPos)} tahsilat.`, bank.foreignPos / (1 + args.vatRate));
    for (const doc of docs.filter((x) => x.kind === "baska_unvan_fatura")) flag("M14", `${doc.counterparty ?? "Başka şirket"} adına kesilen mağaza satışı: ${tl(docNet(doc, args.vatRate) ?? 0)}.`, docNet(doc, args.vatRate) ?? 0);
    const eInv = documentSources.has("e_fatura") ? sum(documentSources.get("e_fatura")!) : 0;
    if (eInv && declaredNet != null && z && declaredNet < z.net + eInv - tol(declaredNet)) flag("M17", `ÖKC dışı faturalı satış ${tl(eInv)}; beyan Z toplamı + faturaları karşılamıyor.`, z.net + eInv - declaredNet);
    for (const f of args.receiptFlags.get(month) ?? []) flag("M15", `Fiş dökümü: ${f}.`, 0);
    const st = args.structuring.get(month);
    if (st) flag("M18", `${st} gün nakit, bildirim eşiklerinin hemen altında birden fazla parçaya bölünerek yatırılmış.`, 0);

    // Denetim cirosu
    const RANK: Record<Certainty, number> = { kesin: 3, guclu: 2, zayif: 1 };
    const candidates: { source: string; value: number; rank: number }[] = [];
    if (recalculated != null) candidates.push({ source: "Yeniden hesaplama (matrah + ek satış dayanağı)", value: recalculated, rank: 3 });
    for (const s of sources) if (s.role === "kaynak") candidates.push({ source: s.label, value: s.net, rank: RANK[RECON_RULES[COMPARE[s.kind]!]?.certainty ?? "zayif"] });
    type Pick = { source: string; value: number } | null;
    let chosen: Pick = null;
    if (basis === "en_yuksek" && candidates.length) {
      // Yuvarlama düzeyindeki farklarda (binde 1, en az 100 TL) güvenilirliği yüksek kaynak seçilir.
      const top = Math.max(...candidates.map((c) => c.value));
      const near = candidates.filter((c) => c.value >= top - Math.max(100, Math.abs(top) * 0.001));
      chosen = near.reduce((a, b) => (b.rank > a.rank || (b.rank === a.rank && b.value > a.value) ? b : a));
    } else if (basis === "yeniden_hesaplama") chosen = recalculated != null ? candidates[0] : null;
    else {
      const s = sources.find((x) => x.kind === basis && x.role === "kaynak");
      chosen = s ? { source: s.label, value: s.net } : null;
    }
    const gap = chosen && declaredNet != null ? Math.max(0, chosen.value - declaredNet) : 0;
    let declaredTurnover: number | null = null;
    let additionalRent = 0;
    if (d) {
      declaredTurnover = contractTurnover({ net: d.net, refunds: d.refunds, discounts: d.discounts }, args.definition);
      if (gap > 0) {
        const t = args.termsFor(month);
        additionalRent = calculateRent(declaredTurnover + gap, t.minRent, t.tiers).payableRent - calculateRent(declaredTurnover, t.minRent, t.tiers).payableRent;
      }
    }
    return {
      month,
      declared: declaredNet == null ? null : round2(declaredNet),
      declaredTurnover: declaredTurnover == null ? null : round2(declaredTurnover),
      zNet: z ? round2(z.net) : null,
      zCoverage: zCoverage == null ? null : Math.round(zCoverage * 1000) / 1000,
      zMissingDays,
      recalcBase,
      additions,
      excluded,
      recalculated,
      sources,
      audited: chosen ? round2(chosen.value) : null,
      auditedSource: chosen?.source ?? null,
      gap: round2(gap),
      additionalTurnover: round2(gap),
      additionalRent: round2(additionalRent),
      findings,
    };
  });
  return {
    months: out,
    totals: {
      declared: round2(out.reduce((s, m) => s + (m.declared ?? 0), 0)),
      audited: round2(out.reduce((s, m) => s + (m.audited ?? m.declared ?? 0), 0)),
      gap: round2(out.reduce((s, m) => s + m.gap, 0)),
      additionalRent: round2(out.reduce((s, m) => s + m.additionalRent, 0)),
      findings: out.reduce((s, m) => s + m.findings.length, 0),
    },
  };
}
