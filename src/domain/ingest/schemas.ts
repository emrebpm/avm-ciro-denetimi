/**
 * Veri alım doğrulama şemaları (portal, Excel, API ortak).
 * Tutarlar TL; ciro alanları KDV hariç, tahsilat alanları (nakit/kart/diğer) KDV dahildir.
 */
import { z } from "zod";

const money = (label: string) =>
  z.preprocess(
    (v) => (typeof v === "string" ? Number(v.replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")) : v),
    z.number({ error: `${label} sayı olmalı` }).min(0, `${label} negatif olamaz`).max(1e9, `${label} çok büyük`),
  );
const count = (label: string) =>
  z.preprocess((v) => (typeof v === "string" ? Number(v) : v), z.number({ error: `${label} sayı olmalı` }).int(`${label} tam sayı olmalı`).min(0).max(1e6));
export const isoDate = z
  .string({ error: "İş günü gerekli" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "İş günü YYYY-AA-GG biçiminde olmalı")
  // Date.parse("2026-02-30") geçerli sayıp 2 Mart'a kaydırır; gün/ay gerçekten var olmalı.
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Geçersiz tarih");

export const TOLERANCE_TL = 1;

/** brüt − iade − indirim = net (KDV hariç) ve nakit + kart + diğer ≈ net + KDV (%1 veya 5 TL tolerans). */
export const dailySalesSchema = z
  .object({
    birimKodu: z.string({ error: "Birim kodu gerekli" }).trim().min(1, "Birim kodu gerekli").max(20),
    isGunu: isoDate,
    brut: money("Brüt satış"),
    iade: money("İade").default(0),
    indirim: money("İndirim").default(0),
    net: money("Net ciro"),
    kdv: money("KDV"),
    nakit: money("Nakit").default(0),
    kart: money("Kart").default(0),
    diger: money("Diğer tahsilat").default(0),
    fisAdedi: count("Fiş adedi"),
    not: z.string().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    const diff = Math.abs(v.brut - v.iade - v.indirim - v.net);
    if (diff > TOLERANCE_TL) ctx.addIssue({ code: "custom", path: ["net"], message: `Brüt − iade − indirim (${(v.brut - v.iade - v.indirim).toFixed(2)}) net ciroya eşit olmalı` });
    const paid = v.nakit + v.kart + v.diger;
    const gross = v.net + v.kdv;
    if (paid > 0 && Math.abs(paid - gross) > Math.max(5, gross * 0.01))
      ctx.addIssue({ code: "custom", path: ["kart"], message: `Tahsilat toplamı (${paid.toFixed(2)}) net + KDV (${gross.toFixed(2)}) ile uyuşmuyor` });
    if (v.net > 0 && v.kdv / v.net > 0.21) ctx.addIssue({ code: "custom", path: ["kdv"], message: "KDV, net cironun %20'sinden fazla olamaz" });
    if (v.net > 0 && v.fisAdedi === 0) ctx.addIssue({ code: "custom", path: ["fisAdedi"], message: "Satış varken fiş adedi sıfır olamaz" });
  });
export type DailySalesInput = z.infer<typeof dailySalesSchema>;

export const zReportSchema = z.object({
  cihazSeriNo: z.string().trim().min(4, "ÖKC seri numarası gerekli").max(40),
  isGunu: isoDate,
  zNo: count("Z no"),
  kumulatifToplam: money("Kümülatif toplam"),
  kdvHaricToplam: money("KDV hariç toplam"),
  kdvToplam: money("KDV toplam"),
  kartToplam: money("Kart toplam").default(0),
  nakitToplam: money("Nakit toplam").default(0),
  digerToplam: money("Diğer toplam").default(0),
  fisAdedi: count("Fiş adedi"),
  iptalAdedi: count("İptal adedi").default(0),
  iadeToplam: money("İade toplam").default(0),
  formatSurumu: z.string().max(20).optional(),
});
export type ZReportInput = z.infer<typeof zReportSchema>;

export const posEodSchema = z.object({
  terminalId: z.string().trim().min(4, "Terminal kimliği gerekli").max(40),
  isGunu: isoDate,
  kartToplam: money("Kart toplam"),
  islemAdedi: count("İşlem adedi"),
  iadeToplam: money("İade toplam").default(0),
});
export type PosEodInput = z.infer<typeof posEodSchema>;

/** Excel şablonu sütunları (başlık → alan). Şablon ve okuma aynı tanımı kullanır. */
export const EXCEL_COLUMNS: { header: string; key: keyof DailySalesInput; example: string | number; note: string }[] = [
  { header: "Birim kodu", key: "birimKodu", example: "L-112", note: "Sözleşmedeki birim kodu" },
  { header: "İş günü", key: "isGunu", example: "2026-12-15", note: "YYYY-AA-GG veya Excel tarihi" },
  { header: "Brüt satış (KDV hariç)", key: "brut", example: 512340.5, note: "İade ve indirim öncesi" },
  { header: "İade", key: "iade", example: 10250, note: "KDV hariç" },
  { header: "İndirim", key: "indirim", example: 15400, note: "KDV hariç" },
  { header: "Net ciro (KDV hariç)", key: "net", example: 486690.5, note: "Brüt − iade − indirim" },
  { header: "KDV", key: "kdv", example: 48669.05, note: "" },
  { header: "Nakit tahsilat", key: "nakit", example: 68000, note: "KDV dahil" },
  { header: "Kart tahsilat", key: "kart", example: 457359.55, note: "KDV dahil" },
  { header: "Diğer tahsilat", key: "diger", example: 10000, note: "Yemek kartı, hediye çeki vb." },
  { header: "Fiş adedi", key: "fisAdedi", example: 412, note: "" },
];

const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/[^a-zçğıöşü0-9]/g, "");

/** Excel satırlarını doğrular. Başlıklar büyük/küçük harf ve noktalamaya duyarsız eşleşir. */
export function validateRows(headerRow: unknown[], rows: unknown[][]): { valid: (DailySalesInput & { row: number })[]; errors: { row: number; field?: string; message: string }[] } {
  const map = new Map<number, keyof DailySalesInput>();
  headerRow.forEach((h, i) => {
    const col = EXCEL_COLUMNS.find((c) => norm(c.header) === norm(String(h ?? "")) || norm(c.key) === norm(String(h ?? "")));
    if (col) map.set(i, col.key);
  });
  const errors: { row: number; field?: string; message: string }[] = [];
  const required: (keyof DailySalesInput)[] = ["birimKodu", "isGunu", "brut", "net", "kdv", "fisAdedi"];
  const missing = required.filter((k) => ![...map.values()].includes(k));
  if (missing.length) {
    return { valid: [], errors: [{ row: 1, message: `Eksik sütun: ${missing.map((k) => EXCEL_COLUMNS.find((c) => c.key === k)?.header).join(", ")}` }] };
  }
  const valid: (DailySalesInput & { row: number })[] = [];
  const seen = new Set<string>();
  rows.forEach((r, idx) => {
    const rowNo = idx + 2;
    if (!r || r.every((c) => c == null || c === "")) return;
    const obj: Record<string, unknown> = {};
    map.forEach((key, i) => {
      let v = r[i];
      if (key === "isGunu" && v instanceof Date) v = v.toISOString().slice(0, 10);
      if (key === "isGunu" && typeof v === "string" && /^\d{2}\.\d{2}\.\d{4}$/.test(v.trim())) v = v.trim().split(".").reverse().join("-");
      if (key === "birimKodu" && v != null) v = String(v);
      if (v === null || v === "") v = undefined;
      obj[key] = v;
    });
    const p = dailySalesSchema.safeParse(obj);
    if (!p.success) {
      for (const iss of p.error.issues) errors.push({ row: rowNo, field: String(iss.path[0] ?? ""), message: iss.message });
      return;
    }
    const k = `${p.data.birimKodu}|${p.data.isGunu}`;
    if (seen.has(k)) {
      errors.push({ row: rowNo, field: "isGunu", message: "Aynı birim ve gün dosyada birden fazla kez var" });
      return;
    }
    seen.add(k);
    valid.push({ ...p.data, row: rowNo });
  });
  return { valid, errors };
}
