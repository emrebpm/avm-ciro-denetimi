"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { cases, caseEvents, documentRequests } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { CaseScopeError, openCaseTx, requestDocumentsTx } from "@/server/services/cases";
import { docRequestMessage, suggestDocuments } from "@/domain/case-flow";

export type BulkState = { ok?: boolean; error?: string; message?: string };

/** Bir toplu işlemde en çok bu kadar satır: uzun işlemler ve yanlışlıkla "tümünü seç" sınırlansın. */
const MAX = 50;

const ids = z
  .array(z.coerce.number().int().positive())
  .transform((v) => [...new Set(v)])
  .pipe(z.array(z.number()).min(1, "Önce satır seçin (x veya onay kutusu)").max(MAX, `Bir seferde en çok ${MAX} satır seçilebilir`));

type Explanation = { ruleCode: string }[];

/**
 * Denetim masası toplu işlemleri: seçilen mağazalar için vaka aç, isterse aynı anda belge iste.
 * Mağaza-ay için vaka zaten varsa yenisi açılmaz (o vakaya belge talebi de gitmez).
 */
export async function bulkDesk(_p: BulkState, formData: FormData): Promise<BulkState> {
  const user = await requirePermission("vaka.yonet");
  const parsed = z
    .object({ op: z.enum(["vaka_ac", "vaka_ac_belge"]), month: z.string().regex(/^\d{4}-\d{2}-01$/), ids, sample: z.array(z.coerce.number()) })
    .safeParse({ op: formData.get("islem"), month: formData.get("month"), ids: formData.getAll("sec"), sample: formData.getAll("orneklem") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { op, month } = parsed.data;
  const sample = new Set(parsed.data.sample);

  const result = await withScope(user.scope, async (tx) => {
    let opened = 0;
    let existing = 0;
    let requested = 0;
    let skipped = 0;
    for (const unitId of parsed.data.ids) {
      let r: Awaited<ReturnType<typeof openCaseTx>>;
      try {
        r = await openCaseTx(tx, user, unitId, month, sample.has(unitId) ? "rastgele_orneklem" : "risk_skoru");
      } catch (e) {
        if (!(e instanceof CaseScopeError)) throw e;
        skipped++;
        continue;
      }
      if (!r.created) {
        existing++;
        continue;
      }
      opened++;
      if (op === "vaka_ac_belge") {
        const [c] = await tx.select().from(cases).where(eq(cases.id, r.id)).limit(1);
        const [ev] = await tx.select({ data: caseEvents.data }).from(caseEvents).where(and(eq(caseEvents.caseId, r.id), eq(caseEvents.kind, "olusturuldu"))).limit(1);
        const explanation = ((ev?.data as { explanation?: Explanation } | null)?.explanation ?? []).map((e) => e.ruleCode);
        await requestDocumentsTx(tx, user, c, { items: suggestDocuments(explanation), message: docRequestMessage(c.month, c.monthTo), dueDays: 7 });
        requested++;
      }
    }
    return { opened, existing, requested, skipped };
  });

  revalidatePath("/denetim");
  revalidatePath("/vakalar");
  const parts = [`${result.opened} vaka açıldı`];
  if (result.requested) parts.push(`${result.requested} kiracıya belge talebi gitti`);
  if (result.existing) parts.push(`${result.existing} mağazanın bu ay için zaten vakası var`);
  if (result.skipped) parts.push(`${result.skipped} mağazada ayın sözleşmesi belirlenemediği için vaka açılmadı`);
  return { ok: true, message: `${parts.join("; ")}.` };
}

/**
 * Vaka listesi toplu işlemleri: belge iste (yalnız açık ve bekleyen talebi olmayan vakalar) ve üstlen.
 */
export async function bulkCases(_p: BulkState, formData: FormData): Promise<BulkState> {
  const user = await requirePermission("vaka.yonet");
  const parsed = z.object({ op: z.enum(["belge_iste", "ustlen"]), ids }).safeParse({ op: formData.get("islem"), ids: formData.getAll("sec") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { op } = parsed.data;

  const result = await withScope(user.scope, async (tx) => {
    const list = await tx.select().from(cases).where(inArray(cases.id, parsed.data.ids));
    let done = 0;
    let skipped = 0;
    for (const c of list) {
      if (c.status === "kapandi") {
        skipped++;
        continue;
      }
      if (op === "ustlen") {
        if (c.assignedTo === user.id) {
          skipped++;
          continue;
        }
        await tx.update(cases).set({ assignedTo: user.id }).where(eq(cases.id, c.id));
        await tx.insert(caseEvents).values({ caseId: c.id, mallId: c.mallId, tenantId: c.tenantId, kind: "not", body: `Vakayı ${user.name} üstlendi.`, createdBy: user.id });
        await audit(tx, user, { action: "vaka.ata", entity: "cases", entityId: c.id, mallId: c.mallId, before: { assignedTo: c.assignedTo }, after: { assignedTo: user.id } });
        done++;
        continue;
      }
      const [pending] = await tx.select({ id: documentRequests.id }).from(documentRequests).where(and(eq(documentRequests.caseId, c.id), sql`${documentRequests.status} in ('beklemede', 'kismen')`)).limit(1);
      if (c.status !== "acik" || pending) {
        skipped++;
        continue;
      }
      const [ev] = await tx.select({ data: caseEvents.data }).from(caseEvents).where(and(eq(caseEvents.caseId, c.id), eq(caseEvents.kind, "olusturuldu"))).limit(1);
      const explanation = ((ev?.data as { explanation?: Explanation } | null)?.explanation ?? []).map((e) => e.ruleCode);
      await requestDocumentsTx(tx, user, c, { items: suggestDocuments(explanation), message: docRequestMessage(c.month, c.monthTo), dueDays: 7 });
      done++;
    }
    return { done, skipped: skipped + (parsed.data.ids.length - list.length) };
  });

  revalidatePath("/vakalar");
  const what = op === "ustlen" ? `${result.done} vaka size atandı` : `${result.done} kiracıya belge talebi gitti`;
  const why = op === "ustlen" ? "kapalı ya da zaten sizde" : "kapalı, belge bekliyor ya da ilk adımı geçmiş";
  return { ok: true, message: result.skipped ? `${what}; ${result.skipped} vaka atlandı (${why}).` : `${what}.` };
}
