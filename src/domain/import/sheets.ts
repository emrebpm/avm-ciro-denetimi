/**
 * AVM tarafı toplu veri aktarımı (pilot ve yeni müşteri kurulumu): tek Excel çalışma kitabında
 * AVM'ler, mağazalar (birimler), kiracılar, sözleşmeler ve geçmiş dönem beyanları.
 * Bu dosya yalnız okuma ve doğrulama yapar (veritabanı yok); yazma src/server/services/import.ts'te.
 * Her sayfa isteğe bağlıdır; başlıklar büyük/küçük harf ve noktalamaya duyarsız eşleşir.
 */
import { z } from "zod";
import { declarationSchema, EXCEL_COLUMNS, type DeclarationInput } from "@/domain/ingest/schemas";
import { parseAmount } from "@/lib/number";

/** Aktarım iletisi. `warning` olanlar satırı engellemez (ör. kira koşulu değişikliği elle yapılmalı). */
/** kind: önizlemede süzmek için; "tekrar" aynı kaydın dosyada ya da sistemde ikinci kez gelmesi, "belirsiz" eşleşmenin tek bir mağaza/kiracıya bağlanamaması. */
export type ImportIssue = { sheet: string; row: number; message: string; warning?: boolean; kind?: "tekrar" | "belirsiz" };

export type IssueGroup = "hata" | "uyari" | "tekrar" | "belirsiz";

/**
 * Önizleme süzgecindeki grup: açık tür verilmişse o; yoksa mesajdan (eski ya da tür vermeyen kontroller için) çıkarılır.
 * Tekrar ve belirsiz, hata/uyarı ayrımından önce gelir: kullanıcı önce bu satırları ayıklamak ister.
 */
export function issueGroup(i: ImportIssue): IssueGroup {
  if (i.kind) return i.kind;
  if (/satırda da var|daha önce|farklı tutarla kayıtlı|zaten kayıtlı/i.test(i.message)) return "tekrar";
  if (/birden çok (mağaza|kiracı)|kiracı değişmiş|çakışıyor|belirsiz/i.test(i.message)) return "belirsiz";
  return i.warning ? "uyari" : "hata";
}
export type Cell = string | number | boolean | Date | null | undefined;

export type ColumnSpec = { key: string; header: string; required?: boolean; note: string; example?: string | number; aliases?: string[] };
export type SheetSpec = { id: SheetId; name: string; aliases: string[]; columns: ColumnSpec[]; note: string };
export type SheetId = "avm" | "birim" | "kiraci" | "sozlesme" | "beyan";

/** Karşılaştırma anahtarı: küçük harf, Türkçe harfler ASCII'ye katlanır, harf ve rakam dışı atılır ("Ana giriş" → "anagiris"). */
export const norm = (s: unknown) =>
  String(s ?? "")
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]/g, "");

/* ------------------------------------------------------------------ */
/* Sayfa tanımları (şablon ve okuma aynı tanımı kullanır)              */
/* ------------------------------------------------------------------ */

