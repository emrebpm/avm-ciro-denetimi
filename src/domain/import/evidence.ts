/**
 * Z raporu ve POS gün sonu toplu aktarımı (AVM tarafı): denetçinin kiracıdan topladığı ya da ÖKC/POS
 * sağlayıcısından aldığı günlük kayıtlar tek dosyada (Excel'de iki sayfa ya da tek sayfalık CSV).
 * Bu dosya yalnız okuma ve doğrulama yapar; yazma src/server/services/evidence-import.ts'te ve tek tek
 * kayıtla aynı kuralları (src/server/services/ingest.ts insertZReport / insertPosEod) kullanır.
 */
import { posEodSchema, zReportSchema, type PosEodInput, type ZReportInput } from "@/domain/ingest/schemas";
import { splitCsvLine } from "@/domain/reconciliation/bank";
import { norm, parseDate, readRows, type Cell, type ColumnSpec, type ImportIssue } from "./sheets";

export type EvidenceSheetId = "z" | "pos";
export type EvidenceSheetSpec = { id: EvidenceSheetId; name: string; aliases: string[]; note: string; columns: ColumnSpec[] };

export const EVIDENCE_SHEETS: EvidenceSheetSpec[] = [
  {
    id: "z",
    name: "Z raporları",
    aliases: ["zraporlari", "zraporu", "z", "okc", "okczraporlari", "gunsonuzraporlari"],
    note: "Her yazar kasanın (ÖKC) her iş günü bir satır. Seri no Cihazlar sayfasındaki gibi yazılır; tutarlar Z raporundaki gibi.",
    columns: [
      { key: "cihazSeriNo", header: "ÖKC seri no", required: true, note: "Z raporunun üstündeki cihaz (mali hafıza) seri numarası", example: "JI20012345", aliases: ["cihazserino", "serino", "okcserino", "cihaz", "okc"] },
      { key: "isGunu", header: "İş günü", required: true, note: "GG.AA.YYYY", example: "15.11.2026", aliases: ["tarih", "gun", "isgunutarihi"] },
      { key: "zNo", header: "Z no", required: true, note: "Z raporu sıra numarası", example: 1452, aliases: ["zraporuno", "znumarasi", "zsirano"] },
      { key: "kumulatifToplam", header: "Kümülatif toplam", required: true, note: "KDV dahil, cihazın ilk günden bu yana toplamı", example: 48250310.4, aliases: ["kumulatif", "malihafizatoplami"] },
      { key: "kdvHaricToplam", header: "KDV hariç toplam", required: true, note: "Günün satışı, KDV hariç", example: 41230.5, aliases: ["kdvharic", "matrah", "nettoplam"] },
      { key: "kdvToplam", header: "KDV toplam", required: true, note: "", example: 4123.05, aliases: ["kdv"] },
      { key: "kartToplam", header: "Kart toplam", note: "KDV dahil (boşsa 0)", example: 38900, aliases: ["kart", "kredikarti"] },
      { key: "nakitToplam", header: "Nakit toplam", note: "KDV dahil (boşsa 0)", example: 6453.55, aliases: ["nakit"] },
      { key: "digerToplam", header: "Diğer toplam", note: "Yemek kartı, havale vb. (boşsa 0)", example: 0, aliases: ["diger"] },
      { key: "fisAdedi", header: "Fiş adedi", required: true, note: "", example: 212, aliases: ["fissayisi", "fis"] },
      { key: "iptalAdedi", header: "İptal adedi", note: "Boşsa 0", example: 3, aliases: ["iptal", "iptalsayisi"] },
      { key: "iadeToplam", header: "İade toplam", note: "Boşsa 0", example: 0, aliases: ["iade"] },
    ],
  },
  {
    id: "pos",
    name: "POS gün sonu",
    aliases: ["posgunsonu", "posgunsonlari", "pos", "bankapos", "posraporlari"],
    note: "Her banka POS terminalinin her iş günü bir satır (bankanın gün sonu raporu). Terminal no Cihazlar sayfasındaki gibi yazılır.",
    columns: [
      { key: "terminalId", header: "Terminal no", required: true, note: "Bankanın verdiği terminal (üye iş yeri) numarası", example: "TRM00451", aliases: ["terminal", "terminalid", "terminalno", "uyeisyerino", "isyerino"] },
      { key: "isGunu", header: "İş günü", required: true, note: "GG.AA.YYYY", example: "15.11.2026", aliases: ["tarih", "gun"] },
      { key: "kartToplam", header: "Kart toplam", required: true, note: "KDV dahil, günün kartlı satışı", example: 38900, aliases: ["kart", "tutar", "toplam"] },
      { key: "islemAdedi", header: "İşlem adedi", required: true, note: "", example: 175, aliases: ["islem", "islemsayisi", "adet"] },
      { key: "iadeToplam", header: "İade toplam", note: "Boşsa 0", example: 0, aliases: ["iade"] },
    ],
  },
];

export const evidenceSheet = (id: EvidenceSheetId) => EVIDENCE_SHEETS.find((s) => s.id === id)!;

/** Sayfa adını tanır ("Z raporları", "z raporu", "POS gün sonu"). */
export function identifyEvidenceSheet(name: string): EvidenceSheetId | null {
  const n = norm(name);
  for (const s of EVIDENCE_SHEETS) if (norm(s.name) === n || s.aliases.includes(n)) return s.id;
  for (const s of EVIDENCE_SHEETS) if (s.aliases.some((a) => a.length > 2 && n.startsWith(a))) return s.id;
  return null;
}

