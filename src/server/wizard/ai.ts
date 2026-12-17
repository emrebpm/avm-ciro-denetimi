import "server-only";
import { createHash } from "node:crypto";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { aiClient, aiEnabled, aiErrorText, fallbackParams, takeQuota } from "@/server/ai/common";
import { INTENTS, IntentSchema, parseIntent, type IntentResult, type StoreRef } from "@/domain/wizard/qa";

/*
 * Sihirbazın yapay zekâ katmanı. İki mod:
 *  - demo (ANTHROPIC_API_KEY yok ya da SIHIRBAZ_AI=kapali): metinler src/domain/wizard/narrative.ts kurallarıyla,
 *    soru niyeti src/domain/wizard/qa.ts ayrıştırıcısıyla üretilir. Ücretsizdir, her zaman çalışır.
 *  - claude: aynı bilgi föyü Claude'a gider, metni model yazar; niyeti model seçer. Rakamlar yine platformdan gelir.
 *    Modele giden föyde kiracı ve marka adları takma adla (M1, M2 …) değiştirilir, yanıtta geri yazılır.
 *    Model: SIHIRBAZ_MODEL, yoksa ASISTAN_MODEL, yoksa claude-opus-5-5. Hata ya da kota aşımında demo metni döner.
 */

export const wizardMode = (): "claude" | "demo" => (aiEnabled() && process.env.SIHIRBAZ_AI?.trim() !== "kapali" ? "claude" : "demo");
export const wizardModel = () => process.env.SIHIRBAZ_MODEL?.trim() || process.env.ASISTAN_MODEL?.trim() || "claude-opus-5-5";
export const generatorLabel = () => (wizardMode() === "claude" ? `claude:${wizardModel()}` : "demo");

const HOURLY_LIMIT = 60;
const cache = new Map<string, string>();

const SYSTEM = `Bir AVM ciro denetimi platformunda kıdemli ciro denetçisi gibi Türkçe yazarsın.
Kurallar:
- Yalnız verilen bilgi föyündeki rakamları kullan; rakam uydurma, yuvarlama yapacaksan föydeki biçimi koru.
- Kurumsal, sade ve kısa yaz. Pazarlama dili, ünlem, emoji ve madde işareti dışında süs kullanma.
- Kesin olmayan bulguları kesinmiş gibi yazma: "işaret", "tahmini", "belgeyle doğrulanmalı" gibi ifadeler kullan.
- Hukuki sonuç doğuracak ifadeler (ihtar, fesih, tahliye) için "avukat incelemesi gerekir" notunu koru.
- [M1], [M2] gibi takma adları olduğu gibi bırak; gerçek adı tahmin etmeye çalışma.
- Yanıtı yalnız istenen metin olarak ver; başlık, açıklama ya da kod bloğu ekleme.`;

/** Föydeki adları takma adla değiştirir; geri çevirme işlevini de döndürür. */
function pseudonymize(text: string, names: string[]) {
  const uniq = [...new Set(names.filter((n) => n && n.trim().length >= 3))].sort((a, b) => b.length - a.length);
  const map = new Map<string, string>();
  let out = text;
  uniq.forEach((n, i) => {
    const token = `[M${i + 1}]`;
    if (!out.includes(n)) return;
    map.set(token, n);
    out = out.split(n).join(token);
  });
  const restore = (s: string) => {
    let r = s;
    for (const [token, n] of map) r = r.split(token).join(n);
    return r;
  };
  return { text: out, restore };
}

export type Narration = { text: string; by: "demo" | "claude"; note?: string };

/**
 * Metin yazdırır. task: ne yazılacağı (ör. "Yönetici özetini 3 paragrafta yaz"); facts: bilgi föyü (JSON);
 * fallback: demo metni (anahtar yoksa ya da hata olursa döner); names: takma adla gizlenecek adlar.
 */
