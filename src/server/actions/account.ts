"use server";

import bcrypt from "bcryptjs";
import { and, eq, ne } from "drizzle-orm";
import { sessions, users } from "@/db/schema";
import { appDb } from "@/db/client";
import { withScope } from "@/db/scoped";
import { requireUser } from "@/lib/auth/session";
import { passwordProblem } from "@/lib/auth/password";
import { audit } from "@/server/audit";
import { DEMO_LOCKED_MESSAGE, isDemoMode } from "@/lib/demo";

export type AccountState = { ok?: boolean; error?: string; message?: string; field?: "current" | "next" | "again" };

/** Kullanıcı kendi şifresini değiştirir; diğer cihazlardaki oturumları kapanır. */
export async function changePassword(_p: AccountState, formData: FormData): Promise<AccountState> {
  const user = await requireUser();
  // Demo hesapları bütün ziyaretçilerde ortak: şifre değişirse herkes dışarıda kalır ve oturumları kapanır.
  if (isDemoMode()) return { error: DEMO_LOCKED_MESSAGE };
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  const again = String(formData.get("again") ?? "");
  const [row] = await appDb.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1);
  if (!row || !(await bcrypt.compare(current, row.hash))) return { error: "Mevcut şifre hatalı", field: "current" };
  const problem = passwordProblem(next);
  if (problem) return { error: problem, field: "next" };
  if (next !== again) return { error: "Yeni şifreler aynı değil", field: "again" };
  if (next === current) return { error: "Yeni şifre mevcut şifreden farklı olmalı", field: "next" };
  await withScope(user.scope, async (tx) => {
    await tx.update(users).set({ passwordHash: await bcrypt.hash(next, 10) }).where(eq(users.id, user.id));
    await tx.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, user.sessionId)));
    await audit(tx, user, { action: "sifre.degistir", entity: "users", entityId: user.id });
  });
  return { ok: true, message: "Şifreniz değiştirildi. Diğer cihazlardaki oturumlarınız kapatıldı." };
}
