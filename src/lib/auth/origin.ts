import "server-only";
import { headers } from "next/headers";
import { appBaseUrl } from "@/server/notify/jobs";

/**
 * Davet ve sıfırlama bağlantılarının kök adresi. APP_URL tanımlıysa o; değilse isteğin geldiği alan adı (Railway alan
 * adına göre yönlendirdiği için Host başlığı uygulamanın kendi alan adlarından biridir). x-forwarded-host okunmaz:
 * sıfırlama e-postasına başka adres yazdırılamasın.
 */
export async function linkBase(): Promise<string> {
  if (process.env.APP_URL?.trim()) return appBaseUrl();
  const host = (await headers()).get("host")?.trim() ?? "";
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return appBaseUrl();
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  return `${local ? "http" : "https"}://${host}`;
}
