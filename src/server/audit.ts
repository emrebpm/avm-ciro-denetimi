import "server-only";
import { auditLog } from "@/db/schema";
import type { Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { clientInfo } from "@/lib/auth/session";

/** Denetim izine kayıt ekler (yalnız ekleme; hash zinciri veritabanı tetikleyicisinde kurulur). */
export async function audit(
  tx: Tx,
  user: Pick<AuthUser, "id" | "email" | "role" | "orgId"> | null,
  entry: { action: string; entity: string; entityId?: string | number | null; mallId?: number | null; before?: unknown; after?: unknown; reason?: string | null; orgId?: number },
) {
  const { ip } = await clientInfo().catch(() => ({ ip: null }));
  await tx.insert(auditLog).values({
    orgId: user?.orgId ?? entry.orgId ?? null,
    userId: user?.id ?? null,
    userEmail: user?.email ?? null,
    role: user?.role ?? null,
    mallId: entry.mallId ?? null,
    ip,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId == null ? null : String(entry.entityId),
    before: entry.before ?? null,
    after: entry.after ?? null,
    reason: entry.reason ?? null,
  });
}
