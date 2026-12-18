/**
 * Z raporu fotoğrafından okunan değerlerin denetimi.
 *
 * Okuma (yapay zekâ ya da demo benzetimi) ham değerleri verir; bu modül onları forma yazılacak
 * metne çevirir ve kullanıcıya gösterilecek uyarıları üretir: kasa aritmetiği, tarih, kayıtlı cihaz,
 * cihazın önceki raporlarıyla sıra. Kayıt yine kullanıcının "Kaydet" demesiyle olur.
 */
import { possessive } from "@/lib/tr";
import { z } from "zod";

/**
 * Yapay zekânın dolduracağı şema. Yapılandırılmış çıktı sınırları (min/max, desen) desteklemediği için
 * şema serbest tutulur; sınırlar normalizeZRead'de uygulanır.
 */
export const ZReadSchema = z.object({
  z_raporu_mu: z.boolean().describe("Fotoğrafta bir ÖKC Z raporu (gün sonu mali raporu) varsa true"),
  cihaz_seri_no: z.string().nullable().describe("Yazarkasanın mali sicil / seri numarası (ör. 'FT 40012345'); okunamıyorsa null"),
  tarih: z.string().nullable().describe("Raporun tarihi, YYYY-AA-GG; okunamıyorsa null"),
  z_no: z.number().nullable().describe("Z numarası (Z NO)"),
  fis_adedi: z.number().nullable().describe("Mali fiş sayısı"),
  kumulatif_toplam: z.number().nullable().describe("Kümülatif toplam (cihazın ilk günden bugüne toplamı)"),
  toplam_kdv_dahil: z.number().nullable().describe("Günün KDV dahil satış toplamı (TOPLAM)"),
  kdv_haric_toplam: z.number().nullable().describe("KDV hariç toplam (matrahların toplamı)"),
  kdv_toplam: z.number().nullable().describe("Toplam KDV (TOPKDV)"),
  nakit: z.number().nullable().describe("Nakit tahsilat"),
  kart: z.number().nullable().describe("Kredi/banka kartı tahsilatı"),
  diger: z.number().nullable().describe("Diğer tahsilat (yemek kartı, hediye çeki vb.)"),
  iade: z.number().nullable().describe("İade toplamı"),
  iptal_adedi: z.number().nullable().describe("İptal edilen fiş sayısı"),
  not: z.string().nullable().describe("Okunamayan ya da şüpheli bir şey varsa kısa Türkçe not; yoksa null"),
});
export type ZRead = z.infer<typeof ZReadSchema>;

/** Formdaki alan adları (src/components/forms/evidence-form.tsx). */
export const Z_FORM_FIELDS = [
  "cihazSeriNo",
  "isGunu",
  "zNo",
  "kumulatifToplam",
  "fisAdedi",
  "kdvHaricToplam",
  "kdvToplam",
  "iadeToplam",
  "nakitToplam",
  "kartToplam",
  "digerToplam",
] as const;
export type ZFormField = (typeof Z_FORM_FIELDS)[number];

export const Z_FIELD_LABELS: Record<ZFormField, string> = {
  cihazSeriNo: "Yazarkasa",
  isGunu: "İş günü",
  zNo: "Z no",
  kumulatifToplam: "Kümülatif toplam",
  fisAdedi: "Fiş adedi",
  kdvHaricToplam: "KDV hariç toplam",
  kdvToplam: "KDV toplam",
  iadeToplam: "İade toplam",
  nakitToplam: "Nakit",
  kartToplam: "Kart",
  digerToplam: "Diğer",
};

/** Uyarı: metin Türkçe anahtardır (çeviri istemcide), {x} yer tutucuları vars ile doldurulur. */
export type ZWarning = { text: string; vars?: Record<string, string | number> };

export type ZPrevious = { zNo: number; date: string; cumulative: number } | null;

