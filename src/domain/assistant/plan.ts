/**
 * Doğal dille soru: soru önce güvenli bir "sorgu planı"na çevrilir, plan veritabanında sabit kodla çalışır.
 * Model (Claude) yalnız planı üretir; SQL yazmaz, veriye dokunmaz, rakamları görmez. Anahtar yoksa
 * aynı planı kurallarla üreten demo ayrıştırıcısı çalışır (sık soruları anlar).
 */
import { z } from "zod";
import { addMonths, monthStart } from "@/lib/dates";
import { formatMonth } from "@/lib/format";

export const METRICS = {
  net_ciro: { label: "Net ciro", unit: "tl" },
  ciro_m2: { label: "Aylık m² verimi", unit: "tl" },
  kira_etkisi: { label: "Tahmini kira etkisi", unit: "tl" },
  risk: { label: "Risk puanı", unit: "puan" },
  gec_beyan: { label: "Geç beyan sayısı", unit: "adet" },
  kira_ciro_orani: { label: "Kira / ciro oranı", unit: "oran" },
} as const;
export type Metric = keyof typeof METRICS;

export const GRAINS = { kiraci: "Kiracı (mağaza)", kategori: "Kategori", avm: "AVM", ay: "Ay" } as const;
export type Grain = keyof typeof GRAINS;

export const PERIODS = {
  son_ay: "Son kapanan ay",
  son_3_ay: "Son 3 ay",
  son_6_ay: "Son 6 ay",
  son_12_ay: "Son 12 ay",
  bu_yil: "Bu yıl (yılbaşından bu yana)",
  gecen_yil: "Geçen yıl",
  aralik: "Belirli aralık",
} as const;
export type PeriodKind = keyof typeof PERIODS;

/*
 * Modelin dolduracağı şema. Yapılandırılmış çıktıda sayı ve metin sınırları (min/max, desen) her zaman
 * zorlanmadığı için şema geniş tutulur; sınırlar normalizePlan'da uygulanır.
 */
export const QueryPlanSchema = z.object({
  /** Planın kısa Türkçe başlığı; tablonun üstünde görünür. */
  title: z.string().describe("Kısa Türkçe başlık, en çok 80 karakter"),
  metric: z.enum(Object.keys(METRICS) as [Metric, ...Metric[]]),
  grain: z.enum(Object.keys(GRAINS) as [Grain, ...Grain[]]),
  period: z.enum(Object.keys(PERIODS) as [PeriodKind, ...PeriodKind[]]),
  from: z.string().nullable().describe("Yalnız period 'aralik' ise başlangıç ayı, YYYY-AA; değilse null"),
  to: z.string().nullable().describe("Yalnız period 'aralik' ise bitiş ayı, YYYY-AA; değilse null"),
  compare: z.enum(["yok", "gecen_yil", "onceki_donem"]),
  rank_by: z.enum(["deger", "degisim", "degisim_yuzde"]).describe("Sıralama: değer, kıyasa göre fark veya yüzde fark (kıyas yoksa 'deger')"),
  sort: z.enum(["artan", "azalan"]),
  limit: z.number().int().describe("Satır sayısı, 1-50; soruda yoksa 10, aylık kırılımda 12"),
  category: z.string().nullable().describe("Kategori adı filtresi (listeden), yoksa null"),
  mall: z.string().nullable().describe("AVM adı filtresi (listeden), yoksa null"),
  brand: z.string().nullable().describe("Marka adı filtresi, yoksa null"),
  unsupported: z.string().nullable().describe("Soru bu göstergelerle yanıtlanamıyorsa kısa Türkçe nedeni; yanıtlanabiliyorsa null"),
});
export type QueryPlan = z.infer<typeof QueryPlanSchema>;

const clip = (v: string | null, n: number) => {
  const t = v?.trim();
  return t ? t.slice(0, n) : null;
};
const ym = (v: string | null) => (v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v.trim()) ? v.trim() : null);

/** Modelden (veya ayrıştırıcıdan) gelen planı sınırlar içine alır. */
export function normalizePlan(p: QueryPlan): QueryPlan {
  const compare = p.compare;
  return {
    ...p,
    title: clip(p.title, 120) ?? "Sonuç",
    from: p.period === "aralik" ? ym(p.from) : null,
    to: p.period === "aralik" ? ym(p.to) : null,
    rank_by: compare === "yok" ? "deger" : p.rank_by,
    limit: Math.max(1, Math.min(50, Math.round(Number(p.limit) || 10))),
    category: clip(p.category, 60),
    mall: clip(p.mall, 60),
    brand: clip(p.brand, 60),
    unsupported: clip(p.unsupported, 300),
  };
}

