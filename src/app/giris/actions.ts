"use server";

import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { appDb } from "@/db/client";
import { users } from "@/db/schema";
import { clientInfo, createSession, destroySession, getCurrentUser } from "@/lib/auth/session";
import { homePath, type Role } from "@/lib/auth/rbac";

/** field: hatanın bağlı olduğu alan (ekran okuyucu ve kırmızı çerçeve için). */
export type LoginState = { error?: string; email?: string; field?: "email" | "password" | "both" };

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta girin"),
  password: z.string().min(1, "Şifre gerekli"),
  donus: z.string().optional(),
});

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message, email: String(formData.get("email") ?? ""), field: issue?.path[0] === "password" ? "password" : "email" };
  }
  const { email, password, donus } = parsed.data;
  const { ip } = await clientInfo();

  // Ardışık başarısız denemelerde hesap geçici olarak kilitlenir.
  const [{ failed }] = await appDb.execute<{ failed: number }>(sql`select app.failed_login_count(${email}, ${LOCK_MINUTES}) as failed`);
  if (failed >= MAX_FAILED) {
    return { error: `Çok sayıda başarısız deneme. ${LOCK_MINUTES} dakika sonra yeniden deneyin.`, email };
  }

  const [user] = await appDb.select().from(users).where(eq(users.email, email)).limit(1);
  const ok = user && user.isActive && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) {
    await logAuthEvent(user?.orgId ?? null, user?.id ?? null, email, null, "oturum.basarisiz", ip);
    return { error: "E-posta veya şifre hatalı.", email, field: "both" };
  }

  await createSession(user.id);
  await appDb.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await logAuthEvent(user.orgId, user.id, user.email, user.role, "oturum.ac", ip);
  const target = donus && donus.startsWith("/") && !donus.startsWith("//") ? donus : homePath(user.role as Role);
  redirect(target);
}

export async function logout() {
  const user = await getCurrentUser();
  if (user) {
    const { ip } = await clientInfo();
    await logAuthEvent(user.orgId, user.id, user.email, user.role, "oturum.kapat", ip);
  }
  await destroySession();
  redirect("/giris");
}

function logAuthEvent(orgId: number | null, userId: number | null, email: string, role: string | null, action: string, ip: string | null) {
  return appDb.execute(sql`select app.log_auth_event(${orgId}, ${userId}, ${email}, ${role}, ${action}, ${ip})`);
}