export type ZReadResult = {
  isZReport: boolean;
  values: Partial<Record<ZFormField, string>>;
  warnings: ZWarning[];
  note?: string | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const okNum = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1e9;
const okInt = (n: number | null | undefined): n is number => okNum(n) && Number.isInteger(n) && n < 1e6;

/** Forma yazılacak Türkçe tutar: 12.345,67 (parseAmount okur). */
export function moneyText(n: number): string {
  const [i, d] = round2(n).toFixed(2).split(".");
  return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${d}`;
}
const tl = (n: number) => `${moneyText(n)}\u00a0₺`;

/** Seri numarasını karşılaştırma için sadeleştirir: harf ve rakam, büyük harf. */
export const serialKey = (s: string) => s.toLocaleUpperCase("tr-TR").replace(/[^A-Z0-9]/g, "");

/** Okunan seri no'yu kayıtlı cihazlarla eşleştirir: tam eşleşme ya da en az 6 haneli rakam kuyruğu. */
export function matchSerial(read: string | null | undefined, serials: string[]): string | null {
  if (!read) return null;
  const k = serialKey(read);
  if (k.length < 4) return null;
  const exact = serials.find((s) => serialKey(s) === k);
  if (exact) return exact;
  const digits = k.replace(/\D/g, "");
  if (digits.length < 6) return null;
  const hits = serials.filter((s) => {
    const sd = serialKey(s).replace(/\D/g, "");
    return sd.length >= 6 && (sd.endsWith(digits) || digits.endsWith(sd));
  });
  return hits.length === 1 ? hits[0] : null;
}

function validDate(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim()) ?? /^(\d{2})[./-](\d{2})[./-](\d{4})$/.exec(s.trim());
  if (!m) return null;
  const iso = m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/**
 * Ham okumayı form değerlerine çevirir ve denetler.
 * ctx.selectedSerial: kullanıcının formda seçili tuttuğu cihaz (okunan no eşleşmezse o kalır).
 */
export function normalizeZRead(
  raw: ZRead,
  ctx: { serials: string[]; today: string; selectedSerial?: string | null; previous?: ZPrevious },
): ZReadResult {
  if (!raw.z_raporu_mu) {
    return { isZReport: false, values: {}, warnings: [{ text: "Fotoğrafta Z raporu bulunamadı. Raporun tamamı görünecek, düz ve net bir fotoğraf çekin." }], note: raw.not };
  }
  const values: Partial<Record<ZFormField, string>> = {};
  const warnings: ZWarning[] = [];

  // Cihaz
  const serial = matchSerial(raw.cihaz_seri_no, ctx.serials);
  if (serial) {
    values.cihazSeriNo = serial;
    if (ctx.selectedSerial && serialKey(ctx.selectedSerial) !== serialKey(serial)) warnings.push({ text: "Rapordaki yazarkasa {s}; seçim ona göre değiştirildi.", vars: { s: serial } });
  } else if (raw.cihaz_seri_no) {
    warnings.push({ text: "Rapordaki cihaz no ({s}) kayıtlı yazarkasalarınızla eşleşmedi. Doğru cihazı listeden seçin.", vars: { s: raw.cihaz_seri_no.slice(0, 40) } });
  }

  // Tarih
  const date = validDate(raw.tarih);
  if (date) {
    if (date > ctx.today) warnings.push({ text: "Okunan tarih ({d}) bugünden sonra; tarihi kontrol edin.", vars: { d: date } });
    else {
      values.isGunu = date;
      const age = daysBetween(date, ctx.today);
      if (age > 45) warnings.push({ text: "Rapor {n} gün önceye ait.", vars: { n: age } });
    }
  }

  // Sayılar
  if (okInt(raw.z_no) && raw.z_no > 0) values.zNo = String(raw.z_no);
  if (okInt(raw.fis_adedi)) values.fisAdedi = String(raw.fis_adedi);
  const net = okNum(raw.kdv_haric_toplam) ? raw.kdv_haric_toplam : okNum(raw.toplam_kdv_dahil) && okNum(raw.kdv_toplam) ? round2(raw.toplam_kdv_dahil - raw.kdv_toplam) : null;
  const vat = okNum(raw.kdv_toplam) ? raw.kdv_toplam : okNum(raw.toplam_kdv_dahil) && net != null ? round2(raw.toplam_kdv_dahil - net) : null;
  const money: [ZFormField, number | null][] = [
    ["kumulatifToplam", okNum(raw.kumulatif_toplam) ? raw.kumulatif_toplam : null],
    ["kdvHaricToplam", net],
    ["kdvToplam", vat],
    ["iadeToplam", okNum(raw.iade) ? raw.iade : null],
    ["nakitToplam", okNum(raw.nakit) ? raw.nakit : null],
    ["kartToplam", okNum(raw.kart) ? raw.kart : null],
    ["digerToplam", okNum(raw.diger) ? raw.diger : null],
  ];
  for (const [k, v] of money) if (v != null && v >= 0) values[k] = moneyText(v);

  // Okunamayan zorunlu alanlar
  const required: ZFormField[] = ["isGunu", "zNo", "kumulatifToplam", "kdvHaricToplam", "kdvToplam", "fisAdedi"];
  const missing = required.filter((k) => values[k] == null);
  if (missing.length) warnings.push({ text: "Okunamadı, elle girin: {f}", vars: { f: missing.map((k) => Z_FIELD_LABELS[k]).join(", ") } });

  // Kasa aritmetiği
  if (net != null && vat != null) {
    const gross = round2(net + vat);
    if (okNum(raw.toplam_kdv_dahil) && Math.abs(raw.toplam_kdv_dahil - gross) > 1)
      warnings.push({ text: "KDV hariç toplam + KDV ({a}) rapordaki toplamdan ({b}) farklı.", vars: { a: tl(gross), b: tl(raw.toplam_kdv_dahil) } });
    const paid = [raw.nakit, raw.kart, raw.diger].filter(okNum);
    if (paid.length) {
      const sum = round2(paid.reduce((s, x) => s + x, 0));
      if (Math.abs(sum - gross) > 1) warnings.push({ text: "Nakit + kart + diğer ({a}) KDV dahil satıştan ({b}) {d} farklı.", vars: { a: tl(sum), b: tl(gross), d: tl(Math.abs(sum - gross)) } });
    }
    if (net > 0 && (vat / net > 0.205 || vat < 0)) warnings.push({ text: "KDV, KDV hariç toplamın {p}; oran olağandışı.", vars: { p: possessive(`%${Math.round((vat / net) * 100)}`) } });
    if (okNum(raw.kumulatif_toplam) && raw.kumulatif_toplam + 1 < gross) warnings.push({ text: "Kümülatif toplam günün satışından küçük olamaz." });
  }

  // Cihazın önceki raporu
  const prev = ctx.previous;
  if (prev && values.zNo) {
    const z = Number(values.zNo);
    if (z === prev.zNo) warnings.push({ text: "Z no {z} bu cihaz için zaten kayıtlı.", vars: { z } });
    else if (z < prev.zNo) warnings.push({ text: "Bu cihazın son kayıtlı Z no'su {p}; okunan Z no ({z}) daha eski.", vars: { p: prev.zNo, z } });
    else if (z > prev.zNo + 1 && values.isGunu && daysBetween(prev.date, values.isGunu) < z - prev.zNo)
      warnings.push({ text: "Son kayıtlı Z no {p}; arada {n} rapor eksik görünüyor.", vars: { p: prev.zNo, n: z - prev.zNo - 1 } });
    if (okNum(raw.kumulatif_toplam) && raw.kumulatif_toplam + 1 < prev.cumulative && z > prev.zNo)
      warnings.push({ text: "Kümülatif toplam, cihazın önceki raporundakinden ({b}) küçük.", vars: { b: tl(prev.cumulative) } });
  }

  return { isZReport: true, values, warnings, note: raw.not };
}

/**
 * Demo benzetimi (yapay zekâ anahtarı yokken): fotoğraf okunmaz; cihazın son raporundan sonraki
 * gün için tutarlı örnek değerler üretilir. rnd testte sabitlenir.
 */
export function simulateZRead(
  last: { zNo: number; date: string; cumulative: number; net: number; vat: number; receipts: number; serial: string } | null,
  ctx: { today: string; serial: string | null },
  rnd: () => number = Math.random,
): ZRead {
  const vary = (n: number) => n * (0.88 + rnd() * 0.24);
  const baseNet = last ? last.net : 18_000 + rnd() * 30_000;
  const net = round2(vary(baseNet));
  const rate = last && last.net > 0 ? Math.min(0.2, last.vat / last.net) : 0.18;
  const vat = round2(net * rate);
  const gross = round2(net + vat);
  const card = round2(gross * (0.68 + rnd() * 0.12));
  const other = round2(gross * (rnd() < 0.3 ? 0.02 : 0));
  const cash = round2(gross - card - other);
  let date = ctx.today;
  if (last) {
    const next = new Date(Date.parse(`${last.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    date = next < ctx.today ? next : ctx.today;
  }
  return {
    z_raporu_mu: true,
    cihaz_seri_no: last?.serial ?? ctx.serial,
    tarih: date,
    z_no: (last?.zNo ?? 0) + 1,
    fis_adedi: Math.max(1, Math.round(vary(last ? last.receipts : gross / 380))),
    kumulatif_toplam: round2((last?.cumulative ?? 0) + gross),
    toplam_kdv_dahil: gross,
    kdv_haric_toplam: net,
    kdv_toplam: vat,
    nakit: cash,
    kart: card,
    diger: other,
    iade: round2(rnd() < 0.4 ? gross * 0.01 : 0),
    iptal_adedi: rnd() < 0.5 ? 1 : 0,
    not: null,
  };
}
