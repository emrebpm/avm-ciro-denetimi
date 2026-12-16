import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { inArray } from "drizzle-orm";
import { malls } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";

export type MallRef = { id: number; code: string; name: string; city: string; region: string; glaM2: number };

/** Kullanıcının yetkili olduğu AVM'ler. */
export const getUserMalls = cache(async (user: AuthUser): Promise<MallRef[]> => {
  return withScope(user.scope, (tx) =>
    tx
      .select({ id: malls.id, code: malls.code, name: malls.name, city: malls.city, region: malls.region, glaM2: malls.glaM2 })
      .from(malls)
      .where(inArray(malls.id, user.mallIds))
      .orderBy(malls.id),
  );
});

/** Üst çubuktaki AVM seçimine göre filtrelenecek AVM kimlikleri. */
export const getSelectedMallIds = cache(async (user: AuthUser): Promise<{ ids: number[]; value: string }> => {
  const v = (await cookies()).get("avm_secim")?.value ?? "tum";
  const id = Number(v);
  if (v !== "tum" && user.mallIds.includes(id)) return { ids: [id], value: v };
  return { ids: user.mallIds, value: "tum" };
});
