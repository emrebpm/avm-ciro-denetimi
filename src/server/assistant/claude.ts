import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GRAINS, METRICS, normalizePlan, PERIODS, QueryPlanSchema, type QueryPlan } from "@/domain/assistant/plan";
import { formatMonth } from "@/lib/format";

/*
 * Soruyu sorgu planına çeviren Claude çağrısı. Modele yalnız soru, kategori ve AVM adları ile son kapanan
 * ay gider; kiracı rakamları gitmez (rakamlar planla veritabanında hesaplanır).
 * ANTHROPIC_API_KEY yoksa asistan demo ayrıştırıcısıyla çalışır.
 * Model: ASISTAN_MODEL (varsayılan claude-opus-5-5). Daha ucuz seçenek: claude-haiku-5-5.
 */

const MODEL = process.env.ASISTAN_MODEL?.trim() || "claude-opus-5-5";
/** Sunucu tarafı yedek model (ret durumunda) yalnız bu modellerde var. */
const FALLBACK_MODELS = /^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5)/;

export const assistantMode = (): "claude" | "demo" => (process.env.ANTHROPIC_API_KEY ? "claude" : "demo");
export const assistantModel = () => MODEL;

const SYSTEM = `Bir AVM ciro denetimi uygulamasında kullanıcının Türkçe sorusunu sorgu planına çevirirsin.
Plan veritabanında sabit kodla çalışır; sen yalnız alanları doldurursun.

Göstergeler (metric):
${Object.entries(METRICS)
  .map(([k, v]) => `- ${k}: ${v.label}`)
  .join("\n")}
(net_ciro: kiracının aylık beyanlarındaki KDV hariç net ciro; ciro_m2: aylık ciro / net m²; kira_etkisi: modelin tahmin ettiği eksik beyanın kira karşılığı; risk: 0-100 risk puanı; gec_beyan: süresinden sonra verilen aylık beyan sayısı; kira_ciro_orani: tahakkuk eden kira / net ciro)

Kırılım (grain): ${Object.entries(GRAINS)
  .map(([k, v]) => `${k} (${v})`)
  .join(", ")}. "Mağaza", "marka" ve "kiracı" kiraci demektir. Zaman seyri sorulursa ay.
Dönem (period): ${Object.entries(PERIODS)
  .map(([k, v]) => `${k} (${v})`)
  .join(", ")}. Belirtilmemişse son_12_ay. Belirli aylar sorulursa aralik ve from/to (YYYY-AA).
compare: "geçen yıla göre" gecen_yil, "önceki döneme / geçen aya göre" onceki_donem, kıyas yoksa yok. "Düşen", "artan", "büyüyen" gibi değişim soruları kıyas ister (belirtilmemişse gecen_yil).
rank_by ve sort: "en çok düşen" → degisim_yuzde + artan; "en çok artan" → degisim_yuzde + azalan; "en yüksek" → deger + azalan; "en düşük" → deger + artan. Tutar farkı açıkça istenirse degisim.
Filtrelerde yalnız verilen listelerdeki adları kullan. Başlık kısa ve Türkçe olsun.
Soru bu göstergelerle yanıtlanamıyorsa (kişisel bilgi, gelecek tahmini, tavsiye, veri dışı konu) unsupported alanına kısa Türkçe neden yaz; diğer alanları makul varsayılanlarla doldur.`;

const cache = new Map<string, QueryPlan>();
const usage = new Map<number, number[]>();
const HOURLY_LIMIT = 40;

export async function planWithClaude(
  question: string,
  ctx: { userId: number; categories: string[]; malls: string[]; lastMonth: string },
): Promise<{ plan?: QueryPlan; error?: string }> {
  const key = `${ctx.lastMonth}|${question.trim().toLocaleLowerCase("tr")}`;
  const hit = cache.get(key);
  if (hit) return { plan: hit };

  const now = Date.now();
  const recent = (usage.get(ctx.userId) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= HOURLY_LIMIT) return { error: "Bir saatte en çok 40 soru sorulabilir. Biraz sonra yeniden deneyin." };
  usage.set(ctx.userId, [...recent, now]);

  const client = new Anthropic({ timeout: 30_000, maxRetries: 1 });
  try {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      ...(FALLBACK_MODELS.test(MODEL) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "low", format: betaZodOutputFormat(QueryPlanSchema) },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `Son kapanan ay: ${formatMonth(ctx.lastMonth)} (${ctx.lastMonth.slice(0, 7)})\nKategoriler: ${ctx.categories.join(", ")}\nAVM'ler: ${ctx.malls.join(", ")}\n\nSoru: ${question.slice(0, 500)}`,
        },
      ],
    });
    if (res.stop_reason === "refusal") return { error: "Bu soru yanıtlanamadı. Soruyu ciro, kira, risk veya beyan üzerinden yeniden sorun." };
    if (!res.parsed_output) return { error: "Soru anlaşılamadı. Örneklerdeki gibi sormayı deneyin." };
    const plan = normalizePlan(res.parsed_output);
    if (cache.size > 300) cache.delete(cache.keys().next().value as string);
    cache.set(key, plan);
    return { plan };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: "Yapay zekâ anahtarı geçersiz. Yönetici ANTHROPIC_API_KEY değerini kontrol etmeli." };
    if (e instanceof Anthropic.RateLimitError) return { error: "Yapay zekâ servisi şu an yoğun. Bir dakika sonra yeniden deneyin." };
    if (e instanceof Anthropic.APIError) return { error: `Yapay zekâ servisine ulaşılamadı (${e.status ?? "bağlantı"}). Biraz sonra yeniden deneyin.` };
    throw e;
  }
}
