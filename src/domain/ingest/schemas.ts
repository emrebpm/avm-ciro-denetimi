/**
 * Veri alım doğrulama şemaları (portal, Excel, API ortak).
 * Kiracı cirosunu dönem dönem beyan eder: aylık (esas), 3 aylık ve yıllık.
 * Tutarlar TL; ciro alanları KDV hariç, tahsilat alanları (nakit/kart/diğer) KDV dahildir.
 */
import { z } from "zod";
import { alignPeriodStart, PERIOD_LABELS, type PeriodType } from "@/domain/periods";
import { formatTL } from "@/lib/format";
import { parseAmount } from "@/lib/number";
import { addDays, todayIstanbul } from "@/lib/dates";

/** Tutar alanı: Türkçe yazım okunur; boş alan zorunluysa "gerekli", isteğe bağlıysa 0 sayılır. */
const amount = (label: string, emptyAs: 0 | undefined, int = false) => {
  let n = z.number({ error: (iss) => (iss.input === undefined ? `${label} gerekli` : `${label} sayı olmalı`) });
  if (int) n = n.int(`${label} tam sayı olmalı`);
  return z.preprocess(
    (v) => (v == null || (typeof v === "string" && v.trim() === "") ? emptyAs : typeof v === "string" ? (parseAmount(v) ?? Number.NaN) : v),
    // Üst sınır numeric(18,2) ile uyumlu: yıllık beyanı milyarları aşan hipermarket reddedilmesin.
    n.min(0, `${label} negatif olamaz`).max(int ? 1e8 : 1e13, `${label} çok büyük`),
  );
};
const money = (label: string) => amount(label, undefined);
const moneyOr0 = (label: string) => amount(label, 0);
const count = (label: string) => amount(label, undefined, true);
const countOr0 = (label: string) => amount(label, 0, true);
export const isoDate = z
  .string({ error: "İş günü gerekli" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "İş günü YYYY-AA-GG biçiminde olmalı")
  // Date.parse("2026-02-30") geçerli sayıp 2 Mart'a kaydırır; gün/ay gerçekten var olmalı.
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Geçersiz tarih");

/** Z raporu ve POS gün sonu iş günü: gelecekteki tarih (ör. 2062 yazım hatası) sonraki tüm gerçek kayıtları kilitlerdi. */
export const businessDate = isoDate.refine((s) => s <= addDays(todayIstanbul(), 1), "İş günü gelecekte olamaz");

export const TOLERANCE_TL = 1;

const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/[^a-zçğıöşü0-9]/g, "");

/** "aylik", "Aylık", "3 aylık", "çeyreklik", "yıllık" → dönem türü. */
export function parsePeriodType(v: unknown): PeriodType | undefined {
  if (v == null || v === "") return undefined;
  const n = norm(String(v));
  if (["aylik", "aylık", "ay"].includes(n)) return "aylik";
  if (["ucaylik", "3aylik", "3aylık", "üçaylık", "ceyrek", "çeyrek", "çeyreklik", "ceyreklik"].includes(n)) return "uc_aylik";
  if (["yillik", "yıllık", "yil", "yıl"].includes(n)) return "yillik";
  return undefined;
}