export type PeriodRange = { from: string; to: string; months: number; cmpFrom: string | null; cmpTo: string | null };

/** Planın dönemini ay başı tarihlerine çevirir. lastMonth: son kapanan ay (YYYY-MM-01). */
export function resolvePeriod(plan: Pick<QueryPlan, "period" | "from" | "to" | "compare">, lastMonth: string): PeriodRange {
  let from: string;
  let to = lastMonth;
  switch (plan.period) {
    case "son_ay":
      from = lastMonth;
      break;
    case "son_3_ay":
      from = addMonths(lastMonth, -2);
      break;
    case "son_6_ay":
      from = addMonths(lastMonth, -5);
      break;
    case "bu_yil":
      from = `${lastMonth.slice(0, 4)}-01-01`;
      break;
    case "gecen_yil": {
      const y = Number(lastMonth.slice(0, 4)) - 1;
      from = `${y}-01-01`;
      to = `${y}-12-01`;
      break;
    }
    case "aralik": {
      const f = plan.from ? `${plan.from}-01` : addMonths(lastMonth, -11);
      const t = plan.to ? `${plan.to}-01` : lastMonth;
      from = f <= t ? f : t;
      to = f <= t ? t : f;
      if (to > lastMonth) to = lastMonth;
      if (from > to) from = to;
      break;
    }
    default:
      from = addMonths(lastMonth, -11);
  }
  from = monthStart(from);
  const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
  const shift = plan.compare === "gecen_yil" ? -12 : plan.compare === "onceki_donem" ? -months : 0;
  return { from, to, months, cmpFrom: shift ? addMonths(from, shift) : null, cmpTo: shift ? addMonths(to, shift) : null };
}

export const periodText = (from: string, to: string) => (from === to ? formatMonth(from) : `${formatMonth(from)} – ${formatMonth(to)}`);

/** Planı kullanıcıya okunur biçimde anlatır ("Nasıl yorumladım?"). */
export function describePlan(plan: QueryPlan, r: PeriodRange): string[] {
  const out = [
    `Gösterge: ${METRICS[plan.metric].label}`,
    `Kırılım: ${GRAINS[plan.grain]}`,
    `Dönem: ${periodText(r.from, r.to)}`,
  ];
  if (r.cmpFrom && r.cmpTo) out.push(`Kıyas: ${plan.compare === "gecen_yil" ? "geçen yılın aynı dönemi" : "önceki dönem"} (${periodText(r.cmpFrom, r.cmpTo)})`);
  const by = plan.rank_by === "deger" ? "değere" : plan.rank_by === "degisim" ? "farka" : "yüzde değişime";
  if (plan.grain !== "ay") out.push(`Sıralama: ${by} göre ${plan.sort === "artan" ? "küçükten büyüğe" : "büyükten küçüğe"}, ilk ${plan.limit}`);
  const f = [plan.category && `kategori "${plan.category}"`, plan.mall && `AVM "${plan.mall}"`, plan.brand && `marka "${plan.brand}"`].filter(Boolean);
  if (f.length) out.push(`Filtre: ${f.join(", ")}`);
  return out;
}

const fold = (s: string) =>
  s
    .replace(/[İI]/g, "i")
    .replace(/ı/g, "i")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * Anahtarsız (demo) ayrıştırıcı: sık sorulan kalıpları plana çevirir. Anlamazsa null döner.
 * categories / malls: filtre için ekrandaki adlar.
 */
