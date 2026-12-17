"use server";

import { createHash, randomBytes } from "node:crypto";
import { toId } from "@/lib/utils";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { apiKeys } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { isDemoMode } from "@/lib/demo";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { audit } from "@/server/audit";

export type KeyState = { ok?: boolean; error?: string; message?: string; key?: string };

const SCOPES = ["okc:z_raporu", "pos:gun_sonu", "beyan:donem"] as const;
const schema = z.object({
  name: z.string().trim().min(3, "Anahtara bir ad verin").max(80),
  mallId: z.coerce.number().int().positive(),
  tenantId: z.coerce.number().int().positive().optional(),
  scopes: z.array(z.enum(SCOPES)).min(1, "En az bir yetki seçin"),
});

/** Yeni API anahtarı: düz metin yalnız bir kez gösterilir, veritabanında SHA-256 özeti tutulur. */
export async function createApiKey(_p: KeyState, formData: FormData): Promise<KeyState> {
  const user = await getCurrentUser();
  if (!user || !(can(user.role, "api_anahtari.yonet") || can(user.role, "entegrasyon.yonet"))) return { error: "Yetkiniz yok" };
  const parsed = schema.safeParse({ ...Object.fromEntries(formData), scopes: formData.getAll("scopes") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { name, mallId, scopes } = parsed.data;
  const tenantId = can(user.role, "entegrasyon.yonet") ? parsed.data.tenantId : user.tenantId;
  if (!tenantId) return { error: "Kiracı seçin" };
  if (!user.mallIds.includes(mallId)) return { error: "Bu AVM için yetkiniz yok" };
  const key = `avm_${randomBytes(24).toString("base64url")}`;
  await withScope(user.scope, async (tx) => {
    const [k] = await tx
      .insert(apiKeys)
      .values({ orgId: user.orgId, mallId, tenantId, name, keyPrefix: key.slice(0, 12), keyHash: createHash("sha256").update(key).digest("hex"), scopes: [...scopes], createdBy: user.id })
      .returning({ id: apiKeys.id });
    await audit(tx, user, { action: "api_anahtari.olustur", entity: "api_keys", entityId: k.id, mallId, after: { name, scopes, tenantId } });
  });
  revalidatePath("/portal/entegrasyon");
  revalidatePath("/entegrasyonlar");
  return { ok: true, key, message: "Anahtar oluşturuldu. Bu değeri şimdi kopyalayın; tekrar gösterilmez." };
}

export async function revokeApiKey(formData: FormData) {
  const user = await getCurrentUser();
  if (!user || !(can(user.role, "api_anahtari.yonet") || can(user.role, "entegrasyon.yonet"))) throw new Error("Yetkiniz yok");
  // Demodaki örnek ERP anahtarı bütün ziyaretçilerde ortak: iptal edilirse API örneği herkes için durur.
  if (isDemoMode()) return;
  const id = toId(formData.get("id")) ?? 0;
  await withScope(user.scope, async (tx) => {
    const cond = can(user.role, "entegrasyon.yonet") ? and(eq(apiKeys.id, id), eq(apiKeys.orgId, user.orgId)) : and(eq(apiKeys.id, id), eq(apiKeys.tenantId, user.tenantId ?? -1));
    const [k] = await tx.update(apiKeys).set({ revokedAt: new Date() }).where(and(cond, isNull(apiKeys.revokedAt))).returning({ id: apiKeys.id, mallId: apiKeys.mallId });
    if (k) await audit(tx, user, { action: "api_anahtari.iptal", entity: "api_keys", entityId: k.id, mallId: k.mallId });
  });
  revalidatePath("/portal/entegrasyon");
  revalidatePath("/entegrasyonlar");
}