export const SHEETS: SheetSpec[] = [
  {
    id: "avm",
    name: "AVM'ler",
    aliases: ["avmler", "avm"],
    note: "Her AVM bir satır. Kurulumda açılan AVM listede hazır gelir. Yeni AVM eklemek yalnız sistem yöneticisine açıktır.",
    columns: [
      { key: "kod", header: "AVM kodu", required: true, note: "2–10 harf/rakam; diğer sayfalarda bu kod kullanılır", example: "ANK" },
      { key: "ad", header: "AVM adı", required: true, note: "", example: "Örnek AVM" },
      { key: "il", header: "İl", required: true, note: "", example: "Ankara" },
      { key: "ilce", header: "İlçe", required: true, note: "", example: "Çankaya" },
      { key: "alan", header: "Kiralanabilir alan (m²)", required: true, note: "Toplam kiralanabilir alan", example: 45000, aliases: ["gla", "kiralanabiliralan"] },
      { key: "saatler", header: "Açılış saatleri", note: "Boşsa 10:00-22:00", example: "10:00-22:00" },
    ],
  },
  {
    id: "birim",
    name: "Mağazalar",
    aliases: ["magazalar", "birimler", "magaza", "birim"],
    note: "Her kiralanabilir birim bir satır. Aynı AVM'de birim kodu tekildir; dosyayı yeniden yüklerseniz mevcut birim güncellenir.",
    columns: [
      { key: "avmKodu", header: "AVM kodu", note: "Tek AVM'niz varsa boş bırakabilirsiniz", example: "ANK" },
      { key: "birimKodu", header: "Birim kodu", required: true, note: "Sözleşmedeki birim/mağaza numarası", example: "Z-104" },
      { key: "kat", header: "Kat", required: true, note: "Zemin 0, bodrum -1, birinci kat 1", example: 0 },
      { key: "netM2", header: "Net alan (m²)", required: true, note: "", example: 240, aliases: ["netm2", "net"] },
      { key: "brutM2", header: "Brüt alan (m²)", note: "Boşsa net alan", example: 265, aliases: ["brutm2", "brut"] },
      { key: "konum", header: "Konum", note: "Standart, Ana giriş, Yemek katı ya da Çapa mağaza (boşsa Standart)", example: "Standart" },
    ],
  },
  {
    id: "kiraci",
    name: "Kiracılar",
    aliases: ["kiracilar", "kiraci"],
    note: "Her kiracı şirket bir satır; vergi numarası tekildir. Birden çok mağazası olan kiracı bir kez yazılır.",
    columns: [
      { key: "vergiNo", header: "Vergi no", required: true, note: "VKN (10 hane) ya da şahıs şirketinde TCKN (11 hane)", example: "1234567890", aliases: ["vkn", "vergino", "vkntckn"] },
      { key: "unvan", header: "Ticari unvan", required: true, note: "", example: "Örnek Mağazacılık A.Ş.", aliases: ["unvan"] },
      { key: "vergiDairesi", header: "Vergi dairesi", required: true, note: "", example: "Kavaklıdere" },
      { key: "tur", header: "Tür", note: "Tüzel kişi ya da Şahıs şirketi (boşsa vergi numarasından anlaşılır)", example: "Tüzel kişi" },
      { key: "eposta", header: "İletişim e-postası", note: "Beyan hatırlatmaları için (isteğe bağlı)", example: "finans@ornek.com.tr", aliases: ["eposta"] },
    ],
  },
  {
    id: "sozlesme",
    name: "Sözleşmeler",
    aliases: ["sozlesmeler", "sozlesme", "kirasozlesmeleri"],
    note: "Her kira sözleşmesi bir satır; sözleşme no tekildir. Birim ve kiracı aynı dosyada ya da daha önce yüklenmiş olmalı.",
    columns: [
      { key: "sozlesmeNo", header: "Sözleşme no", required: true, note: "", example: "ANK-2024-015" },
      { key: "avmKodu", header: "AVM kodu", note: "Tek AVM'niz varsa boş bırakabilirsiniz", example: "ANK" },
      { key: "birimKodu", header: "Birim kodu", required: true, note: "Mağazalar sayfasındaki kod", example: "Z-104" },
      { key: "kiraciVergiNo", header: "Kiracı vergi no", required: true, note: "Kiracılar sayfasındaki vergi no", example: "1234567890", aliases: ["kiracivkn", "vergino"] },
      { key: "marka", header: "Marka", required: true, note: "Mağazanın tabelasındaki ad", example: "Örnek Moda" },
      { key: "kategori", header: "Kategori", required: true, note: "Kategoriler sayfasındaki ad ya da kod", example: "Giyim" },
      { key: "baslangic", header: "Başlangıç", required: true, note: "GG.AA.YYYY", example: "01.03.2024", aliases: ["baslangictarihi"] },
      { key: "bitis", header: "Bitiş", required: true, note: "GG.AA.YYYY", example: "28.02.2029", aliases: ["bitistarihi"] },
      { key: "asgariKira", header: "Asgari kira (aylık, TL)", required: true, note: "KDV hariç, sözleşmedeki güncel tutar", example: 185000, aliases: ["asgarikira", "sabitkira"] },
      { key: "oran1", header: "Ciro kirası oranı (%)", required: true, note: "Ör. 8 ya da 8,5", example: 8, aliases: ["cirokirasiorani", "oran"] },
      { key: "esik2", header: "2. kademe eşiği (aylık ciro, TL)", note: "Kademeli sözleşmede bu aylık cirodan sonrası 2. orana tabidir", example: "" },
      { key: "oran2", header: "2. kademe oranı (%)", note: "", example: "" },
      { key: "esik3", header: "3. kademe eşiği (aylık ciro, TL)", note: "", example: "" },
      { key: "oran3", header: "3. kademe oranı (%)", note: "", example: "" },
      { key: "mutabakat", header: "Mutabakat", note: "Aylık ya da Yıllık (boşsa Aylık)", example: "Aylık" },
      { key: "beyanGunu", header: "Beyan günü", note: "Beyanın verileceği, dönemi izleyen ayın günü (boşsa 10)", example: 10 },
      { key: "iadeDusulur", header: "İade düşülür", note: "Evet/Hayır (boşsa Evet)", example: "Evet" },
      { key: "indirimDusulur", header: "İndirim düşülür", note: "Evet/Hayır (boşsa Evet)", example: "Evet" },
      { key: "onlineSatisDahil", header: "Online satış dahil", note: "Evet/Hayır (boşsa Hayır)", example: "Hayır" },
      { key: "hediyeKartiDahil", header: "Hediye kartı dahil", note: "Evet/Hayır (boşsa Hayır)", example: "Hayır" },
      { key: "personelSatisiDahil", header: "Personel satışı dahil", note: "Evet/Hayır (boşsa Hayır)", example: "Hayır" },
      { key: "denetimHakki", header: "Denetim hakkı", note: "Sözleşmede ciro denetimi maddesi (boşsa Evet)", example: "Evet" },
      { key: "belgeProtokolu", header: "Belge protokolü", note: "Z raporu/POS belgesi paylaşım ek protokolü (boşsa Hayır)", example: "Hayır" },
    ],
  },
  {
    id: "beyan",
    name: "Beyanlar",
    aliases: ["beyanlar", "beyan", "donembeyanlari", "cirobeyanlari"],
    note: "Geçmiş dönem ciro beyanları (analiz için en az 12 ay önerilir). Her birim ve dönem bir satır; tutarlar KDV hariç, tahsilatlar KDV dahil.",
    columns: [
      { key: "avmKodu", header: "AVM kodu", note: "Tek AVM'niz varsa boş bırakabilirsiniz", example: "ANK" },
      { key: "sozlesmeNo", header: "Sözleşme no", note: "Yalnız ay ortasında kiracı değiştiyse: beyanın ait olduğu sözleşme. Boşsa birimin dönemdeki sözleşmesi alınır" },
      ...EXCEL_COLUMNS.map((c) => ({ key: c.key, header: c.header, required: ["birimKodu", "donem", "brut", "net", "kdv", "fisAdedi"].includes(c.key), note: c.note, example: c.example })),
    ],
  },
];

