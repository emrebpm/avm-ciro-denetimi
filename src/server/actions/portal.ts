"use server";

import ExcelJS from "exceljs";
import { toId } from "@/lib/utils";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { caseEvents, correctionRequests, declarations, documentRequests, ingestBatches, rawRecords } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission, type AuthUser } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { declarationSchema, posEodSchema, validateRows, zReportSchema, type DeclarationInput } from "@/domain/ingest/schemas";
import { insertDeclaration, insertPosEod, insertZReport, storeRaw } from "@/server/services/ingest";
import { PERIOD_LABELS, periodLabel } from "@/domain/periods";
import { formatTL } from "@/lib/format";

export type PortalState = { ok?: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; batchId?: number };

const ctxOf = (user: AuthUser) => ({ tenantId: user.tenantId!, mallIds: user.mallIds, userId: user.id, unitIds: user.scope.unitIds });

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "_");
    out[k] ??= i.message;
  }
  return out;
}

/** Portaldan dönem beyanı (aylık, 3 aylık, yıllık). Doğrulama (brüt − iade − indirim = net, tahsilat = net + KDV) sunucuda tekrarlanır. */
export async function submitDeclaration(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("beyan.gir");
  if (!user.tenantId) return { error: "Kiracı hesabı gerekli" };
  const parsed = declarationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Lütfen işaretli alanları düzeltin.", fieldErrors: fieldErrors(parsed.error.issues) };
  const res = await withScope(user.scope, async (tx) => {
    const r = await insertDeclaration(tx, ctxOf(user), parsed.data, "portal");
    if (r.ok) await audit(tx, user, { action: "beyan.gonder", entity: "declarations", entityId: r.id, after: { birim: parsed.data.birimKodu, donemTuru: parsed.data.donemTuru, donem: parsed.data.donem, net: parsed.data.net } });
    return r;
  });
  if (!res.ok) return { error: res.error };
  revalidatePath("/portal", "layout");
  return {
    ok: true,
    message: `${parsed.data.birimKodu} · ${periodLabel(parsed.data.donemTuru, parsed.data.donem)} ${PERIOD_LABELS[parsed.data.donemTuru].toLocaleLowerCase("tr-TR")} beyanı alındı (net ${formatTL(parsed.data.net, 2)})${res.isLate ? ". Beyan süresi geçtiği için geç beyan olarak kaydedildi." : "."}`,
  };
}

const correctionSchema = z.object({
  declarationId: z.coerce.number().int().positive(),
  net: z.coerce.number().min(0).max(1e9),
  receiptCount: z.coerce.number().int().min(0).max(1e6).optional(),
  reason: z.string().trim().min(10, "Gerekçe en az 10 karakter olmalı").max(1000),
  attachmentName: z.string().trim().max(200).optional(),
});

/** Gönderilmiş beyan için düzeltme talebi: AVM finans onaylarsa yeni sürüm oluşur. */
export async function requestCorrection(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("beyan.gir");
  const file = formData.get("attachment");
  const parsed = correctionSchema.safeParse({ ...Object.fromEntries(formData), attachmentName: file instanceof File && file.size > 0 ? file.name : undefined, receiptCount: formData.get("receiptCount") || undefined });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const v = parsed.data;
  return withScope(user.scope, async (tx) => {
    const [d] = await tx.select().from(declarations).where(and(eq(declarations.id, v.declarationId), eq(declarations.isCurrent, true))).limit(1);
    if (!d) return { error: "Beyan bulunamadı" };
    const [pending] = await tx.select({ id: correctionRequests.id }).from(correctionRequests).where(and(eq(correctionRequests.declarationId, d.id), eq(correctionRequests.status, "beklemede"))).limit(1);
    if (pending) return { error: "Bu beyan için bekleyen bir talep zaten var" };
    const requested: Record<string, number> = {};
    if (Math.abs(v.net - d.net) >= 0.01) requested.net = v.net;
    if (v.receiptCount != null && v.receiptCount !== d.receiptCount) requested.receiptCount = v.receiptCount;
    if (!Object.keys(requested).length) return { error: "Değişiklik yok" };
    const [c] = await tx
      .insert(correctionRequests)
      .values({ mallId: d.mallId, tenantId: d.tenantId, unitId: d.unitId, declarationId: d.id, periodStart: d.periodStart, requested, reason: v.reason, attachmentName: v.attachmentName ?? null, requestedBy: user.id })
      .returning({ id: correctionRequests.id });
    await audit(tx, user, { action: "duzeltme.talep", entity: "correction_requests", entityId: c.id, mallId: d.mallId, before: { net: d.net, receiptCount: d.receiptCount }, after: requested, reason: v.reason });
    revalidatePath("/portal/beyan");
    return { ok: true, message: "Düzeltme talebiniz AVM finans ekibine iletildi." };
  });
}

