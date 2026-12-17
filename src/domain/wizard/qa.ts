/**
 * Sihirbaz soru-cevap: soru önce bir "niyet"e (intent) çevrilir, cevap sabit kodla föyden ve veritabanından
 * üretilir. Anahtar yoksa niyet kurallarla bulunur (bu dosya); Claude bağlıysa niyeti model seçer, rakamları
 * yine platform hesaplar. Niyet bulunamazsa sorgu planı ayrıştırıcısına (Soru sor) devredilir.
 */
import { z } from "zod";

export const INTENTS = {
  ozet: "Genel durum özeti",
  neden: "Bir mağaza neden riskli / mağaza dosyası",
  en_riskli: "En riskli mağazalar",
  kayip: "Toplam tahmini kira kaybı ve kaynakları",
  beyan: "Geç ya da verilmeyen beyanlar",
  odeme: "Vadesi geçen kira ve ihtar adayları",
  ayrilma: "Ayrılma riski yüksek kiracılar",
  z_eksik: "Z raporu gelmeyen mağazalar",
  kategori: "Kategori karşılaştırması",
  ne_yapmali: "Ne yapmalıyız (karar önerileri)",
  notlar: "Karne notu dağılımı",
  plan: "Denetim planı ve iş yükü",
  sorgu: "Ciro, m² verimi, kira/ciro gibi gösterge sorgusu",
  yardim: "Anlaşılamadı",
} as const;
export type Intent = keyof typeof INTENTS;

export const IntentSchema = z.object({
  intent: z.enum(Object.keys(INTENTS) as [Intent, ...Intent[]]),
  store: z.string().nullable().describe("Soruda geçen mağaza: marka adı ya da birim kodu (ör. L-120); yoksa null"),
  category: z.string().nullable().describe("Soruda geçen kategori adı (listeden); yoksa null"),
  n: z.number().int().describe("Kaç satır istendi; belirtilmemişse 5"),
});
export type IntentResult = z.infer<typeof IntentSchema>;

export const fold = (s: string) =>
  s
    .replace(/[İI]/g, "i")
    .replace(/ı/g, "i")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/** Anahtar sözcük bir sözcüğün başında mı: "neden riskli" içindeki "en riskli" sayılmaz; kök eşleşmesi (ayril → ayrilacak) korunur. */
function startsWord(q: string, word: string): boolean {
  let i = q.indexOf(word);
  while (i >= 0) {
    if (i === 0 || !/[a-z0-9]/.test(q[i - 1])) return true;
    i = q.indexOf(word, i + 1);
  }
  return false;
}

export type StoreRef = { leaseId: number; brand: string; unit: string };

/** Sorudaki mağazayı bulur: birim kodu (L-120, DF-02) ya da marka adının ilk anlamlı sözcüğü. */
export function matchStore(question: string, stores: StoreRef[]): StoreRef | null {
  const q = fold(question);
  const code = q.match(/\b([a-z]{1,3})[- ]?(\d{2,4})\b/);
  if (code) {
    const norm = `${code[1]}-${code[2]}`;
    const hit = stores.find((s) => fold(s.unit).replace(/\s/g, "") === norm);
    if (hit) return hit;
  }
  let best: { s: StoreRef; len: number } | null = null;
  for (const s of stores) {
    const b = fold(s.brand);
    if (q.includes(b) && (!best || b.length > best.len)) best = { s, len: b.length };
  }
  if (best) return best.s;
  for (const s of stores) {
    const first = fold(s.brand).split(/\s+/).find((w) => w.length >= 4);
    if (first && new RegExp(`\\b${first}`).test(q)) return s;
  }
  return null;
}

