"use server";

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { accruals } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { freezePenalties } from "@/server/services/penalty";

export type ActionState = { ok?: boolean; error?: string; message?: string };

/** Seçili dönemin taslak tahakkuklarını (veya tek kaydı) onaylar. */
export async function approveAccruals(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const kind = String(formData.get("kind") ?? "aylik") as "aylik" | "yil_sonu" | "denetim_farki";
  const month = formData.get("month") ? String(formData.get("month")) : null;
  const id = formData.get("id") ? Number(formData.get("id")) : null;
  const mallIds = String(formData.get("mallIds") ?? "").split(",").map(Number).filter((x) => user.mallIds.includes(x));
  if (!mallIds.length) return { error: "AVM seçimi geçersiz" };
  if (!id && formData.get("teyit") !== "on") return { error: "Satır adedini ve toplamı kontrol ettiğinizi işaretleyin" };
  const skipOpenCases = formData.get("acikVakaHaric") === "on";
  const n = await withScope(user.scope, async (tx) => {
    const updated = await tx
      .update(accruals)
      .set({ status: "onaylandi", approvedBy: user.id, approvedAt: new Date() })
      .where(
        and(
          eq(accruals.status, "taslak"),
          eq(accruals.declarationMissing, false),
          eq(accruals.kind, kind),
          inArray(accruals.mallId, mallIds),
          id ? eq(accruals.id, id) : sql`true`,
          month ? eq(accruals.periodStart, month) : sql`true`,
          skipOpenCases
            ? sql`not exists (select 1 from cases c where c.unit_id = ${accruals.unitId} and c.status <> 'kapandi' and ${accruals.periodStart} between c.month and coalesce(c.month_to, c.month))`
            : sql`true`,
        ),
      )
      .returning({ id: accruals.id, additionalRent: accruals.additionalRent });
    if (updated.length) {
      await freezePenalties(tx, updated.map((u) => u.id));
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

/**
 * ERP aktarımını kayda geçirir: kullanıcı indirdiği dosyanın ERP'ye yüklendiğini onaylar.
 * Onaylı ve aktarılmamış tahakkuklar tek aktarım numarasıyla "ERP'ye aktarıldı" olur; dosya bu numarayla yeniden indirilebilir.
 */
export async function markExported(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("kira.onayla");
  const kind = String(formData.get("kind") ?? "aylik") as "aylik" | "yil_sonu" | "denetim_farki";
  const month = formData.get("month") ? String(formData.get("month")) : null;
  const expected = Number(formData.get("expected") ?? 0);
  const mallIds = String(formData.get("mallIds") ?? "").split(",").map(Number).filter((x) => user.mallIds.includes(x));
  if (!mallIds.length) return { error: "AVM seçimi geçersiz" };
  if (formData.get("teyit") !== "on") return { error: "Dosyanın ERP'ye yüklendiğini işaretleyin" };
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).replaceAll("-", "");
  const ref = `ERP-${today}-${Date.now().toString(36).toUpperCase()}`;
  const res = await withScope(user.scope, async (tx) => {
    const where = and(eq(accruals.status, "onaylandi"), eq(accruals.kind, kind), inArray(accruals.mallId, mallIds), month ? eq(accruals.periodStart, month) : sql`true`);
    const pending = await tx.select({ id: accruals.id }).from(accruals).where(where);
    // Dosya indirildikten sonra yeni onay geldiyse kullanıcı farklı bir küme işaretlemesin.
    if (pending.length !== expected) return { error: `Onaylı kayıt sayısı değişti (${expected} → ${pending.length}). Dosyayı yeniden indirin.` } as ActionState;
    const updated = await tx.update(accruals).set({ status: "aktarildi", exportedAt: new Date(), erpRef: ref }).where(and(where, isNotNull(accruals.id))).returning({ id: accruals.id });
    await audit(tx, user, { action: "tahakkuk.erp_aktar", entity: "accruals", entityId: ref, after: { adet: updated.length, tur: kind, ay: month } });
    return { ok: true, message: `${updated.length} kayıt ${ref} numarasıyla ERP'ye aktarıldı olarak işaretlendi.` } as ActionState;
  });
  revalidatePath("/ciro-kirasi");
  return res;
}