/** Excel yükleme 1. adım: dosya okunur, satırlar doğrulanır, ham kayıt olarak saklanır ve önizleme oluşur. */
export async function uploadExcel(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("beyan.toplu");
  if (!user.tenantId) return { error: "Kiracı hesabı gerekli" };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Bir .xlsx dosyası seçin" };
  if (file.size > 5 * 1024 * 1024) return { error: "Dosya 5 MB'tan büyük olamaz" };
  if (!file.name.toLowerCase().endsWith(".xlsx")) return { error: "Yalnız .xlsx biçimi desteklenir" };
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ArrayBuffer);
  } catch {
    return { error: "Dosya okunamadı. Şablonu kullandığınızdan emin olun." };
  }
  const ws = wb.worksheets.find((w) => w.name.toLowerCase().includes("beyan")) ?? wb.worksheets[0];
  if (!ws) return { error: "Çalışma sayfası bulunamadı" };
  const matrix: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = (row.values as unknown[]).slice(1).map((c) => {
      if (c && typeof c === "object" && "result" in (c as object)) return (c as { result: unknown }).result;
      if (c && typeof c === "object" && "text" in (c as object)) return (c as { text: unknown }).text;
      return c;
    });
    matrix.push(vals);
  });
  if (matrix.length < 2) return { error: "Dosyada veri satırı yok" };
  if (matrix.length > 501) return { error: "Bir dosyada en fazla 500 satır yüklenebilir" };
  const { valid, errors } = validateRows(matrix[0], matrix.slice(1));
  const mallId = user.mallIds[0];
  const batchId = await withScope(user.scope, async (tx) => {
    const [b] = await tx
      .insert(ingestBatches)
      .values({ mallId, tenantId: user.tenantId!, source: "excel", fileName: file.name, status: errors.length && !valid.length ? "hatali" : "onizleme", rowCount: valid.length + new Set(errors.map((e) => e.row)).size, validCount: valid.length, errorCount: errors.length, errors, createdBy: user.id })
      .returning({ id: ingestBatches.id });
    for (const v of valid) await storeRaw(tx, { mallId, tenantId: user.tenantId! }, "excel", v, b.id);
    await audit(tx, user, { action: "excel.yukle", entity: "ingest_batches", entityId: b.id, after: { dosya: file.name, gecerli: valid.length, hata: errors.length } });
    return b.id;
  });
  revalidatePath("/portal/excel");
  return { ok: true, batchId, message: `${valid.length} satır geçerli, ${errors.length} hata. Önizlemeyi kontrol edip onaylayın.` };
}

/** Excel yükleme 2. adım: geçerli satırlar beyan olarak işlenir (zaten beyan edilmiş dönemler atlanır). */
export async function confirmBatch(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("beyan.toplu");
  const id = toId(formData.get("batchId")) ?? 0;
  const decision = formData.get("decision") === "reddedildi" ? "reddedildi" : "onaylandi";
  return withScope(user.scope, async (tx) => {
    const [b] = await tx.select().from(ingestBatches).where(eq(ingestBatches.id, id)).limit(1);
    if (!b || b.status !== "onizleme") return { error: "Onay bekleyen yükleme bulunamadı" };
    if (decision === "reddedildi") {
      await tx.update(ingestBatches).set({ status: "reddedildi", decidedAt: new Date() }).where(eq(ingestBatches.id, id));
      await audit(tx, user, { action: "excel.reddet", entity: "ingest_batches", entityId: id });
      revalidatePath("/portal/excel");
      return { ok: true, message: "Yükleme iptal edildi; ham kayıtlar arşivde kalır." };
    }
    const raws = await tx.select().from(rawRecords).where(eq(rawRecords.batchId, id)).orderBy(rawRecords.id);
    let ok = 0;
    const skipped: { row: number; message: string }[] = [];
    for (const r of raws) {
      const v = r.payload as DeclarationInput & { row: number };
      const res = await insertDeclaration(tx, ctxOf(user), v, "excel", id);
      if (res.ok) ok++;
      else skipped.push({ row: v.row, message: res.error });
    }
    await tx.update(ingestBatches).set({ status: "islendi", decidedAt: new Date(), validCount: ok, errors: [...b.errors, ...skipped], errorCount: b.errorCount + skipped.length }).where(eq(ingestBatches.id, id));
    await audit(tx, user, { action: "excel.onayla", entity: "ingest_batches", entityId: id, after: { islenen: ok, atlanan: skipped.length } });
    revalidatePath("/portal", "layout");
    return { ok: true, message: `${ok} beyan işlendi${skipped.length ? `, ${skipped.length} satır atlandı (ayrıntı aşağıda)` : ""}.` };
  });
}