export const sheetSpec = (id: SheetId) => SHEETS.find((s) => s.id === id)!;

/** Çalışma kitabındaki sayfa adını tanıma (ör. "AVM'ler", "avmler", "Mağazalar (birimler)"). */
export function identifySheet(name: string): SheetId | null {
  const n = norm(name);
  for (const s of SHEETS) if (norm(s.name) === n || s.aliases.includes(n)) return s.id;
  for (const s of SHEETS) if (s.aliases.some((a) => n.startsWith(a))) return s.id;
  return null;
}

/* ------------------------------------------------------------------ */
/* Hücre okuyucular                                                    */
/* ------------------------------------------------------------------ */

const blank = (v: Cell) => v == null || (typeof v === "string" && v.trim() === "");
const str = (v: Cell) => (blank(v) ? undefined : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

/** "01.03.2024", "1/3/2024", "2024-03-01", Excel tarihi ya da seri numarası → "2024-03-01". */
export function parseDate(v: Cell): string | undefined {
  if (blank(v)) return undefined;
  const valid = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 1990 && y <= 2100 ? dt.toISOString().slice(0, 10) : undefined;
  };
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return undefined;
    // exceljs tarihleri UTC gece yarısı olarak verir; saat dilimi kayması varsa en yakın güne yuvarlanır.
    const t = new Date(v.getTime() + 12 * 3600_000);
    return valid(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  if (typeof v === "number") {
    if (v < 20000 || v > 80000) return undefined;
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
    return t.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (m) return valid(Number(m[3]), Number(m[2]), Number(m[1]));
  return undefined;
}

/**
 * Oran: 8, "8", "%8", "8,5", "%0,5" → 0.08 / 0.085 / 0.005. "%" yazılmışsa değer her zaman yüzdedir.
 * "%" yoksa 1'den küçük sayı zaten oran kabul edilir (Excel yüzde biçimi: 0,08 ya da "0.045").
 * Oranda binlik ayracı yoktur: "0.045" 0,045'tir (45 değil).
 */
export function parseRate(v: Cell): number | undefined {
  if (blank(v)) return undefined;
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? (v < 1 ? v : v / 100) : Number.NaN;
  const raw = String(v).replace(/\s/g, "");
  const percent = raw.includes("%");
  const t = raw.replace("%", "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return Number.NaN;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return Number.NaN;
  return percent ? n / 100 : n < 1 ? n : n / 100;
}

export function parseBool(v: Cell, fallback: boolean): boolean | undefined {
  if (blank(v)) return fallback;
  if (typeof v === "boolean") return v;
  const n = norm(v);
  if (["evet", "e", "var", "1", "true", "x", "dahil", "duser"].includes(n)) return true;
  if (["hayir", "h", "yok", "0", "false", "haric"].includes(n)) return false;
  return undefined;
}

export function parseTaxNo(v: Cell): string | undefined {
  if (blank(v)) return undefined;
  let s = typeof v === "number" ? String(Math.round(v)) : String(v).replace(/\D/g, "");
  if (s.length === 9) s = s.padStart(10, "0"); // Excel baştaki sıfırı atmış olabilir
  return s;
}

export function parseFloor(v: Cell): number | undefined {
  if (blank(v)) return undefined;
  if (typeof v === "number") return Number.isInteger(v) ? v : Number.NaN;
  const raw = String(v).trim().replace("−", "-");
  if (/^-?\d+$/.test(raw)) return Number(raw); // norm eksi işaretini atar; önce düz sayı denenir
  const n = norm(v);
  if (["z", "zemin", "zeminkat", "giris", "giriskat"].includes(n)) return 0;
  const b = /^(?:b|bodrum|bodrumkat|eksi)(\d+)?$/.exec(n);
  if (b) return -Number(b[1] ?? 1);
  const m = /^(-?\d+)(?:kat)?$/.exec(n);
  return m ? Number(m[1]) : Number.NaN;
}

const LOCATIONS: Record<string, string> = { standart: "standart", anagiris: "ana_giris", giris: "ana_giris", yemekkati: "food_court", foodcourt: "food_court", capa: "capa", capamagaza: "capa", capakiraci: "capa" };
export const parseLocation = (v: Cell) => (blank(v) ? "standart" : LOCATIONS[norm(v)]);

/* ------------------------------------------------------------------ */
/* Satır şemaları                                                      */
/* ------------------------------------------------------------------ */

const code = (label: string, max = 20) =>
  z
    .string({ error: `${label} gerekli` })
    .trim()
    .min(1, `${label} gerekli`)
    .max(max, `${label} en fazla ${max} karakter`);
const text = (label: string, max = 160) => z.string({ error: `${label} gerekli` }).trim().min(2, `${label} gerekli`).max(max, `${label} çok uzun`);
const positiveInt = (label: string, min = 1, max = 2_000_000) =>
  z.number({ error: (i) => (i.input === undefined ? `${label} gerekli` : `${label} sayı olmalı`) }).int(`${label} tam sayı olmalı`).min(min, `${label} en az ${min}`).max(max, `${label} çok büyük`);
const num = (v: Cell) => (blank(v) ? undefined : typeof v === "number" ? v : (parseAmount(String(v)) ?? Number.NaN));

export const mallRowSchema = z.object({
  kod: code("AVM kodu", 10)
    .transform((s) => s.toLocaleUpperCase("tr-TR"))
    .refine((s) => /^[A-Z0-9ÇĞİÖŞÜ-]{2,10}$/.test(s), "AVM kodu 2–10 harf veya rakam olmalı"),
  ad: text("AVM adı", 120),
  il: text("İl", 60),
  ilce: text("İlçe", 60),
  alan: positiveInt("Kiralanabilir alan", 100),
  saatler: z
    .string()
    .trim()
    .regex(/^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}$/, "Açılış saatleri 10:00-22:00 biçiminde olmalı")
    .optional(),
});
export type MallRow = z.infer<typeof mallRowSchema> & { row: number };

export const unitRowSchema = z
  .object({
    avmKodu: z.string().trim().max(10).optional(),
    birimKodu: code("Birim kodu"),
    kat: z.number({ error: (i) => (i.input === undefined ? "Kat gerekli" : "Kat sayı olmalı (zemin 0, bodrum -1)") }).int("Kat tam sayı olmalı").min(-10).max(50),
    netM2: positiveInt("Net alan", 1, 100_000),
    brutM2: positiveInt("Brüt alan", 1, 100_000).optional(),
    konum: z.enum(["standart", "ana_giris", "food_court", "capa"], { error: "Konum Standart, Ana giriş, Yemek katı ya da Çapa mağaza olmalı" }),
  })
  .refine((v) => v.brutM2 === undefined || v.brutM2 >= v.netM2, { path: ["brutM2"], message: "Brüt alan net alandan küçük olamaz" });
export type UnitRow = z.infer<typeof unitRowSchema> & { row: number };

export const tenantRowSchema = z.object({
  vergiNo: z.string({ error: "Vergi no gerekli" }).regex(/^\d{10,11}$/, "Vergi no 10 (VKN) ya da 11 (TCKN) haneli olmalı"),
  unvan: text("Ticari unvan", 200),
  vergiDairesi: text("Vergi dairesi", 80),
  tur: z.enum(["tuzel_kisi", "sahis_sirketi"], { error: "Tür Tüzel kişi ya da Şahıs şirketi olmalı" }),
  eposta: z.string().trim().toLowerCase().email("İletişim e-postası geçersiz").optional(),
});
export type TenantRow = z.infer<typeof tenantRowSchema> & { row: number };

const rate = (label: string) => z.number({ error: `${label} gerekli` }).refine((n) => !Number.isNaN(n), `${label} sayı olmalı`).refine((n) => Number.isNaN(n) || (n > 0 && n <= 0.5), `${label} %0 ile %50 arasında olmalı`);
const flag = (label: string) => z.boolean({ error: `${label} Evet ya da Hayır olmalı` });

export const leaseRowSchema = z
  .object({
    sozlesmeNo: code("Sözleşme no", 40),
    avmKodu: z.string().trim().max(10).optional(),
    birimKodu: code("Birim kodu"),
    kiraciVergiNo: z.string({ error: "Kiracı vergi no gerekli" }).regex(/^\d{10,11}$/, "Kiracı vergi no 10 ya da 11 haneli olmalı"),
    marka: text("Marka", 120),
    kategori: z.string({ error: "Kategori gerekli" }).trim().min(1, "Kategori gerekli"),
    baslangic: z.string({ error: "Başlangıç tarihi gerekli ya da geçersiz (GG.AA.YYYY)" }),
    bitis: z.string({ error: "Bitiş tarihi gerekli ya da geçersiz (GG.AA.YYYY)" }),
    asgariKira: z.number({ error: (i) => (i.input === undefined ? "Asgari kira gerekli" : "Asgari kira sayı olmalı") }).min(0, "Asgari kira negatif olamaz").max(1e9),
    oran1: rate("Ciro kirası oranı"),
    esik2: z.number({ error: "2. kademe eşiği sayı olmalı" }).positive("2. kademe eşiği sıfırdan büyük olmalı").optional(),
    oran2: rate("2. kademe oranı").optional(),
    esik3: z.number({ error: "3. kademe eşiği sayı olmalı" }).positive("3. kademe eşiği sıfırdan büyük olmalı").optional(),
    oran3: rate("3. kademe oranı").optional(),
    mutabakat: z.enum(["aylik", "yillik"], { error: "Mutabakat Aylık ya da Yıllık olmalı" }),
    beyanGunu: z.number({ error: "Beyan günü sayı olmalı" }).int("Beyan günü tam sayı olmalı").min(1, "Beyan günü 1–28 olmalı").max(28, "Beyan günü 1–28 olmalı"),
    iadeDusulur: flag("İade düşülür"),
    indirimDusulur: flag("İndirim düşülür"),
    onlineSatisDahil: flag("Online satış dahil"),
    hediyeKartiDahil: flag("Hediye kartı dahil"),
    personelSatisiDahil: flag("Personel satışı dahil"),
    denetimHakki: flag("Denetim hakkı"),
    belgeProtokolu: flag("Belge protokolü"),
  })
  .superRefine((v, ctx) => {
    if (v.bitis <= v.baslangic) ctx.addIssue({ code: "custom", path: ["bitis"], message: "Bitiş tarihi başlangıçtan sonra olmalı" });
    if ((v.esik2 === undefined) !== (v.oran2 === undefined)) ctx.addIssue({ code: "custom", path: ["esik2"], message: "2. kademe için eşik ve oran birlikte yazılmalı" });
    if ((v.esik3 === undefined) !== (v.oran3 === undefined)) ctx.addIssue({ code: "custom", path: ["esik3"], message: "3. kademe için eşik ve oran birlikte yazılmalı" });
    if (v.esik3 !== undefined && (v.esik2 === undefined || v.esik3 <= v.esik2)) ctx.addIssue({ code: "custom", path: ["esik3"], message: "3. kademe eşiği 2. kademe eşiğinden büyük olmalı" });
  });
export type LeaseRow = z.infer<typeof leaseRowSchema> & { row: number };

export type DeclarationRow = DeclarationInput & { avmKodu?: string; sozlesmeNo?: string; row: number };

/* ------------------------------------------------------------------ */
/* Sayfa okuma                                                         */
/* ------------------------------------------------------------------ */

export type ParsedWorkbook = {
  malls: MallRow[];
  units: UnitRow[];
  tenants: TenantRow[];
  leases: LeaseRow[];
  declarations: DeclarationRow[];
  issues: ImportIssue[];
  /** Okunan sayfalar ve satır sayıları (boş satırlar hariç). */
  sheets: { id: SheetId; name: string; rows: number }[];
};

const LABELS: Record<string, string> = Object.fromEntries(SHEETS.flatMap((s) => s.columns.map((c) => [`${s.id}.${c.key}`, c.header])));

/** Başlık satırını bulur (ilk 5 satır içinde, en çok sütunu eşleşen) ve satırları anahtar → değer nesnesine çevirir. */
export function readRows(spec: Pick<SheetSpec, "name" | "columns">, matrix: Cell[][]): { rows: { row: number; data: Record<string, Cell> }[]; issues: ImportIssue[] } {
  const match = (h: Cell) => {
    const n = norm(h);
    if (!n) return undefined;
    return spec.columns.find((c) => norm(c.header) === n || norm(c.key) === n || (c.aliases ?? []).includes(n))?.key;
  };
  let headerIdx = -1;
  let best = 0;
  for (let i = 0; i < Math.min(5, matrix.length); i++) {
    const hits = (matrix[i] ?? []).filter((h) => match(h)).length;
    if (hits > best) {
      best = hits;
      headerIdx = i;
    }
  }
  if (headerIdx < 0) return { rows: [], issues: [{ sheet: spec.name, row: 1, message: "Başlık satırı bulunamadı: şablondaki sütun başlıklarını kullanın" }] };
  const map = new Map<number, string>();
  (matrix[headerIdx] ?? []).forEach((h, i) => {
    const k = match(h);
    if (k && ![...map.values()].includes(k)) map.set(i, k);
  });
  const missing = spec.columns.filter((c) => c.required && ![...map.values()].includes(c.key));
  if (missing.length) return { rows: [], issues: [{ sheet: spec.name, row: headerIdx + 1, message: `Eksik sütun: ${missing.map((c) => c.header).join(", ")}` }] };
  const rows: { row: number; data: Record<string, Cell> }[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const r = matrix[i];
    if (!r || r.every(blank)) continue;
    const data: Record<string, Cell> = {};
    map.forEach((key, col) => {
      data[key] = r[col];
    });
    rows.push({ row: i + 1, data });
  }
  return { rows, issues: [] };
}

function collect<T>(sheet: SheetSpec, row: number, result: z.ZodSafeParseResult<T>, issues: ImportIssue[]): T | null {
  if (result.success) return result.data;
  const seen = new Set<string>();
  for (const iss of result.error.issues) {
    const field = String(iss.path[0] ?? "");
    if (seen.has(field)) continue;
    seen.add(field);
    issues.push({ sheet: sheet.name, row, message: iss.message || `${LABELS[`${sheet.id}.${field}`] ?? field} geçersiz` });
  }
  return null;
}

/** Sayfa kimliği → hücre matrisi (ilk satırlar başlık). Her sayfa ayrı doğrulanır; tekrar eden anahtarlar hata verir. */
export function parseWorkbook(input: Partial<Record<SheetId, Cell[][]>>, limits = { rows: 20_000 }): ParsedWorkbook {
  const out: ParsedWorkbook = { malls: [], units: [], tenants: [], leases: [], declarations: [], issues: [], sheets: [] };
  const total = Object.values(input).reduce((a, m) => a + (m?.length ?? 0), 0);
  if (total > limits.rows) {
    out.issues.push({ sheet: "Dosya", row: 1, message: `Bir dosyada en fazla ${limits.rows.toLocaleString("tr-TR")} satır yüklenebilir; dosyayı bölün` });
    return out;
  }
  const dup = (sheet: SheetSpec, seen: Map<string, number>, key: string, row: number, label: string) => {
    const prev = seen.get(key);
    if (prev) {
      out.issues.push({ sheet: sheet.name, row, message: `${label} dosyada ${prev}. satırda da var`, kind: "tekrar" });
      return true;
    }
    seen.set(key, row);
    return false;
  };

  for (const spec of SHEETS) {
    const matrix = input[spec.id];
    if (!matrix) continue;
    const { rows, issues } = readRows(spec, matrix);
    out.issues.push(...issues);
    out.sheets.push({ id: spec.id, name: spec.name, rows: rows.length });
    const seen = new Map<string, number>();
    for (const { row, data: d } of rows) {
      if (spec.id === "avm") {
        const v = collect(spec, row, mallRowSchema.safeParse({ kod: str(d.kod), ad: str(d.ad), il: str(d.il), ilce: str(d.ilce), alan: num(d.alan), saatler: str(d.saatler)?.replace(/\s/g, "") }), out.issues);
        if (v && !dup(spec, seen, v.kod, row, `${v.kod} kodlu AVM`)) out.malls.push({ ...v, row });
      } else if (spec.id === "birim") {
        const v = collect(
          spec,
          row,
          unitRowSchema.safeParse({ avmKodu: str(d.avmKodu)?.toLocaleUpperCase("tr-TR"), birimKodu: str(d.birimKodu), kat: parseFloor(d.kat), netM2: num(d.netM2), brutM2: num(d.brutM2), konum: parseLocation(d.konum) }),
          out.issues,
        );
        if (v && !dup(spec, seen, `${v.avmKodu ?? ""}|${norm(v.birimKodu)}`, row, `${v.birimKodu} birimi`)) out.units.push({ ...v, row });
      } else if (spec.id === "kiraci") {
        const vergiNo = parseTaxNo(d.vergiNo);
        const turRaw = norm(d.tur);
        const tur = !turRaw ? (vergiNo?.length === 11 ? "sahis_sirketi" : "tuzel_kisi") : turRaw.startsWith("tuzel") ? "tuzel_kisi" : turRaw.startsWith("sahis") ? "sahis_sirketi" : turRaw;
        const v = collect(spec, row, tenantRowSchema.safeParse({ vergiNo, unvan: str(d.unvan), vergiDairesi: str(d.vergiDairesi), tur, eposta: str(d.eposta) }), out.issues);
        if (v && !dup(spec, seen, v.vergiNo, row, `${v.vergiNo} vergi numaralı kiracı`)) out.tenants.push({ ...v, row });
      } else if (spec.id === "sozlesme") {
        const mut = norm(d.mutabakat);
        const v = collect(
          spec,
          row,
          leaseRowSchema.safeParse({
            sozlesmeNo: str(d.sozlesmeNo),
            avmKodu: str(d.avmKodu)?.toLocaleUpperCase("tr-TR"),
            birimKodu: str(d.birimKodu),
            kiraciVergiNo: parseTaxNo(d.kiraciVergiNo),
            marka: str(d.marka),
            kategori: str(d.kategori),
            baslangic: parseDate(d.baslangic),
            bitis: parseDate(d.bitis),
            asgariKira: num(d.asgariKira),
            oran1: parseRate(d.oran1),
            esik2: num(d.esik2),
            oran2: parseRate(d.oran2),
            esik3: num(d.esik3),
            oran3: parseRate(d.oran3),
            mutabakat: !mut ? "aylik" : mut.startsWith("ay") ? "aylik" : mut.startsWith("yil") ? "yillik" : mut,
            beyanGunu: blank(d.beyanGunu) ? 10 : num(d.beyanGunu),
            iadeDusulur: parseBool(d.iadeDusulur, true),
            indirimDusulur: parseBool(d.indirimDusulur, true),
            onlineSatisDahil: parseBool(d.onlineSatisDahil, false),
            hediyeKartiDahil: parseBool(d.hediyeKartiDahil, false),
            personelSatisiDahil: parseBool(d.personelSatisiDahil, false),
            denetimHakki: parseBool(d.denetimHakki, true),
            belgeProtokolu: parseBool(d.belgeProtokolu, false),
          }),
          out.issues,
        );
        if (v && !dup(spec, seen, norm(v.sozlesmeNo), row, `${v.sozlesmeNo} numaralı sözleşme`)) out.leases.push({ ...v, row });
      } else if (spec.id === "beyan") {
        const obj: Record<string, unknown> = {};
        for (const c of EXCEL_COLUMNS) {
          let x = d[c.key];
          if (c.key === "birimKodu" && x != null) x = String(x);
          obj[c.key] = blank(x) ? undefined : x;
        }
        const v = collect(spec, row, declarationSchema.safeParse(obj), out.issues);
        if (!v) continue;
        const avmKodu = str(d.avmKodu)?.toLocaleUpperCase("tr-TR");
        // Ay ortası devirde aynı birim-dönem için iki kiracının beyanı, sözleşme numarasıyla ayrı satır olabilir (B10).
        const sozlesmeNo = str(d.sozlesmeNo);
        if (!dup(spec, seen, `${avmKodu ?? ""}|${norm(v.birimKodu)}|${v.donemTuru}|${v.donem}|${norm(sozlesmeNo ?? "")}`, row, "Aynı birim ve dönem")) out.declarations.push({ ...v, avmKodu, sozlesmeNo, row });
      }
    }
  }
  return out;
}

/** Sözleşme satırındaki kademeler → RentTier listesi (ilk kademe 0 TL'den başlar). */
export function tiersOf(v: Pick<LeaseRow, "oran1" | "esik2" | "oran2" | "esik3" | "oran3">) {
  const tiers = [{ from: 0, rate: round4(v.oran1) }];
  if (v.esik2 !== undefined && v.oran2 !== undefined) tiers.push({ from: v.esik2, rate: round4(v.oran2) });
  if (v.esik3 !== undefined && v.oran3 !== undefined) tiers.push({ from: v.esik3, rate: round4(v.oran3) });
  return tiers;
}
const round4 = (x: number) => Math.round(x * 10000) / 10000;
