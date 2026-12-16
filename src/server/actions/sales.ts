"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { correctionRequests, declarations } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { round2 } from "@/domain/rent";
import { formatTL } from "@/lib/format";
import { syncAfterDeclaration } from "@/server/services/accruals";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const decideSchema = z.object({
  id: z.coerce.number().int().positive(),
  decision: z.enum(["onaylandi", "reddedildi"]),
  note: z.string().trim().max(1000).optional(),
});

/**
 * Düzeltme talebini karara bağlar. Onayda eski kayıt silinmez: "güncel değil" olarak işaretlenir ve
 * istenen tutarlarla yeni bir sürüm (kaynak: düzeltme) eklenir. Her iki sürüm de denetim izinde kalır.
 */
export async function decideCorrection(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("duzeltme.onayla");
  const parsed = decideSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Geçersiz istek" };
  const { id, decision, note } = parsed.data;
  if (decision === "reddedildi" && !note) return { error: "Ret gerekçesi yazın." };
  let syncNote = "";
  const res = await withScope(user.scope, async (tx) => {
    const [cr] = await tx.select().from(correctionRequests).where(eq(correctionRequests.id, id)).limit(1);
    if (!cr) return { error: "Talep bulunamadı" };
    if (cr.status !== "beklemede") return { error: "Talep zaten karara bağlanmış" };
    if (decision === "onaylandi") {
      const [old] = await tx.select().from(declarations).where(and(eq(declarations.id, cr.declarationId), eq(declarations.isCurrent, true))).limit(1);
      if (!old) return { error: "Beyanın güncel sürümü bulunamadı" };
      const r = cr.requested;
      // Eski biçim talepler yalnız net ve fiş içerir: brüt ve nakit farkla, KDV oranla güncellenir.
      // Yeni talepler değişen her alanı ayrı taşır; değişmeyen alan eski değerinde kalır.
      const legacy = r.net != null && r.gross == null && r.refunds == null && r.discounts == null;
      const net = r.net ?? old.net;
      const delta = net - old.net;
      // Ciroyu azaltan düzeltme belgesiz onaylanmaz (kira matrahını düşürür).
      if (delta < 0 && !cr.attachmentFileId && !cr.attachmentName) return { error: "Ciroyu azaltan düzeltme belgesiz onaylanamaz. Kiracıdan dayanak belge isteyin ya da talebi reddedin." };
      if (delta < 0 && formData.get("teyitAzalis") !== "on") return { error: `Bu düzeltme net ciroyu ${formatTL(-delta)} azaltıyor. Belgeyi ve Z raporu toplamını kontrol ettiğinizi işaretleyin.` };
      const vatRatio = old.net > 0 ? old.vat / old.net : 0;
      await tx.update(declarations).set({ isCurrent: false }).where(eq(declarations.id, old.id));
      const { id: _omit, ...rest } = old;
      void _omit;
      await tx.insert(declarations).values({
        ...rest,
        net: round2(net),
        gross: round2(r.gross ?? (legacy ? old.gross + delta : old.gross)),
        refunds: r.refunds ?? old.refunds,
        discounts: r.discounts ?? old.discounts,
        vat: round2(r.vat ?? (legacy ? net * vatRatio : old.vat)),
        card: r.card ?? old.card,
        cash: r.cash ?? (legacy ? round2(old.cash + delta * (1 + vatRatio)) : old.cash),
        other: r.other ?? old.other,
        receiptCount: r.receiptCount ?? old.receiptCount,
        version: old.version + 1,
        isCurrent: true,
        source: "duzeltme",
        status: "gonderildi",
        submittedAt: new Date(),
        // Zamanında beyan göstergesi ilk gönderime bakar; düzeltme bu tarihi değiştirmez.
        firstSubmittedAt: old.firstSubmittedAt ?? old.submittedAt,
        submittedBy: user.id,
        note: `Düzeltme talebi #${id}`,
      });
      // Tahakkuk defteri: taslak yeniden hesaplanır; onaylı / aktarılmış kayıtta fark düzeltme kaydı olur.
      const sync = await syncAfterDeclaration(tx, old.leaseId, old.periodType, old.periodStart, "duzeltme");
      const diff = sync.find((x) => x.action === "fark");
      syncNote = diff ? ` Tahakkuk onaylıydı: ${formatTL(diff.delta ?? 0)} fark, düzeltme kaydı olarak finans onayına gönderildi.` : sync.some((x) => x.action === "guncellendi" || x.action === "olusturuldu") ? " Taslak tahakkuk yeni tutarla yeniden hesaplandı." : "";
    }
    await tx.update(correctionRequests).set({ status: decision, decidedBy: user.id, decidedAt: new Date(), decisionNote: note ?? null }).where(eq(correctionRequests.id, id));
    await audit(tx, user, { action: decision === "onaylandi" ? "duzeltme.onayla" : "duzeltme.reddet", entity: "correction_requests", entityId: id, mallId: cr.mallId, after: { requested: cr.requested }, reason: note ?? null });
    return { ok: true, message: decision === "onaylandi" ? `Onaylandı; beyanın yeni sürümü oluşturuldu.${syncNote}` : "Talep reddedildi." };
  });
  revalidatePath("/beyanlar");
  revalidatePath("/ciro-kirasi");
  return res;
}
