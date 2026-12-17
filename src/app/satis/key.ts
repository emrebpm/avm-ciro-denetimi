import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * /satis ekranı (demo görüşme talepleri ve günlük demo girişleri) yalnız SATIS_ANAHTARI ortam değişkeniyle açılır.
 * Anahtar en az 16 karakter olmalı; yoksa ekran hiç yoktur (404). Çerezde anahtarın kendisi değil özeti durur.
 */
export const SALES_COOKIE = "avm_satis";

const key = () => {
  const k = process.env.SATIS_ANAHTARI ?? "";
  return k.length >= 16 ? k : null;
};
const digest = (s: string) => createHash("sha256").update(`avm-satis-ekrani:${s}`).digest();

export const salesEnabled = () => key() != null;
export const salesToken = () => {
  const k = key();
  return k ? digest(k).toString("hex") : null;
};
export function salesKeyOk(given: string): boolean {
  const k = key();
  return !!k && timingSafeEqual(digest(given), digest(k));
}
export function salesCookieOk(value: string | undefined): boolean {
  const t = salesToken();
  if (!t || !value || value.length !== t.length) return false;
  return timingSafeEqual(Buffer.from(value), Buffer.from(t));
}
