import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/*
 * Yapay zekâ çağrılarının ortak parçaları (Soru sor, Z raporu okuma).
 * ANTHROPIC_API_KEY yoksa özellikler demo moduyla çalışır.
 */

export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

/** Sunucu tarafı yedek model (ret durumunda) yalnız bu modellerde var. */
const FALLBACK_MODELS = /^claude-(opus-5|opus-5-5|sonnet-5-5|fable-5)/;
export const fallbackParams = (model: string) => (FALLBACK_MODELS.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {});

export const aiClient = (timeout = 30_000) => new Anthropic({ timeout, maxRetries: 1 });

/** Kullanıcı başına saatlik sınır. true: izin var (ve sayıldı). */
const usage = new Map<string, number[]>();
export function takeQuota(key: string, perHour: number): boolean {
  const now = Date.now();
  const recent = (usage.get(key) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= perHour) return false;
  usage.set(key, [...recent, now]);
  return true;
}

/** Anthropic hatasını kullanıcıya gösterilecek Türkçe metne çevirir; tanınmayan hata yeniden atılır. */
export function aiErrorText(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "Yapay zekâ hizmetine bağlanılamadı (anahtar geçersiz). Sistem yöneticisi BPM ile iletişime geçmeli.";
  if (e instanceof Anthropic.RateLimitError) return "Yapay zekâ servisi şu an yoğun. Bir dakika sonra yeniden deneyin.";
  if (e instanceof Anthropic.APIError) return `Yapay zekâ servisine ulaşılamadı (${e.status ?? "bağlantı"}). Biraz sonra yeniden deneyin.`;
  // Yanıt şemaya uymadı (ör. uzunluk sınırında kesildi).
  if (e instanceof Anthropic.AnthropicError) return "Yapay zekâ yanıtı okunamadı. Yeniden deneyin.";
  throw e;
}