/** Başlıksız ya da tek sayfalık dosyada (CSV) hangi sayfa olduğunu başlık satırından bulur. */
export function identifyByHeader(matrix: Cell[][]): EvidenceSheetId | null {
  let best: { id: EvidenceSheetId; hits: number } | null = null;
  for (const spec of EVIDENCE_SHEETS) {
    const keys = new Set(spec.columns.filter((c) => c.required).flatMap((c) => [norm(c.header), norm(c.key), ...(c.aliases ?? [])]));
    for (const row of matrix.slice(0, 5)) {
      const hits = (row ?? []).filter((h) => keys.has(norm(h))).length;
      // Z sayfasının "Z no" ve "Kümülatif toplam" sütunları POS'ta yoktur; eşit eşleşmede daha çok zorunlu sütunu olan kazanır.
      if (hits >= 2 && (!best || hits > best.hits)) best = { id: spec.id, hits };
    }
  }
  return best?.id ?? null;
}

/** CSV metnini hücre matrisine çevirir. Ayırıcı (; , sekme) başlık satırından bulunur. */
export function csvMatrix(text: string): Cell[][] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const head = lines.find((l) => l.trim()) ?? "";
  const sep = [";", "\t", ","].map((s) => ({ s, n: head.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  return lines.map((l) => (l.trim() ? splitCsvLine(l, sep) : []));
}

export type ZRow = { row: number; input: ZReportInput };
export type PosRow = { row: number; input: PosEodInput };
export type ParsedEvidence = { z: ZRow[]; pos: PosRow[]; issues: ImportIssue[]; sheets: { id: EvidenceSheetId; name: string; rows: number }[] };

const blank = (v: Cell) => v == null || (typeof v === "string" && v.trim() === "");
/**
 * Cihaz kodu karşılaştırma anahtarı: boşluk atılır, büyük harfe çevrilir. Seri numaraları Latin harflidir;
 * Türkçe büyük harf kuralı kullanılmaz ("ji" → "JI", "Jİ" değil).
 */
export const deviceKey = (s: string) => s.replace(/\s+/g, "").toUpperCase();
/** Seri ve terminal numarası Excel'de sayı olarak gelebilir; metne çevrilir. */
const code = (v: Cell) => (blank(v) ? undefined : deviceKey(String(v)));
/** Tutar: sayı ise olduğu gibi, metin ise şema Türkçe yazımı okur. */
const val = (v: Cell) => (blank(v) ? undefined : v instanceof Date ? Number.NaN : v);

function collect<T>(sheet: string, row: number, result: { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } }, issues: ImportIssue[]): T | null {
  if (result.success) return result.data;
  const seen = new Set<string>();
  for (const iss of result.error.issues) {
    const field = String(iss.path[0] ?? "");
    if (seen.has(field)) continue;
    seen.add(field);
    issues.push({ sheet, row, message: iss.message });
  }
  return null;
}

/** Sayfa kimliği → hücre matrisi. Satırlar doğrulanır; dosya içinde tekrar eden Z ya da gün sonu hata verir. */
export function parseEvidenceWorkbook(input: Partial<Record<EvidenceSheetId, Cell[][]>>, limits = { rows: 10_000 }): ParsedEvidence {
  const out: ParsedEvidence = { z: [], pos: [], issues: [], sheets: [] };
  const total = Object.values(input).reduce((a, m) => a + (m?.length ?? 0), 0);
  if (total > limits.rows) {
    out.issues.push({ sheet: "Dosya", row: 1, message: `Bir dosyada en fazla ${limits.rows.toLocaleString("tr-TR")} satır yüklenebilir; dosyayı aylara bölün` });
    return out;
  }
  for (const spec of EVIDENCE_SHEETS) {
    const matrix = input[spec.id];
    if (!matrix) continue;
    const { rows, issues } = readRows(spec, matrix);
    out.issues.push(...issues);
    out.sheets.push({ id: spec.id, name: spec.name, rows: rows.length });
    const seen = new Map<string, number>();
    const dup = (key: string, row: number, label: string) => {
      const prev = seen.get(key);
      if (prev) {
        out.issues.push({ sheet: spec.name, row, message: `${label} dosyada ${prev}. satırda da var`, kind: "tekrar" });
        return true;
      }
      seen.set(key, row);
      return false;
    };
    for (const { row, data: d } of rows) {
      const isGunu = parseDate(d.isGunu) ?? (blank(d.isGunu) ? undefined : String(d.isGunu));
      if (spec.id === "z") {
        const v = collect(
          spec.name,
          row,
          zReportSchema.safeParse({
            cihazSeriNo: code(d.cihazSeriNo),
            isGunu,
            zNo: val(d.zNo),
            kumulatifToplam: val(d.kumulatifToplam),
            kdvHaricToplam: val(d.kdvHaricToplam),
            kdvToplam: val(d.kdvToplam),
            kartToplam: val(d.kartToplam),
            nakitToplam: val(d.nakitToplam),
            digerToplam: val(d.digerToplam),
            fisAdedi: val(d.fisAdedi),
            iptalAdedi: val(d.iptalAdedi),
            iadeToplam: val(d.iadeToplam),
          }),
          out.issues,
        );
        if (v && !dup(`${v.cihazSeriNo}|${v.zNo}`, row, `${v.cihazSeriNo} cihazının ${v.zNo} numaralı Z raporu`)) out.z.push({ row, input: v });
      } else {
        const v = collect(
          spec.name,
          row,
          posEodSchema.safeParse({ terminalId: code(d.terminalId), isGunu, kartToplam: val(d.kartToplam), islemAdedi: val(d.islemAdedi), iadeToplam: val(d.iadeToplam) }),
          out.issues,
        );
        if (v && !dup(`${v.terminalId}|${v.isGunu}`, row, `${v.terminalId} terminalinin ${v.isGunu.split("-").reverse().join(".")} gün sonu`)) out.pos.push({ row, input: v });
      }
    }
  }
  return out;
}