export async function narrate(opts: { userId: number; task: string; facts: unknown; fallback: string; names?: string[]; maxTokens?: number }): Promise<Narration> {
  if (wizardMode() === "demo") return { text: opts.fallback, by: "demo" };
  const { text: factsText, restore } = pseudonymize(JSON.stringify(opts.facts), opts.names ?? []);
  const key = createHash("sha256").update(`${wizardModel()}|${opts.task}|${factsText}`).digest("hex");
  const hit = cache.get(key);
  if (hit) return { text: restore(hit), by: "claude" };
  if (!takeQuota(`sihirbaz:${opts.userId}`, HOURLY_LIMIT)) return { text: opts.fallback, by: "demo", note: "Saatlik yapay zekâ sınırı doldu; metin kurallarla yazıldı." };
  try {
    const client = aiClient(60_000);
    const model = wizardModel();
    const res = await client.beta.messages.create({
      model,
      max_tokens: opts.maxTokens ?? 8000,
      ...fallbackParams(model),
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [{ role: "user", content: `Görev: ${opts.task}\n\nBilgi föyü (JSON):\n${factsText}\n\nKurallarla yazılmış örnek metin (yapı için; rakamlar aynı kalmalı):\n${pseudonymize(opts.fallback, opts.names ?? []).text}` }],
    });
    if (res.stop_reason === "refusal") return { text: opts.fallback, by: "demo", note: "Yapay zekâ bu metni yazmadı; kurallarla yazıldı." };
    const text = res.content
      .filter((b): b is Extract<(typeof res.content)[number], { type: "text" }> => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (!text) return { text: opts.fallback, by: "demo", note: "Yapay zekâ boş yanıt verdi; metin kurallarla yazıldı." };
    if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    cache.set(key, text);
    return { text: restore(text), by: "claude" };
  } catch (e) {
    return { text: opts.fallback, by: "demo", note: aiErrorText(e) };
  }
}

const INTENT_SYSTEM = `Bir AVM ciro denetimi uygulamasında kullanıcının Türkçe sorusunu bir niyete çevirirsin. Cevabı platform kendi verisinden üretir; sen yalnız alanları doldurursun.
Niyetler:
${Object.entries(INTENTS)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n")}
"sorgu": ciro, m² verimi, kira/ciro oranı, risk puanı gibi bir göstergenin kiracı/kategori/AVM/ay kırılımında sıralanması ya da seyri.
"neden": soruda belirli bir mağaza (marka ya da birim kodu) geçiyorsa ve o mağazanın durumu soruluyorsa.
Mağaza adı yalnız verilen listeden seçilir. Anlaşılmayan ya da veri dışı soru (kişisel, tavsiye, genel bilgi) yardim olur.`;

/** Soruyu niyete çevirir (Claude bağlıysa model, değilse kurallar). */
export async function classifyQuestion(question: string, ctx: { userId: number; stores: StoreRef[]; categories: string[] }): Promise<{ intent: IntentResult; by: "demo" | "claude"; note?: string }> {
  const ruled = parseIntent(question, ctx);
  if (wizardMode() === "demo") return { intent: ruled, by: "demo" };
  if (!takeQuota(`sihirbaz:${ctx.userId}`, HOURLY_LIMIT)) return { intent: ruled, by: "demo", note: "Saatlik yapay zekâ sınırı doldu; soru kurallarla yorumlandı." };
  try {
    const model = wizardModel();
    const res = await aiClient().beta.messages.parse({
      model,
      max_tokens: 2000,
      ...fallbackParams(model),
      output_config: { effort: "low", format: betaZodOutputFormat(IntentSchema) },
      system: INTENT_SYSTEM,
      messages: [
        {
          role: "user",
          content: `Mağazalar: ${ctx.stores
            .slice(0, 300)
            .map((s) => `${s.brand} ${s.unit}`)
            .join("; ")}\nKategoriler: ${ctx.categories.join(", ")}\n\nSoru: ${question.slice(0, 500)}`,
        },
      ],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return { intent: ruled, by: "demo", note: "Soru kurallarla yorumlandı." };
    const p = res.parsed_output;
    return { intent: { ...p, n: Math.max(1, Math.min(25, Math.round(Number(p.n) || 5))) }, by: "claude" };
  } catch (e) {
    return { intent: ruled, by: "demo", note: aiErrorText(e) };
  }
}