/** "2026-11", "11.2026", "2026-11-01", "2026" (yıllık) → "2026-11-01". Geçersizse undefined. */
export function parsePeriodStart(v: unknown): string | undefined {
  if (v instanceof Date) return `${v.toISOString().slice(0, 7)}-01`;
  if (typeof v === "number" && v >= 2000 && v <= 2100) return `${v}-01-01`;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  let m = /^(\d{4})-(\d{2})(?:-01)?$/.exec(t);
  if (m) return Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${m[1]}-${m[2]}-01` : undefined;
  m = /^(\d{1,2})[./](\d{4})$/.exec(t);
  if (m) return Number(m[1]) >= 1 && Number(m[1]) <= 12 ? `${m[2]}-${m[1].padStart(2, "0")}-01` : undefined;
  if (/^\d{4}$/.test(t)) return `${t}-01-01`;
  return undefined;
}

/** brüt − iade − indirim = net (KDV hariç) ve nakit + kart + diğer ≈ net + KDV (%1 veya 5 TL tolerans). */
export const declarationSchema = z
  .object({
    birimKodu: z.string({ error: "Birim kodu gerekli" }).trim().min(1, "Birim kodu gerekli").max(20),
    donemTuru: z.preprocess((v) => (v === undefined ? "aylik" : (parsePeriodType(v) ?? v)), z.enum(["aylik", "uc_aylik", "yillik"], { error: "Dönem türü Aylık, 3 aylık ya da Yıllık olmalı" })),
    donem: z.preprocess(
      (v) => parsePeriodStart(v) ?? v,
      z
        .string({ error: "Dönem gerekli" })
        .regex(/^\d{4}-\d{2}-01$/, "Dönem YYYY-AA biçiminde olmalı (ör. 2026-11)")
        // 2025-13-01 ya da 2025-00-01 biçime uysa da gerçek ay değildir; alan hatası olarak döner (B07, 500 değil 422).
        .refine((s) => !/^\d{4}-\d{2}-01$/.test(s) || (Number(s.slice(5, 7)) >= 1 && Number(s.slice(5, 7)) <= 12), "Dönemin ayı 1 ile 12 arasında olmalı"),
    ),
    brut: money("Brüt satış"),
    iade: moneyOr0("İade"),
    indirim: moneyOr0("İndirim"),
    net: money("Net ciro"),
    kdv: money("KDV"),
    nakit: moneyOr0("Nakit"),
    kart: moneyOr0("Kart"),
    diger: moneyOr0("Diğer tahsilat"),
    fisAdedi: count("Fiş adedi"),
    not: z.string().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    const month = Number(v.donem.slice(5, 7));
    if (/^\d{4}-\d{2}-01$/.test(v.donem) && month >= 1 && month <= 12 && alignPeriodStart(v.donemTuru, v.donem) !== v.donem) {
      const hint = v.donemTuru === "uc_aylik" ? "çeyreğin ilk ayı olmalı (Ocak, Nisan, Temmuz, Ekim)" : "Ocak olmalı";
      ctx.addIssue({ code: "custom", path: ["donem"], message: `${PERIOD_LABELS[v.donemTuru]} beyanda dönem başlangıcı ${hint}` });
    }
    const diff = Math.abs(v.brut - v.iade - v.indirim - v.net);
    if (diff > TOLERANCE_TL) ctx.addIssue({ code: "custom", path: ["net"], message: `Brüt − iade − indirim (${formatTL(v.brut - v.iade - v.indirim, 2)}) net ciroya eşit olmalı` });
    const paid = v.nakit + v.kart + v.diger;
    const gross = v.net + v.kdv;
    if (paid > 0 && Math.abs(paid - gross) > Math.max(5, gross * 0.01))
      ctx.addIssue({ code: "custom", path: ["kart"], message: `Tahsilat toplamı (${formatTL(paid, 2)}) net + KDV (${formatTL(gross, 2)}) ile uyuşmuyor` });
    if (v.net > 0 && v.kdv / v.net > 0.21) ctx.addIssue({ code: "custom", path: ["kdv"], message: "KDV, net cironun %20'sinden fazla olamaz" });
    if (v.net > 0 && v.fisAdedi === 0) ctx.addIssue({ code: "custom", path: ["fisAdedi"], message: "Satış varken fiş adedi sıfır olamaz" });
  });
export type DeclarationInput = z.infer<typeof declarationSchema>;

/** Kiracının düzeltme talebi: beyanın tüm alanları (boş alan 0 sayılmaz, mevcut değer korunur). */
export const correctionSchema = z
  .object({
    declarationId: z.coerce.number().int().positive(),
    brut: money("Brüt satış"),
    iade: moneyOr0("İade"),
    indirim: moneyOr0("İndirim"),
    kdv: money("KDV"),
    nakit: moneyOr0("Nakit"),
    kart: moneyOr0("Kart"),
    diger: moneyOr0("Diğer tahsilat"),
    fisAdedi: count("Fiş adedi"),
    reason: z.string({ error: "Gerekçe gerekli" }).trim().min(10, "Gerekçe en az 10 karakter olmalı").max(1000),
  })
  .superRefine((v, ctx) => {
    const net = v.brut - v.iade - v.indirim;
    if (net < 0) ctx.addIssue({ code: "custom", path: ["indirim"], message: "İade ve indirim brüt satışı aşamaz" });
    if (net > 0 && v.kdv / net > 0.21) ctx.addIssue({ code: "custom", path: ["kdv"], message: "KDV, net cironun %20'sinden fazla olamaz" });
    const paid = v.nakit + v.kart + v.diger;
    const gross = net + v.kdv;
    if (paid > 0 && Math.abs(paid - gross) > Math.max(5, gross * 0.01))
      ctx.addIssue({ code: "custom", path: ["kart"], message: `Tahsilat toplamı (${formatTL(paid, 2)}) net + KDV (${formatTL(gross, 2)}) ile uyuşmuyor` });
  });

export const zReportSchema = z.object({
  cihazSeriNo: z.string().trim().min(4, "ÖKC seri numarası gerekli").max(40),
  isGunu: businessDate,
  zNo: count("Z no"),
  kumulatifToplam: money("Kümülatif toplam"),
  kdvHaricToplam: money("KDV hariç toplam"),
  kdvToplam: money("KDV toplam"),
  kartToplam: moneyOr0("Kart toplam"),
  nakitToplam: moneyOr0("Nakit toplam"),
  digerToplam: moneyOr0("Diğer toplam"),
  fisAdedi: count("Fiş adedi"),
  iptalAdedi: countOr0("İptal adedi"),
  iadeToplam: moneyOr0("İade toplam"),
  formatSurumu: z.string().max(20).optional(),
});
export type ZReportInput = z.infer<typeof zReportSchema>;

export const posEodSchema = z.object({
  terminalId: z.string().trim().min(4, "Terminal kimliği gerekli").max(40),
  isGunu: businessDate,
  kartToplam: money("Kart toplam"),
  islemAdedi: count("İşlem adedi"),
  iadeToplam: moneyOr0("İade toplam"),
});
export type PosEodInput = z.infer<typeof posEodSchema>;

/** Excel şablonu sütunları (başlık → alan). Şablon ve okuma aynı tanımı kullanır. */
export const EXCEL_COLUMNS: { header: string; key: keyof DeclarationInput; example: string | number; note: string }[] = [
  { header: "Birim kodu", key: "birimKodu", example: "L-112", note: "Sözleşmedeki birim kodu" },
  { header: "Dönem türü", key: "donemTuru", example: "Aylık", note: "Aylık, 3 aylık ya da Yıllık (boşsa Aylık)" },
  { header: "Dönem", key: "donem", example: "2026-11", note: "YYYY-AA: dönemin ilk ayı (3 aylıkta çeyreğin ilk ayı)" },
  { header: "Brüt satış (KDV hariç)", key: "brut", example: 15370215, note: "İade ve indirim öncesi" },
  { header: "İade", key: "iade", example: 307500, note: "KDV hariç" },
  { header: "İndirim", key: "indirim", example: 462000, note: "KDV hariç" },
  { header: "Net ciro (KDV hariç)", key: "net", example: 14600715, note: "Brüt − iade − indirim" },
  { header: "KDV", key: "kdv", example: 1460071.5, note: "" },
  { header: "Nakit tahsilat", key: "nakit", example: 2040000, note: "KDV dahil" },
  { header: "Kart tahsilat", key: "kart", example: 13720786.5, note: "KDV dahil" },
  { header: "Diğer tahsilat", key: "diger", example: 300000, note: "Yemek kartı, hediye çeki vb." },
  { header: "Fiş adedi", key: "fisAdedi", example: 12360, note: "Dönemdeki toplam fiş" },
];

/** Excel satırlarını doğrular. Başlıklar büyük/küçük harf ve noktalamaya duyarsız eşleşir. */
export function validateRows(headerRow: unknown[], rows: unknown[][]): { valid: (DeclarationInput & { row: number })[]; errors: { row: number; field?: string; message: string }[] } {
  const map = new Map<number, keyof DeclarationInput>();
  headerRow.forEach((h, i) => {
    const col = EXCEL_COLUMNS.find((c) => norm(c.header) === norm(String(h ?? "")) || norm(c.key) === norm(String(h ?? "")));
    if (col) map.set(i, col.key);
  });
  const errors: { row: number; field?: string; message: string }[] = [];
  const required: (keyof DeclarationInput)[] = ["birimKodu", "donem", "brut", "net", "kdv", "fisAdedi"];
  const missing = required.filter((k) => ![...map.values()].includes(k));
  if (missing.length) {
    return { valid: [], errors: [{ row: 1, message: `Eksik sütun: ${missing.map((k) => EXCEL_COLUMNS.find((c) => c.key === k)?.header).join(", ")}` }] };
  }
  const valid: (DeclarationInput & { row: number })[] = [];
  const seen = new Set<string>();
  rows.forEach((r, idx) => {
    const rowNo = idx + 2;
    if (!r || r.every((c) => c == null || c === "")) return;
    const obj: Record<string, unknown> = {};
    map.forEach((key, i) => {
      let v = r[i];
      if (key === "birimKodu" && v != null) v = String(v);
      if (v === null || v === "") v = undefined;
      obj[key] = v;
    });
    const p = declarationSchema.safeParse(obj);
    if (!p.success) {
      for (const iss of p.error.issues) errors.push({ row: rowNo, field: String(iss.path[0] ?? ""), message: iss.message });
      return;
    }
    const k = `${p.data.birimKodu}|${p.data.donemTuru}|${p.data.donem}`;
    if (seen.has(k)) {
      errors.push({ row: rowNo, field: "donem", message: "Aynı birim ve dönem dosyada birden fazla kez var" });
      return;
    }
    seen.add(k);
    valid.push({ ...p.data, row: rowNo });
  });
  return { valid, errors };
}
