import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { appDb } from "@/db/client";
import { notifications, users } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { userForJob } from "@/lib/auth/session";
import { renderSupportEmail, type SupportMailKind } from "@/domain/support-mail";
import { sendEmail } from "@/server/notify/channels";
import { appBaseUrl } from "@/server/notify/jobs";

export type SupportNotice = {
  kind: SupportMailKind;
  ticketId: number;
  messageId: number;
  subject: string;
  orgId: number;
  mallId: number | null;
  tenantId: number | null;
  unitId: number | null;
  /** Bildirimi tetikleyen kullanıcı (kendisine gönderilmez). */
  actorId: number;
  actorName: string;
  to: "destek" | "taraf";
  requesterId: number;
  assignedTo: number | null;
};

/** Alıcılar: denetim ekibine giden bildirim sorumluya (yoksa tüm ekibe); taraf bildirimi talep edene ya da kiracı kullanıcılarına. */
async function recipients(n: SupportNotice): Promise<number[]> {
  if (n.to === "destek") {
    if (n.assignedTo) return [n.assignedTo];
    const list = await appDb
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.orgId, n.orgId), eq(users.isActive, true), inArray(users.role, ["denetci", "sistem_yoneticisi"])));
    return list.map((u) => u.id);
  }
  if (!n.tenantId) return [n.requesterId];
  // Kiracı talebi: talebi kiracı kullanıcısı açtıysa ona; denetçi başlattıysa kiracının merkez kullanıcılarına ve mağazanın kullanıcısına.
  const [req] = await appDb.select({ tenantId: users.tenantId }).from(users).where(eq(users.id, n.requesterId)).limit(1);
  if (req?.tenantId === n.tenantId) return [n.requesterId];
  const list = await appDb
    .select({ id: users.id, role: users.role, unitIds: users.unitIds })
    .from(users)
    .where(and(eq(users.tenantId, n.tenantId), eq(users.isActive, true), inArray(users.role, ["kiraci_merkez", "kiraci_magaza"])));
  return list.filter((u) => u.role === "kiraci_merkez" || (n.unitId != null && (u.unitIds ?? []).includes(n.unitId))).map((u) => u.id);
}

/**
 * E-posta bildirimi. Ana işlemden sonra çalışır, hata verirse talep yine kaydedilmiş olur.
 * Anahtar yoksa demo: gönderilmez, Yönetim > Bildirimler kaydında görünür; example.com adreslerine hiç gönderilmez.
 */
export async function notifySupport(n: SupportNotice): Promise<void> {
  try {
    const ids = (await recipients(n)).filter((id) => id !== n.actorId);
    const base = appBaseUrl();
    for (const id of [...new Set(ids)].slice(0, 20)) {
      const user = await userForJob(id);
      if (!user) continue;
      const mail = renderSupportEmail({ kind: n.kind, ticketId: n.ticketId, subject: n.subject, recipientName: user.name, from: n.actorName, url: `${base}/destek/${n.ticketId}` });
      const kind = n.to === "destek" ? "destek_talebi" : "destek_yaniti";
      const noteId = await withScope(user.scope, async (tx) => {
        const [row] = await tx
          .insert(notifications)
          .values({
            orgId: n.orgId,
            mallId: n.mallId,
            tenantId: user.tenantId ?? null,
            userId: user.id,
            kind,
            channel: "eposta",
            recipient: user.email,
            subject: mail.subject,
            body: mail.text,
            dedupeKey: `destek:${n.ticketId}:${n.messageId}:${user.id}`,
            createdBy: n.actorId,
          })
          .onConflictDoNothing({ target: notifications.dedupeKey })
          .returning({ id: notifications.id });
        return row?.id ?? null;
      });
      if (!noteId) continue;
      const res = await sendEmail({ to: user.email, ...mail });
      await withScope(user.scope, (tx) =>
        tx
          .update(notifications)
          .set({ status: res.status, providerId: res.providerId ?? null, error: res.error ?? null, sentAt: res.status === "gonderildi" ? new Date() : null })
          .where(eq(notifications.id, noteId)),
      );
    }
  } catch (e) {
    console.error("destek bildirimi gönderilemedi", e);
  }
}
