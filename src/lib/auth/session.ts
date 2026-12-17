import "server-only";
import { forwardedIp } from "./client-ip";
import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { appDb } from "@/db/client";
import { sessions, users } from "@/db/schema";
import type { DataScope } from "@/db/scoped";
import { can, isTenantRole, PRIVILEGED_ROLES, type Permission, type Role } from "./rbac";

export const SESSION_COOKIE = "avm_oturum";
const ABSOLUTE_HOURS = 12;

export type AuthUser = {
  id: number;
  orgId: number;
  email: string;
  name: string;
  title: string | null;
  role: Role;
  tenantId: number | null;
  sessionId: string;
  scope: DataScope;
  /** Kullanıcının görebildiği AVM'ler (sıralı). */
  mallIds: number[];
  /** Geçici şifreyle girdi: kendi şifresini belirleyene kadar uygulama ekranları açılmaz (/sifre-belirle). */
  mustChangePassword?: boolean;
};

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Hareketsizlikte oturumun kapanacağı süre (dk). Demoda ayrıcalıklı roller için de 120 dk: demo hesabının şifresi
 * herkese açık, kısa süre yalnız ekranı okuyan ziyaretçiyi açılış sayfasına atardı.
 */
export function idleMinutes(role: Role) {
  return PRIVILEGED_ROLES.includes(role)
    ? Number(process.env.PRIVILEGED_IDLE_MINUTES ?? (process.env.DEMO_MODE === "true" ? 120 : 15))
    : Number(process.env.TENANT_IDLE_MINUTES ?? 120);
}

export async function clientInfo() {
  const h = await headers();
  return {
    ip: h.get("x-real-ip")?.trim().slice(0, 64) || forwardedIp(h.get("x-forwarded-for")),
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
  };
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const { ip, userAgent } = await clientInfo();
  const expiresAt = new Date(Date.now() + ABSOLUTE_HOURS * 3600_000);
  await appDb.insert(sessions).values({ id: hashToken(token), userId, expiresAt, ip, userAgent });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "true",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await appDb.delete(sessions).where(eq(sessions.id, hashToken(token)));
  jar.delete(SESSION_COOKIE);
}

async function resolveScope(u: { id: number; orgId: number; role: Role; tenantId: number | null; unitIds: number[] | null; mallIds: number[] | null }) {
  if (isTenantRole(u.role)) {
    const res = await appDb.execute<{ ids: number[] }>(sql`select app.tenant_mall_ids(${u.orgId}, ${u.tenantId ?? 0}) as ids`);
    const tenantMalls = res[0]?.ids ?? [];
    const mallIds = u.mallIds?.length ? tenantMalls.filter((m) => u.mallIds!.includes(m)) : tenantMalls;
    const scope: DataScope = {
      orgId: u.orgId,
      userId: u.id,
      mallIds,
      tenantIds: u.tenantId ? [u.tenantId] : [],
      // Mağaza kullanıcısı yalnız atanmış mağazalarını görür; ataması boş hesap hiçbir mağazayı görmez (kiracının tümünü değil).
      unitIds: u.role === "kiraci_magaza" ? (u.unitIds ?? []) : "*",
    };
    return { scope, mallIds };
  }
  const res = await appDb.execute<{ ids: number[] }>(sql`select app.org_mall_ids(${u.orgId}) as ids`);
  const orgMalls = res[0]?.ids ?? [];
  const mallIds = u.mallIds?.length ? orgMalls.filter((m) => u.mallIds!.includes(m)) : orgMalls;
  return { scope: { orgId: u.orgId, userId: u.id, mallIds, tenantIds: "*" as const, unitIds: "*" as const }, mallIds };
}

/** İstek başına bir kez çalışır (React cache). Oturum geçersizse null döner. */
/**
 * Oturumun kullanıcısı, geçici şifreyle girmiş olsa bile. Yalnız şifre belirleme akışı ve giriş yönlendirmeleri kullanır;
 * uygulama ekranları ve API'ler getCurrentUser/requireUser ile çalışır.
 */
export const getSessionUser = cache(async (): Promise<AuthUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const id = hashToken(token);
  const rows = await appDb
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), eq(users.isActive, true)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const now = Date.now();
  const role = row.user.role as Role;
  if (row.session.expiresAt.getTime() < now || row.session.lastSeenAt.getTime() + idleMinutes(role) * 60_000 < now) {
    await appDb.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  if (now - row.session.lastSeenAt.getTime() > 60_000) {
    await appDb.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, id));
  }
  const { scope, mallIds } = await resolveScope({ ...row.user, role });
  if (!mallIds.length) return null;
  return {
    id: row.user.id,
    orgId: row.user.orgId,
    email: row.user.email,
    name: row.user.name,
    title: row.user.title,
    role,
    tenantId: row.user.tenantId,
    sessionId: id,
    scope,
    mallIds,
    mustChangePassword: row.user.mustChangePassword,
  };
});

/**
 * Uygulamayı kullanabilen oturum kullanıcısı. Geçici şifreyle giren (kendi şifresini henüz belirlememiş) kullanıcı için
 * null: API'ler ve ekranlar o kullanıcıya veri vermez; requireUser onu /sifre-belirle ekranına gönderir.
 */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const user = await getSessionUser();
  return user && !user.mustChangePassword ? user : null;
});

/**
 * Zamanlanmış işler (haftalık özet) için: oturum olmadan kullanıcıyı ve veri kapsamını yükler.
 * Pasif kullanıcı ya da AVM'si olmayan kullanıcı için null.
 */
export async function userForJob(userId: number): Promise<AuthUser | null> {
  const [u] = await appDb.select().from(users).where(and(eq(users.id, userId), eq(users.isActive, true))).limit(1);
  if (!u) return null;
  const role = u.role as Role;
  const { scope, mallIds } = await resolveScope({ ...u, role });
  if (!mallIds.length) return null;
  return { id: u.id, orgId: u.orgId, email: u.email, name: u.name, title: u.title, role, tenantId: u.tenantId, sessionId: "", scope, mallIds };
}

/** Oturum zorunlu sayfalar için: oturum yoksa giriş ekranına yönlendirir. */
export async function requireUser(): Promise<AuthUser> {
  const user = await getSessionUser();
  if (!user) redirect("/giris");
  // Geçici şifreyle giren kullanıcı önce kendi şifresini belirler (yönetici şifreyi bilmeye devam etmesin).
  if (user.mustChangePassword) redirect("/sifre-belirle");
  return user;
}

/** Yetki zorunlu sayfa/aksiyonlar için. */
export async function requirePermission(perm: Permission): Promise<AuthUser> {
  const user = await requireUser();
  if (!can(user.role, perm)) redirect("/yetkisiz");
  return user;
}

export class AuthorizationError extends Error {
  constructor(message = "Bu işlem için yetkiniz yok") {
    super(message);
  }
}

/** Server Action'lar için: yönlendirme yerine hata fırlatır. */
export async function assertPermission(perm: Permission): Promise<AuthUser> {
  const user = await getSessionUser();
  if (!user) throw new AuthorizationError("Oturumunuz sona erdi, lütfen yeniden giriş yapın");
  if (user.mustChangePassword) throw new AuthorizationError("Önce kendi şifrenizi belirleyin");
  if (!can(user.role, perm)) throw new AuthorizationError();
  return user;
}
