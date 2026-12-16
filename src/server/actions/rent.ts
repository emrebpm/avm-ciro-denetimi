"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { accruals } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";

export type ActionState = { ok?: boolean; error?: string; message?: string };

/** Seçili dönemin taslak tahakkuklarını (veya tek kaydı) onaylar. */
export async function approveAccruals(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const kind = String(formData.get("kind") ?? "aylik") as "aylik" | "yil_sonu" | "denetim_farki";
  const month = formData.get("month") ? String(formData.get("month")) : null;
  const id = formData.get("id") ? Number(formData.get("id")) : null;
  const mallIds = String(formData.get("mallIds") ?? "").split(",").map(Number).filter((x) => user.mallIds.includes(x));
  if (!mallIds.length) return { error: "AVM seçimi geçersiz" };
  const n = await withScope(user.scope, async (tx) => {
    const updated = await tx
      .update(accruals)
      .set({ status: "onaylandi", approvedBy: user.id, approvedAt: new Date() })
      .where(
        and(
          eq(accruals.status, "taslak"),
          eq(accruals.kind, kind),
          inArray(accruals.mallId, mallIds),
          id ? eq(accruals.id, id) : sql`true`,
          month ? eq(accruals.periodStart, month) : sql`true`,
        ),
      )
      .returning({ id: accruals.id, additionalRent: accruals.additionalRent });
    if (updated.length) {
      await audit(tx, user, {
        action: "tahakkuk.onayla",
        entity: "accruals",
        entityId: id ?? `${kind}:${month ?? "tum"}`,
        after: { adet: updated.length, ekKira: updated.reduce((s, u) => s + u.additionalRent, 0) },
      });
    }
    return updated.length;
  });
  revalidatePath("/ciro-kirasi");
  return n ? { ok: true, message: `${n} tahakkuk onaylandı.` } : { error: "Onaylanacak taslak tahakkuk yok." };
}
