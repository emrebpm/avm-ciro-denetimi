import "server-only";
import { createHash } from "node:crypto";
import { eq, isNull, and } from "drizzle-orm";
import { appDb } from "@/db/client";
import { apiKeys } from "@/db/schema";
import { withScope, type Tx } from "@/db/scoped";
import type { ZodType } from "zod";

export type ApiClient = { keyId: number; orgId: number; mallId: number; tenantId: number; scopes: string[]; name: string };

export function apiError(status: number, message: string, details?: unknown) {
  return Response.json({ hata: message, ...(details ? { ayrinti: details } : {}) }, { status, headers: { "Cache-Control": "no-store" } });
}

/** "Authorization: Bearer <anahtar>" doğrulaması. Anahtar yalnız SHA-256 özetiyle saklanır. */
export async function authenticate(req: Request, scope: string): Promise<ApiClient | Response> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  if (!m) return apiError(401, "Authorization: Bearer <API anahtarı> başlığı gerekli");
  const hash = createHash("sha256").update(m[1]).digest("hex");
  const [k] = await appDb.select().from(apiKeys).where(and(eq(apiKeys.keyHash, hash), isNull(apiKeys.revokedAt))).limit(1);
  if (!k) return apiError(401, "Geçersiz veya iptal edilmiş API anahtarı");
  if (!k.scopes.includes(scope)) return apiError(403, `Bu anahtarın '${scope}' yetkisi yok`);
  await appDb.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, k.id));
  return { keyId: k.id, orgId: k.orgId, mallId: k.mallId, tenantId: k.tenantId, scopes: k.scopes, name: k.name };
}

/** API istemcisinin veri kapsamı: yalnız kendi kiracısı ve AVM'si (RLS ile de zorlanır). */
export function clientScope(c: ApiClient) {
  return { orgId: c.orgId, userId: null, mallIds: [c.mallId], tenantIds: [c.tenantId], unitIds: "*" as const };
}

/** Tek bir günlük kayıt birkaç yüz bayttır; daha büyük gövdeler reddedilir. */
const MAX_BODY_BYTES = 64 * 1024;

export async function readJson<T>(req: Request, schema: ZodType<T>): Promise<{ data: T } | { error: Response }> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return { error: apiError(413, `Gövde en fazla ${MAX_BODY_BYTES / 1024} KB olabilir`) };
  let body: unknown;
  try {
    const text = await req.text();
    if (Buffer.byteLength(text) > MAX_BODY_BYTES) return { error: apiError(413, `Gövde en fazla ${MAX_BODY_BYTES / 1024} KB olabilir`) };
    body = JSON.parse(text);
  } catch {
    return { error: apiError(400, "Gövde geçerli JSON olmalı") };
  }
  const p = schema.safeParse(body);
  if (!p.success) return { error: apiError(422, "Doğrulama hatası", p.error.issues.map((i) => ({ alan: i.path.join("."), mesaj: i.message }))) };
  return { data: p.data };
}

export function runAsClient<T>(c: ApiClient, fn: (tx: Tx) => Promise<T>) {
  return withScope(clientScope(c), fn);
}
