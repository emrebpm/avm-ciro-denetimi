"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { one } from "@/server/queries/common";
import { toId } from "@/lib/utils";

const coord = (v: FormDataEntryValue | null, max: number) => {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) <= max ? n : undefined;
};

/**
 * AVM'nin koordinatı: saha kanıtında cihaz konumunun AVM'ye uzaklığı buradan hesaplanır. Denetçinin kendi
 * kanıtını doğrulayan değeri değiştirememesi için yalnız sistem yöneticisi girer; değişiklik denetim izine yazılır.
 */
export async function saveMallLocation(formData: FormData) {
  const user = await requirePermission("kullanici.yonet");
  const mallId = toId(String(formData.get("mallId") ?? ""));
  const lat = coord(formData.get("lat"), 90);
  const lon = coord(formData.get("lon"), 180);
  if (!mallId || lat === undefined || lon === undefined || (lat == null) !== (lon == null)) redirect("/saha-kanitlari?konum=hata#avm-konumlari");
  await withScope(user.scope, async (tx) => {
    const before = await one<{ lat: number | null; lon: number | null }>(tx, sql`select lat, lon from malls where id = ${mallId}`);
    if (!before) return;
    await tx.execute(sql`update malls set lat = ${lat}, lon = ${lon} where id = ${mallId}`);
    await audit(tx, user, { action: "avm.konum", entity: "malls", entityId: mallId, mallId, before, after: { lat, lon } });
  });
  revalidatePath("/saha-kanitlari");
  redirect("/saha-kanitlari?konum=kaydedildi#avm-konumlari");
}
