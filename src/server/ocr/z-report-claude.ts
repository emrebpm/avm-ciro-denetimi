import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { ZReadSchema, type ZRead } from "@/domain/ocr/z-report";
import { aiClient, aiErrorText, fallbackParams, takeQuota } from "@/server/ai/common";

/*
 * Z raporu fotoğrafını Claude ile okur. Modele yalnız fotoğraf ve kiracının kayıtlı yazarkasa
 * seri numaraları gider; fotoğraf saklanmaz (kullanıcı kaydederse dosya bizim veritabanımıza yazılır).
 * Model: OCR_MODEL, yoksa ASISTAN_MODEL (varsayılan claude-opus-5-5). Daha ucuz seçenek: claude-haiku-5-5.
 */

export const ocrModel = () => process.env.OCR_MODEL?.trim() || process.env.ASISTAN_MODEL?.trim() || "claude-opus-5-5";
const HOURLY_LIMIT = 60;

const SYSTEM = `Türkiye'de kullanılan yeni nesil ÖKC (yazarkasa) Z raporlarının fotoğraflarını okursun.
Z raporu gün sonu mali raporudur; üst kısımda işyeri, tarih, saat, Z NO, alt kısımda mali sicil (seri) no ve EKÜ bilgisi bulunur.
Kurallar:
- Yalnız fotoğrafta gördüğün değerleri yaz. Okuyamadığın ya da raporda olmayan alanı null bırak; tahmin etme.
- Tutarlar Türkçe yazılır (1.234,56): ondalık sayıya çevir (1234.56). TL işaretlerini ve yıldızları (*) at.
- kdv_haric_toplam: KDV hariç satış (KDV oranlarına göre matrahların toplamı). kdv_toplam: TOPKDV / toplam KDV. toplam_kdv_dahil: TOPLAM satır(lar)ı.
- kumulatif_toplam: "KÜMÜLATİF TOPLAM" ya da "GENEL TOPLAM" satırı (günlük toplam değil).
- nakit, kart (kredi/banka kartı), diger (yemek kartı, hediye çeki, havale vb.) ödeme türü toplamlarıdır.
- fis_adedi: mali fiş sayısı ("FİŞ SAYISI", "MALİ FİŞ"). iptal_adedi: iptal edilen fiş sayısı.
- tarih YYYY-AA-GG olsun (rapordaki GG/AA/YYYY'yi çevir).
- Fotoğraf Z raporu değilse (X raporu, satış fişi, başka belge) z_raporu_mu false olsun.
- Silik, kesik ya da şüpheli bir şey varsa not alanına kısa Türkçe yaz.`;

export async function readZWithClaude(
  image: { base64: string; mediaType: "image/jpeg" | "image/png" | "image/webp" },
  ctx: { userId: number; serials: string[]; today: string },
): Promise<{ read?: ZRead; error?: string }> {
  if (!takeQuota(`ocr:${ctx.userId}`, HOURLY_LIMIT)) return { error: "Bir saatte en çok 60 fotoğraf okunabilir. Değerleri elle girebilirsiniz." };
  const model = ocrModel();
  try {
    const res = await aiClient(45_000).beta.messages.parse({
      model,
      max_tokens: 6000,
      ...fallbackParams(model),
      output_config: { effort: "medium", format: betaZodOutputFormat(ZReadSchema) },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } },
            {
              type: "text",
              text: `Bugün: ${ctx.today}\nKiracının kayıtlı yazarkasa seri numaraları: ${ctx.serials.slice(0, 50).join(", ") || "(yok)"}\n\nFotoğraftaki Z raporunu oku.`,
            },
          ],
        },
      ],
    });
    if (res.stop_reason === "refusal") return { error: "Fotoğraf okunamadı. Değerleri elle girin." };
    if (!res.parsed_output) return { error: "Fotoğraf okunamadı. Daha net bir fotoğraf deneyin ya da değerleri elle girin." };
    return { read: res.parsed_output };
  } catch (e) {
    return { error: aiErrorText(e) };
  }
}
