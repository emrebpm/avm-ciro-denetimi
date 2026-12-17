import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { userTokens, users } from "@/db/schema";
import type { Tx } from "@/db/scoped";

/**
 * Davet ve şifre sıfırlama bağlantıları. Bağlantıdaki belirteç yalnız bir kez gösterilir; veritabanında SHA-256 özeti
 * durur. Yeni bağlantı aynı türdeki kullanılmamış eskileri geçersiz kılar. Kullanılınca (şifre belirlenince) aynı
 * kullanıcının açık tüm bağlantıları kapanır.
 */
export type TokenKind = "davet" | "sifirlama";

export const TOKEN_TTL_HOURS: Record<TokenKind, number> = { davet: 14 * 24, sifirlama: 2 };
/** Aynı kullanıcıya bir saatte en çok bu kadar sıfırlama bağlantısı (e-posta bombardımanı ve tahmin denemesine karşı). */
export const RESET_PER_HOUR = 3;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

type Db = Database | Tx;

export async function issueToken(db: Db, p: { orgId: number; userId: number; kind: TokenKind; createdBy: number | null; now?: Date }) {
  const now = p.now ?? new Date();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_HOURS[p.kind] * 3600_000);
  await db
    .update(userTokens)
    .set({ revokedAt: now })
    .where(and(eq(userTokens.userId, p.userId), eq(userTokens.kind, p.kind), isNull(userTokens.usedAt), isNull(userTokens.revokedAt)));
  await db.insert(userTokens).values({ orgId: p.orgId, userId: p.userId, kind: p.kind, tokenHash: hash(token), createdBy: p.createdBy, expiresAt, createdAt: now });
  return { token, expiresAt };
}

/** Son bir saatte bu kullanıcıya açılan sıfırlama bağlantısı sayısı. */
export async function recentResets(db: Db, userId: number, now = new Date()) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(userTokens)
    .where(and(eq(userTokens.userId, userId), eq(userTokens.kind, "sifirlama"), gt(userTokens.createdAt, new Date(now.getTime() - 3600_000))));
  return r?.n ?? 0;
}

export type TokenUser = { tokenId: number; kind: TokenKind; expiresAt: Date; userId: number; orgId: number; email: string; name: string; role: string; tenantId: number | null };

/** Geçerli (süresi dolmamış, kullanılmamış, iptal edilmemiş) bağlantının kullanıcısı; değilse null. Pasif hesap da null. */
export async function readToken(db: Db, token: string, now = new Date()): Promise<TokenUser | null> {
  if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) return null;
  const [r] = await db
    .select({ tokenId: userTokens.id, kind: userTokens.kind, expiresAt: userTokens.expiresAt, usedAt: userTokens.usedAt, revokedAt: userTokens.revokedAt, userId: users.id, orgId: users.orgId, email: users.email, name: users.name, role: users.role, tenantId: users.tenantId, active: users.isActive })
    .from(userTokens)
    .innerJoin(users, eq(users.id, userTokens.userId))
    .where(eq(userTokens.tokenHash, hash(token)))
    .limit(1);
  if (!r || r.usedAt || r.revokedAt || !r.active || r.expiresAt.getTime() <= now.getTime()) return null;
  return { tokenId: r.tokenId, kind: r.kind as TokenKind, expiresAt: r.expiresAt, userId: r.userId, orgId: r.orgId, email: r.email, name: r.name, role: r.role, tenantId: r.tenantId };
}

/**
 * Bağlantıyı kullanır: şifre yazılır, "ilk girişte şifre değiştir" kalkar, kullanıcının açık bağlantıları ve eski
 * oturumları kapanır. Bağlantı aynı anda iki kez kullanılamasın diye güncelleme koşulludur; kullanılmışsa false.
 */
export async function consumeToken(db: Db, t: TokenUser, passwordHash: string, now = new Date()): Promise<boolean> {
  const used = await db
    .update(userTokens)
    .set({ usedAt: now })
    .where(and(eq(userTokens.id, t.tokenId), isNull(userTokens.usedAt), isNull(userTokens.revokedAt), gt(userTokens.expiresAt, now)))
    .returning({ id: userTokens.id });
  if (!used.length) return false;
  await db.update(users).set({ passwordHash, mustChangePassword: false }).where(eq(users.id, t.userId));
  await db
    .update(userTokens)
    .set({ revokedAt: now })
    .where(and(eq(userTokens.userId, t.userId), isNull(userTokens.usedAt), isNull(userTokens.revokedAt)));
  await db.execute(sql`delete from sessions where user_id = ${t.userId}`);
  return true;
}