/** Z raporu veya POS gün sonu: elle giriş (kâğıt rapordan) ve isteğe bağlı dosya adı. */
export async function submitEvidence(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("belge.yukle");
  if (!user.tenantId) return { error: "Kiracı hesabı gerekli" };
  const kind = formData.get("kind");
  const file = formData.get("file");
  const fileName = file instanceof File && file.size > 0 ? file.name : undefined;
  const raw = Object.fromEntries(formData);
  if (kind === "z_raporu") {
    const p = zReportSchema.safeParse(raw);
    if (!p.success) return { error: "Lütfen işaretli alanları düzeltin.", fieldErrors: fieldErrors(p.error.issues) };
    const r = await withScope(user.scope, async (tx) => {
      const res = await insertZReport(tx, ctxOf(user), p.data, "yukleme", fileName);
      if (res.ok) await audit(tx, user, { action: "belge.z_raporu", entity: "evidence", entityId: res.id, after: { cihaz: p.data.cihazSeriNo, gun: p.data.isGunu, zNo: p.data.zNo } });
      return res;
    });
    if (!r.ok) return { error: r.error };
    revalidatePath("/portal/belgeler");
    return { ok: true, message: `Z raporu (#${p.data.zNo}) kaydedildi.` };
  }
  const p = posEodSchema.safeParse(raw);
  if (!p.success) return { error: "Lütfen işaretli alanları düzeltin.", fieldErrors: fieldErrors(p.error.issues) };
  const r = await withScope(user.scope, async (tx) => {
    const res = await insertPosEod(tx, ctxOf(user), p.data, "yukleme", fileName);
    if (res.ok) await audit(tx, user, { action: "belge.pos_gun_sonu", entity: "evidence", entityId: res.id, after: { terminal: p.data.terminalId, gun: p.data.isGunu } });
    return res;
  });
  if (!r.ok) return { error: r.error };
  revalidatePath("/portal/belgeler");
  return { ok: true, message: "POS gün sonu kaydedildi." };
}

const responseSchema = z.object({ requestId: z.coerce.number().int().positive(), response: z.string().trim().min(10, "Yanıt en az 10 karakter olmalı").max(3000) });

/** AVM'nin belge talebine yanıt: vaka zaman çizelgesine "kiracı yanıtı" olarak düşer. */
export async function respondToRequest(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("talep.yanitla");
  const parsed = responseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).map((f) => f.name);
  const { requestId, response } = parsed.data;
  return withScope(user.scope, async (tx) => {
    const [r] = await tx.select().from(documentRequests).where(eq(documentRequests.id, requestId)).limit(1);
    if (!r || r.status !== "beklemede") return { error: "Yanıt bekleyen talep bulunamadı" };
    const text = files.length ? `${response}\n\nEkler: ${files.join(", ")}` : response;
    await tx.update(documentRequests).set({ status: "yanitlandi", responseText: text, respondedAt: new Date(), respondedBy: user.id }).where(eq(documentRequests.id, requestId));
    await tx.insert(caseEvents).values({ caseId: r.caseId, mallId: r.mallId, tenantId: r.tenantId, kind: "kiraci_yaniti", body: text, data: { requestId, files }, createdBy: user.id });
    await audit(tx, user, { action: "talep.yanitla", entity: "document_requests", entityId: requestId, mallId: r.mallId, after: { ekler: files } });
    revalidatePath("/portal/talepler");
    return { ok: true, message: "Yanıtınız iletildi." };
  });
}
