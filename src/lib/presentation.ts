import "server-only";
import { cookies } from "next/headers";

/**
 * Sunum modu: müşteri toplantısında demo ipuçlarını gizler. Giriş ekranında demo hesap listesi ve şifre
 * görünmez, uygulamadaki demo şeridi yalnız "Demo · kurgusal veri" ibaresine iner.
 * Açmak için tarayıcıda /sunum adresi bir kez açılır (çerez 90 gün kalır), kapatmak için /sunum?kapat.
 * SUNUM_MODU=true ortam değişkeni bütün ziyaretçiler için açar.
 */
export const PRESENTATION_COOKIE = "avm_sunum";

export async function isPresentationMode(): Promise<boolean> {
  if (process.env.SUNUM_MODU === "true") return true;
  return (await cookies()).get(PRESENTATION_COOKIE)?.value === "1";
}
