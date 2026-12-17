import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { appDb } from "@/db/client";
import { isDemoMode } from "@/lib/demo";

/**
 * Demo satış izleri (göç 0023, "satis" şeması): günlük demo girişi sayısı ve demo içindeki görüşme talepleri.
 * Demo sıfırlamasından etkilenmez; /satis ekranında SATIS_ANAHTARI ile okunur. Kişisel veri olarak yalnız ziyaretçinin
 * kendi yazdığı iletişim bilgisi tutulur; IP adresi tutulmaz, yalnız günlük sınır için tuzlu özeti.
 */

/** E-postadaki bağlantının kaynak kodu (?k=akis-2026): küçük harf, rakam ve tire, en çok 32 karakter; değilse boş. */
export function cleanSource(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase();
  return /^[a-z0-9-]{1,32}$/.test(s) ? s : "";
}

/** IP'nin geri döndürülemez kısa özeti (yalnız aynı kaynaktan tekrar eden talepleri sınırlamak için). */
export function ipDigest(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return createHash("sha256").update(`avm-satis:${ip}`).digest("hex").slice(0, 16);
}

/** Demo girişini gün, rol ve kaynak bazında sayar. Sayım hatası girişi asla durdurmaz. */
export async function countDemoLogin(role: string, source: string) {
  if (!isDemoMode()) return;
  try {
    await appDb.execute(sql`
      insert into satis.demo_girisleri (gun, rol, kaynak, sayi)
      values ((now() at time zone 'Europe/Istanbul')::date, ${role}, ${source}, 1)
      on conflict (gun, rol, kaynak) do update set sayi = satis.demo_girisleri.sayi + 1`);
  } catch (e) {
    console.error("demo girişi sayılamadı", e instanceof Error ? e.message : e);
  }
}
