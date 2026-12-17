"use server";

import bcrypt from "bcryptjs";
import { and, eq, ne, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { appDb } from "@/db/client";
import { sessions, users } from "@/db/schema";
import { clientInfo, createSession, getSessionUser } from "@/lib/auth/session";
import { passwordProblem } from "@/lib/auth/password";
import { homePath, type Role } from "@/lib/auth/rbac";
import { isDemoMode, DEMO_LOCKED_MESSAGE } from "@/lib/demo";
import { channelReady, isReservedEmail, sendEmail } from "@/server/notify/channels";
import { linkBase } from "@/lib/auth/origin";
import { consumeToken, issueToken, readToken, recentResets, RESET_PER_HOUR } from "@/server/services/user-tokens";
import { resetMail } from "@/domain/notify/invite";

/** Davet, şifre belirleme ve sıfırlama formlarının durumu. */
export type LinkState = { ok?: boolean; error?: string; field?: "next" | "again" | "email"; message?: string };

function checkNew(next: string, again: string): LinkState | null {
  const problem = passwordProblem(next);
  if (problem) return { error: problem, field: "next" };
  if (next !== again) return { error: "Şifreler aynı değil", field: "again" };
  return null;
}

const logEvent = (orgId: number, userId: number, email: string, role: string, action: string, ip: string | null) =>
  appDb.execute(sql`select app.log_auth_event(${orgId}, ${userId}, ${email}, ${role}, ${action}, ${ip})`);

/** Davet ya da sıfırlama bağlantısıyla şifre belirlenir; kullanıcı aynı anda oturum açmış olur. */
export async function acceptLink(_p: LinkState, formData: FormData): Promise<LinkState> {
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const token = String(formData.get("token") ?? "");
  const next = String(formData.get("next") ?? "");
  const again = String(formData.get("again") ?? "");
  const bad = checkNew(next, again);
  if (bad) return bad;
  const t = await readToken(appDb, token);
  if (!t) return { error: "Bağlantının süresi dolmuş ya da daha önce kullanılmış. AVM yönetiminizden yeni bağlantı isteyin." };
  const hash = await bcrypt.hash(next, 10);
  const ok = await appDb.transaction((tx) => consumeToken(tx, t, hash));
  if (!ok) return { error: "Bağlantı az önce kullanıldı. Giriş ekranından yeni şifrenizle girin." };
  const { ip } = await clientInfo();
  await logEvent(t.orgId, t.userId, t.email, t.role, t.kind === "davet" ? "davet.kabul" : "sifre.sifirla", ip);
  await createSession(t.userId);
  await appDb.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, t.userId));
  redirect(homePath(t.role as Role));
}

/** Geçici şifreyle giren kullanıcı kendi şifresini belirler (mevcut şifre sorulmaz: az önce onunla girdi). */
export async function setOwnPassword(_p: LinkState, formData: FormData): Promise<LinkState> {
  const user = await getSessionUser();
  if (!user) redirect("/giris");
  if (!user.mustChangePassword) redirect(homePath(user.role));
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const next = String(formData.get("next") ?? "");
  const again = String(formData.get("again") ?? "");
  const bad = checkNew(next, again);
  if (bad) return bad;
  const [row] = await appDb.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1);
  if (row && (await bcrypt.compare(next, row.hash))) return { error: "Yönetici tarafından verilen geçici şifreden farklı bir şifre seçin", field: "next" };
  await appDb.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: await bcrypt.hash(next, 10), mustChangePassword: false }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
  });
  const { ip } = await clientInfo();
  await logEvent(user.orgId, user.id, user.email, user.role, "sifre.belirle", ip);
  redirect(homePath(user.role));
}

const emailSchema = z.string().trim().toLowerCase().email("Geçerli bir e-posta girin");

/**
 * "Şifremi unuttum": kayıtlı ve etkin hesaba 2 saatlik sıfırlama bağlantısı e-postayla gider. Yanıt her durumda aynıdır
 * (hangi adresin kayıtlı olduğu anlaşılmasın). Demoda ve e-posta servisi tanımlı değilken bağlantı üretilmez.
 */
export async function requestReset(_p: LinkState, formData: FormData): Promise<LinkState> {
  const parsed = emailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, field: "email" };
  const email = parsed.data;
  const generic: LinkState = { ok: true, message: "Bu adres kayıtlıysa birkaç dakika içinde şifre sıfırlama bağlantısı gelecek. Bağlantı 2 saat geçerli. Gelmezse istenmeyen e-posta klasörüne bakın ya da AVM yönetiminize yazın." };
  if (isDemoMode() || !channelReady.eposta() || isReservedEmail(email)) return generic;
  const [u] = await appDb.select({ id: users.id, orgId: users.orgId, name: users.name, role: users.role, active: users.isActive }).from(users).where(eq(users.email, email)).limit(1);
  if (!u || !u.active) return generic;
  if ((await recentResets(appDb, u.id)) >= RESET_PER_HOUR) return generic;
  const { token } = await issueToken(appDb, { orgId: u.orgId, userId: u.id, kind: "sifirlama", createdBy: null });
  const mail = resetMail({ name: u.name, link: `${await linkBase()}/davet/${token}` });
  await sendEmail({ to: email, ...mail });
  const { ip } = await clientInfo();
  await logEvent(u.orgId, u.id, email, u.role, "sifre.sifirlama_istegi", ip);
  return generic;
}

/** Şifre e-postayla sıfırlanabiliyor mu (demo değil ve e-posta servisi tanımlı). Giriş kartı ve sıfırlama ekranı kullanır. */
export async function selfResetAvailable(): Promise<boolean> {
  return !isDemoMode() && channelReady.eposta();
}
