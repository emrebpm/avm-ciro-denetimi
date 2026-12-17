"use server";

import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { appDb } from "@/db/client";
import { users } from "@/db/schema";
import { clientInfo, createSession, destroySession, getSessionUser } from "@/lib/auth/session";
import { homePath, type Role } from "@/lib/auth/rbac";
import { safeReturnPath } from "@/lib/auth/return-path";
import { cleanSource, countDemoLogin } from "@/server/demo-sales";

/** field: hatanın bağlı olduğu alan (ekran okuyucu ve kırmızı çerçeve için). */
export type LoginState = { error?: string; email?: string; field?: "email" | "password" | "both" };

const schema = z.object({
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta girin"),
  password: z.string().min(1, "Şifre gerekli"),
  donus: z.string().optional(),
});

const LOCK_MINUTES = 15;
/** Aynı e-posta ve aynı IP'den ardışık hatalı deneme sınırı. */
const MAX_FAILED_PAIR = 5;
/** Aynı IP'den (hesaplardan bağımsız) hatalı deneme sınırı: tek kaynaktan hesap taramasını keser. */
const MAX_FAILED_IP = 60;
/** Aynı hesaba farklı IP'lerden toplam hatalı deneme sınırı (dağıtık deneme); tek IP'nin hesabı kilitlemesine yetmez. */
const MAX_FAILED_EMAIL = 50;
/** Bilinmeyen e-postada da bcrypt çalışsın: yanıt süresinden kayıtlı e-posta çıkarılamasın. */
const DUMMY_HASH = "$2b$10$.xDP8OWfxKFsaeRRH/6lgOsQ/nj5QyULQDZDoK0jS6/ktqk5UD2WW";

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message, email: String(formData.get("email") ?? ""), field: issue?.path[0] === "password" ? "password" : "email" };
  }
  const { email, password, donus } = parsed.data;
  const { ip } = await clientInfo();

  // Ardışık başarısız denemelerde giriş geçici olarak durur: e-posta + IP, IP ve (yüksek eşikle) e-posta bazında.
  const [f] = await appDb.execute<{ by_pair: number; by_ip: number; by_email: number }>(
    sql`select * from app.failed_login_stats(${email}, ${ip}, ${LOCK_MINUTES})`,
  );
  if (f && (f.by_pair >= MAX_FAILED_PAIR || f.by_ip >= MAX_FAILED_IP || f.by_email >= MAX_FAILED_EMAIL)) {
    return { error: `Çok sayıda başarısız deneme. ${LOCK_MINUTES} dakika sonra yeniden deneyin.`, email };
  }

  const [user] = await appDb.select().from(users).where(eq(users.email, email)).limit(1);
  const match = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  const ok = user && user.isActive && match;
  if (!ok) {
    await logAuthEvent(user?.orgId ?? null, user?.id ?? null, email, null, "oturum.basarisiz", ip);
    return { error: "E-posta veya şifre hatalı.", email, field: "both" };
  }

  await createSession(user.id);
  await appDb.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await logAuthEvent(user.orgId, user.id, user.email, user.role, "oturum.ac", ip);
  // Demoda günlük giriş sayısı (rol ve e-postadaki bağlantının kaynak kodu); demo dışında bir şey yazmaz.
  await countDemoLogin(user.role, cleanSource(formData.get("kaynak")));
  // Geçici şifreyle giren önce kendi şifresini belirler.
  const target = user.mustChangePassword ? "/sifre-belirle" : (safeReturnPath(donus) ?? homePath(user.role as Role));
  redirect(target);
}

export async function logout() {
  const user = await getSessionUser();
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
