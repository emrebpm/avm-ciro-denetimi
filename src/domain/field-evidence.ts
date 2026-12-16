/**
 * Denetçi saha formu: kontrol listesi, sayımlar, bulgu üretimi ve kanıt bütünlüğü (konum, saat, özet).
 * Form çevrimdışı doldurulur; kayıt ağ gelince gönderilir. Sunucu kendi saatini ve fotoğrafların
 * SHA-256 özetini kaydeder; cihaz saati ile sunucu saati arasındaki fark kanıtın yanında saklanır.
 */

export const EVIDENCE_KINDS = ["gozlem", "kasa_kontrolu", "gizli_musteri", "diger"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_KIND_LABELS: Record<EvidenceKind, string> = {
  gozlem: "Yerinde gözlem (sayım)",
  kasa_kontrolu: "Kasa ve ÖKC kontrolü",
  gizli_musteri: "Gizli müşteri alışverişi",
  diger: "Diğer saha tespiti",
};

export type Answer = "evet" | "hayir" | "gozlenmedi";

export type ChecklistItem = {
  key: string;
  label: string;
  /** "hayir" cevabının ürettiği kontrol işareti. */
  finding?: { code: string; title: string; certainty: "kesin" | "guclu" | "zayif"; severity: number };
};

export const CHECKLIST: ChecklistItem[] = [
  { key: "okc", label: "ÖKC (yazar kasa) çalışıyor ve satışlar ÖKC'den geçiyor", finding: { code: "SAH-3", title: "Satış ÖKC dışında kaydediliyor", certainty: "guclu", severity: 0.7 } },
  { key: "fis", label: "Gözlenen her satışta mali fiş ya da e-Arşiv belgesi verildi", finding: { code: "SAH-1", title: "Fiş verilmeden satış gözlendi", certainty: "guclu", severity: 0.75 } },
  { key: "pos_vkn", label: "POS slipindeki unvan ve VKN kiracıya ait", finding: { code: "SAH-2", title: "Başka işletmeye ait POS cihazı kullanılıyor", certainty: "kesin", severity: 0.9 } },
  { key: "ikinci_kasa", label: "ÖKC dışında ikinci kasa, defter ya da tabletle satış kaydı yok", finding: { code: "SAH-4", title: "ÖKC dışında ikinci kasa ya da satış kaydı", certainty: "guclu", severity: 0.65 } },
  { key: "kampanya", label: "İndirim ve kampanyalar fiyat etiketlerinde görünür", finding: { code: "SAH-5", title: "Kampanya fiyatları etikette yok (iade/indirim riski)", certainty: "zayif", severity: 0.3 } },
];

export const COUNT_FIELDS: { key: string; label: string; unit: string }[] = [
  { key: "minutes", label: "Gözlem süresi", unit: "dk" },
  { key: "visitors", label: "Mağazaya giren", unit: "kişi" },
  { key: "receipts", label: "Alışveriş yapan / fiş", unit: "adet" },
  { key: "observedSales", label: "Gözlenen satış (KDV dahil)", unit: "TL" },
];

/** Bulgu kesinliğinin karne işareti: kesin ■, güçlü ◆, zayıf ▲. */
export const CERTAINTY_TONE = { kesin: "critical", guclu: "serious", zayif: "warn" } as const;

export type EvidenceFinding = { code: string; title: string; certainty: "kesin" | "guclu" | "zayif"; severity: number; message: string };

/** Kontrol listesindeki "hayır" cevaplarından bulgu üretir. */
export function evaluateEvidence(checklist: Record<string, string>, note?: string | null): EvidenceFinding[] {
  return CHECKLIST.filter((c) => c.finding && checklist[c.key] === "hayir").map((c) => ({
    ...c.finding!,
    message: `Saha tespiti: "${c.label}" sorusuna hayır${note ? `. Not: ${note.slice(0, 160)}` : ""}`,
  }));
}

/** İki koordinat arası mesafe (metre, haversine). */
export function distanceM(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type IntegrityFlag = { key: string; tone: "good" | "warn" | "serious"; text: string };

/** Kanıt bütünlüğü: konum AVM'de mi, cihaz saati doğru mu, kayıt ne kadar sonra gönderildi, fotoğraf var mı. */
export function integrityFlags(e: {
  hasLocation: boolean;
  distanceM: number | null;
  accuracyM: number | null;
  clockSkewSec: number;
  capturedAt: string;
  receivedAt: string;
  photoCount: number;
  photosReceived: number;
}): IntegrityFlag[] {
  const flags: IntegrityFlag[] = [];
  if (!e.hasLocation) flags.push({ key: "konum", tone: "warn", text: "Cihaz konumu alınamadı" });
  else if (e.distanceM == null) flags.push({ key: "konum", tone: "warn", text: "AVM koordinatı tanımlı değil: uzaklık hesaplanamadı" });
  else if (e.distanceM > 400) flags.push({ key: "konum", tone: "serious", text: `Konum AVM'ye ${Math.round(e.distanceM).toLocaleString("tr-TR")} m uzakta` });
  else if ((e.accuracyM ?? 0) > 150) flags.push({ key: "konum", tone: "warn", text: `Konum belirsiz (±${Math.round(e.accuracyM!)} m)` });
  else flags.push({ key: "konum", tone: "good", text: `AVM'de (${Math.round(e.distanceM)} m, ±${Math.round(e.accuracyM ?? 0)} m)` });
  const skew = Math.abs(e.clockSkewSec);
  flags.push(skew > 300 ? { key: "saat", tone: "warn", text: `Cihaz saati sunucudan ${Math.round(skew / 60)} dk farklı` } : { key: "saat", tone: "good", text: "Cihaz saati doğru" });
  const delayH = (Date.parse(e.receivedAt) - Date.parse(e.capturedAt)) / 3_600_000;
  if (delayH > 24) flags.push({ key: "gecikme", tone: "warn", text: `${Math.round(delayH)} saat sonra gönderildi (çevrimdışı)` });
  if (e.photoCount > e.photosReceived) flags.push({ key: "foto", tone: "warn", text: `${e.photoCount - e.photosReceived} fotoğraf henüz gelmedi` });
  else if (e.photoCount > 0) flags.push({ key: "foto", tone: "good", text: `${e.photoCount} fotoğraf, SHA-256 doğrulandı` });
  return flags;
}