export function parseQuestionDemo(question: string, ctx: { categories: string[]; malls: string[] }): QueryPlan | null {
  const q = fold(question);
  if (q.trim().length < 4) return null;
  const has = (...w: string[]) => w.some((x) => q.includes(fold(x)));

  const metric: Metric = has("m2", "m²", "metrekare", "verim")
    ? "ciro_m2"
    : has("kira etkisi", "kira kaybi", "kayip", "kacak")
      ? "kira_etkisi"
      : has("risk")
        ? "risk"
        : has("gec beyan", "gecik", "gec kal", "zamaninda")
          ? "gec_beyan"
          : has("kira/ciro", "kira / ciro", "kira orani", "doluluk maliyeti", "ocr")
            ? "kira_ciro_orani"
            : has("ciro", "satis", "hasilat", "dusen", "artan", "buyuyen")
              ? "net_ciro"
              : ("" as Metric);
  if (!metric) return null;

  const grain: Grain = has("kategori", "sektor") ? "kategori" : /\bavm(ler)?\b/.test(q) && !has("kiraci", "magaza", "marka") ? "avm" : has("aylik", "ay ay", "trend", "seyir", "her ay") ? "ay" : "kiraci";

  const compare = has("gecen yila", "gecen yilin", "gecen yilla", "yillik", "gecen yil ayni", "kiyas") ? "gecen_yil" : has("onceki", "bir onceki") ? "onceki_donem" : has("dusen", "artan", "buyuyen", "gerileyen", "azalan", "degisim") ? "gecen_yil" : "yok";

  const down = has("dusen", "azalan", "gerileyen", "en dusuk", "en kotu", "en az", "kucul");
  const rank_by = compare !== "yok" && has("dusen", "artan", "buyuyen", "gerileyen", "azalan", "degisim") ? "degisim_yuzde" : "deger";
  const sort = down ? "artan" : "azalan";

  const period: PeriodKind = has("son 3 ay", "son uc ay", "ceyrek")
    ? "son_3_ay"
    : has("son 6 ay", "son alti ay")
      ? "son_6_ay"
      : has("bu yil", "yilbasindan")
        ? "bu_yil"
        : has("gecen yil") && !has("gecen yila", "gecen yilin", "gecen yilla", "kiyas", "gore")
          ? "gecen_yil"
        : has("gecen ay", "son ay", "bu ay")
          ? "son_ay"
          : "son_12_ay";

  // Satır sayısı: "son 3 ay", "2026" gibi dönem ifadeleri çıkarıldıktan sonra kalan ilk sayı.
  const rest = q.replace(/\bson (\d+|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|on iki) ay\w*/g, " ").replace(/\b(19|20)\d{2}\b/g, " ");
  const n = rest.match(/\b(\d{1,2})\b/);
  const words: Record<string, number> = { bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10 };
  const w = Object.keys(words).find((k) => new RegExp(`\\b${k}\\b`).test(rest));
  const limit = Math.min(50, Math.max(1, n ? Number(n[1]) : w ? words[w] : grain === "ay" ? 12 : grain === "kiraci" ? 10 : 50));

  const category = ctx.categories.find((c) => q.includes(fold(c))) ?? null;
  const mall = ctx.malls.find((m) => q.includes(fold(m)) || q.includes(fold(m.split(" ")[0]))) ?? null;

  const title = buildTitle({ metric, grain, compare, sort, rank_by, limit });
  return { title, metric, grain, period, from: null, to: null, compare, rank_by, sort, limit, category, mall, brand: null, unsupported: null };
}

function buildTitle(p: Pick<QueryPlan, "metric" | "grain" | "compare" | "sort" | "rank_by" | "limit">) {
  const m = METRICS[p.metric].label.toLocaleLowerCase("tr");
  if (p.grain === "ay") return `Aylık ${m}`;
  const who = p.grain === "kiraci" ? "kiracı" : p.grain === "kategori" ? "kategori" : "AVM";
  if (p.rank_by !== "deger") return `${p.compare === "gecen_yil" ? "Geçen yıla göre" : "Önceki döneme göre"} ${m} en çok ${p.sort === "artan" ? "düşen" : "artan"} ${p.limit} ${who}`;
  return `${m.charAt(0).toLocaleUpperCase("tr") + m.slice(1)} en ${p.sort === "artan" ? "düşük" : "yüksek"} ${p.limit} ${who}`;
}

export const EXAMPLE_QUESTIONS = [
  "Geçen yıla göre cirosu en çok düşen 5 kiracı hangisi?",
  "Son 3 ayda m² verimi en düşük 10 mağaza",
  "Kategorilere göre son 12 ay net ciro",
  "Tahmini kira etkisi en yüksek 10 kiracı",
  "En çok geç beyan veren kiracılar",
  "Aylık net ciro seyri, geçen yılla kıyaslı",
];