/** Kurallarla niyet (demo modu ve yapay zekâ yedeği). */
export function parseIntent(question: string, ctx: { stores: StoreRef[]; categories: string[] }): IntentResult {
  const q = fold(question);
  const has = (...w: string[]) => w.some((x) => startsWord(q, fold(x)));
  const nMatch = q.replace(/\b(19|20)\d{2}\b/g, " ").replace(/\b[a-z]{1,3}-?\d{2,4}\b/g, " ").match(/\b(\d{1,2})\b/);
  const n = Math.max(1, Math.min(25, nMatch ? Number(nMatch[1]) : 5));
  const category = ctx.categories.find((c) => q.includes(fold(c))) ?? null;
  const store = matchStore(question, ctx.stores);
  const base = { store: store ? `${store.brand} ${store.unit}` : null, category, n };

  if (store && !has("en riskli", "kategori")) return { intent: "neden", ...base };
  if (has("ne yapmali", "ne yapalim", "oneri", "aksiyon", "eylem", "karar")) return { intent: "ne_yapmali", ...base };
  if (has("plan", "adam-gun", "adam gun", "is yuku", "hangi magazalari denetle", "once hangi")) return { intent: "plan", ...base };
  if (has("z raporu", "z gelmeyen", "belgesiz", "belge gelmeyen")) return { intent: "z_eksik", ...base };
  if (has("ayril", "churn", "kapan", "cikis", "yenilemeyecek", "terk")) return { intent: "ayrilma", ...base };
  if (has("odeme", "borc", "vadesi", "tahsil", "ihtar", "alacak", "gecikmis kira")) return { intent: "odeme", ...base };
  if (has("beyan vermeyen", "beyan etmeyen", "eksik beyan", "gec beyan", "beyani gelmeyen", "verilmeyen beyan", "beyan gecik")) return { intent: "beyan", ...base };
  if (has("kayip", "kacak", "kira etkisi", "ne kadar para", "kira farki", "toplam etki")) return { intent: "kayip", ...base };
  if (has("en riskli", "riskli", "supheli", "oncelik", "denetlenmeli", "hangi magaza")) return { intent: "en_riskli", ...base };
  if (has("karne notu", "not dagilimi", "notlar", "kac e", "kac d")) return { intent: "notlar", ...base };
  if (category && !has("ciro", "m2", "verim", "kira/ciro")) return { intent: "kategori", ...base };
  if (has("kategori", "sektor") && !has("ciro", "m2", "verim")) return { intent: "kategori", ...base };
  if (has("ozet", "durum", "genel", "nasil gidiyor", "rapor ver")) return { intent: "ozet", ...base };
  if (has("ciro", "satis", "m2", "metrekare", "verim", "kira/ciro", "kira orani", "risk puani", "hasilat")) return { intent: "sorgu", ...base };
  return { intent: "yardim", ...base };
}

export const WIZARD_EXAMPLES = [
  "Genel durum nasıl?",
  "En riskli 5 mağaza hangisi?",
  "Vadi neden riskli?",
  "Toplam tahmini kira kaybı ne kadar?",
  "Beyan vermeyen kiracılar kimler?",
  "Vadesi geçen kira ve ihtar adayları",
  "Ayrılma riski yüksek kiracılar",
  "Ne yapmalıyız?",
  "Geçen yıla göre cirosu en çok düşen 5 kiracı",
];

/** Kiracı beyan asistanı: sık sorulan sorular (kurallı). */
export const TENANT_TOPICS = {
  son_gun: "Beyanımın son günü ne zaman?",
  duzelt: "Yanlış beyanı nasıl düzeltirim?",
  ceza: "Geç beyan edersem ne olur?",
  kira: "Kiram nasıl hesaplandı?",
  belge: "Hangi belgeleri yüklemeliyim?",
  excel: "Toplu beyanı Excel ile nasıl veririm?",
  api: "Kasa (ÖKC) ya da ERP'den otomatik gönderebilir miyim?",
} as const;
export type TenantTopic = keyof typeof TENANT_TOPICS;

export function parseTenantTopic(question: string): TenantTopic | null {
  const q = fold(question);
  const has = (...w: string[]) => w.some((x) => startsWord(q, fold(x)));
  if (has("duzelt", "yanlis", "hata", "degistir")) return "duzelt";
  if (has("ceza", "gec", "gecik")) return "ceza";
  if (has("son gun", "ne zaman", "sure", "tarih")) return "son_gun";
  if (has("kira", "hesap", "fatura")) return "kira";
  if (has("belge", "z raporu", "yukle", "talep")) return "belge";
  if (has("excel", "toplu")) return "excel";
  if (has("api", "otomatik", "okc", "erp", "entegrasyon", "kasa")) return "api";
  return null;
}
