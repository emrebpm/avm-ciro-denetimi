"use server";

import ExcelJS from "exceljs";
import { toId } from "@/lib/utils";
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { DOC_LABEL } from "@/domain/case-flow";
import { z } from "zod";
import { caseEvents, correctionRequests, documentRequests, evidence, ingestBatches, rawRecords } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission, type AuthUser } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { correctionSchema, declarationSchema, posEodSchema, validateRows, zReportSchema, type DeclarationInput } from "@/domain/ingest/schemas";
import { checkDeclaration, insertDeclaration, insertPosEod, insertZReport, storeRaw } from "@/server/services/ingest";
import { checkUpload, filesOf, storeFile } from "@/server/services/files";
import { loadDeclarationGroup } from "@/server/services/declaration-group";
import { PERIOD_LABELS, periodLabel, type PeriodType } from "@/domain/periods";
import { checkDeclaration as compareWithHistory, needsConfirmation } from "@/domain/declaration-check";
import { rows } from "@/server/queries/common";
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
  const confirmed = formData.get("teyit") === "on";
  const res = await withScope(user.scope, async (tx) => {
    // Olağandışı tutar (basamak hatası, beklenenden çok farklı ya da tutarsız fiş ortalaması) yalnız teyitle kaydedilir.
    const history = await rows<{ type: PeriodType; start: string; net: number; receipts: number }>(
      tx,
      sql`select d.period_type::text as type, d.period_start::text as start, sum(d.net)::float8 as net, sum(d.receipt_count)::int as receipts
          from declarations d join units u on u.id = d.unit_id where u.code = ${parsed.data.birimKodu} and d.is_current
          group by d.period_type, d.period_start`,
    );
    const check = compareWithHistory({ type: parsed.data.donemTuru, start: parsed.data.donem, net: parsed.data.net, receipts: parsed.data.fisAdedi, history });
    const unusual = needsConfirmation(check);
    if (unusual && !confirmed) return { ok: false as const, error: "Tutar mağazanın diğer aylarından çok farklı. Belgelerinizle kontrol edip “Tutarı kontrol ettim” kutusunu işaretleyin." };
    const r = await insertDeclaration(tx, ctxOf(user), parsed.data, "portal");
    if (r.ok)
      await audit(tx, user, {
        action: "beyan.gonder",
        entity: "declarations",
        entityId: r.id,
        after: { birim: parsed.data.birimKodu, donemTuru: parsed.data.donemTuru, donem: parsed.data.donem, net: parsed.data.net, ...(unusual ? { olagandisiTeyit: true, sapma: check.deviation } : {}) },
      });
    return r;
  });
  if (!res.ok) return { error: res.error };
  revalidatePath("/portal", "layout");
  return {
    ok: true,
    message: `${parsed.data.birimKodu} · ${periodLabel(parsed.data.donemTuru, parsed.data.donem)} ${PERIOD_LABELS[parsed.data.donemTuru].toLocaleLowerCase("tr-TR")} beyanı alındı (net ${formatTL(parsed.data.net, 2)})${res.isLate ? ". Beyan süresi geçtiği için geç beyan olarak kaydedildi." : "."}`,
  };
}

/** Gönderilmiş beyan için düzeltme talebi (tüm alanlar): AVM finans onaylarsa yeni sürüm oluşur. */
export async function requestCorrection(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("beyan.gir");
  const parsed = correctionSchema.safeParse(Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Geçersiz talep" };
  const [file] = filesOf(formData, "attachment");
  if (file) {
    const chk = checkUpload(file);
    if (!chk.ok) return { error: chk.error };
  }
  const v = parsed.data;
  return withScope(user.scope, async (tx) => {
    // Bölünmüş beyanda (ay ortası yenileme, B10) kiracı toplam beyanı düzeltir; talep grubun ilk satırına bağlanır.
    const group = await loadDeclarationGroup(tx, v.declarationId);
    if (!group) return { error: "Beyan bulunamadı" };
    const d = group.rows[0];
    const [pending] = await tx.select({ id: correctionRequests.id }).from(correctionRequests).where(and(inArray(correctionRequests.declarationId, group.rows.map((r) => r.id)), eq(correctionRequests.status, "beklemede"))).limit(1);
    if (pending) return { error: "Bu beyan için bekleyen bir talep zaten var" };
    const next: Record<string, number> = {
      gross: v.brut,
      refunds: v.iade,
      discounts: v.indirim,
      net: Math.round((v.brut - v.iade - v.indirim) * 100) / 100,
      vat: v.kdv,
      cash: v.nakit,
      card: v.kart,
      other: v.diger,
      receiptCount: v.fisAdedi,
    };
    const cur: Record<string, number> = { ...group.totals };
    const requested: Record<string, number> = {};
    for (const k of Object.keys(next)) if (Math.abs(next[k] - cur[k]) >= 0.005) requested[k] = next[k];
    if (!Object.keys(requested).length) return { error: "Değişiklik yok" };
    // Ciroyu azaltan düzeltme kira matrahını düşürür: dayanak belge (Z raporu, mali hafıza, fatura) zorunludur.
    if (requested.net != null && requested.net < cur.net && !file) return { error: "Ciroyu azaltan düzeltme için dayanak belge ekleyin (Z raporu, mali hafıza raporu ya da iade faturası)." };
    const stored = file ? await storeFile(tx, { mallId: d.mallId, tenantId: d.tenantId, unitId: d.unitId, userId: user.id }, file) : null;
    const [c] = await tx
      .insert(correctionRequests)
      .values({ mallId: d.mallId, tenantId: d.tenantId, unitId: d.unitId, declarationId: d.id, periodStart: d.periodStart, requested, reason: v.reason, attachmentName: file?.name ?? null, attachmentFileId: stored?.id ?? null, requestedBy: user.id })
      .returning({ id: correctionRequests.id });
    await audit(tx, user, {
      action: "duzeltme.talep",
      entity: "correction_requests",
      entityId: c.id,
      mallId: d.mallId,
      before: Object.fromEntries(Object.keys(requested).map((k) => [k, cur[k]])),
      after: { ...requested, ...(stored ? { belge: file!.name, sha256: stored.sha256 } : {}) },
      reason: v.reason,
    });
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
  const parsedRows = validateRows(matrix[0], matrix.slice(1));
  const errors = [...parsedRows.errors];
  const mallId = user.mallIds[0];
  const batchId = await withScope(user.scope, async (tx) => {
    // Onay adımındaki iş kuralları önizlemede de uygulanır: kapsam, açık dönem, mevcut beyan.
    const valid: typeof parsedRows.valid = [];
    for (const v of parsedRows.valid) {
      const chk = await checkDeclaration(tx, ctxOf(user), v);
      if (chk.ok) valid.push(v);
      else errors.push({ row: v.row, field: chk.status === 404 ? "birimKodu" : "donem", message: chk.error });
    }
    errors.sort((a, b) => a.row - b.row);
    const [b] = await tx
      .insert(ingestBatches)
      .values({ mallId, tenantId: user.tenantId!, source: "excel", fileName: file.name, status: errors.length && !valid.length ? "hatali" : "onizleme", rowCount: valid.length + new Set(errors.map((e) => e.row)).size, validCount: valid.length, errorCount: errors.length, errors, createdBy: user.id })
      .returning({ id: ingestBatches.id });
    for (const v of valid) await storeRaw(tx, { mallId, tenantId: user.tenantId! }, "excel", v, b.id);
    await audit(tx, user, { action: "excel.yukle", entity: "ingest_batches", entityId: b.id, after: { dosya: file.name, gecerli: valid.length, hata: errors.length } });
    return { id: b.id, valid: valid.length };
  });
  revalidatePath("/portal/excel");
  if (!batchId.valid) return { error: `Geçerli satır yok (${errors.length} hata). Hataları düzeltip dosyayı yeniden yükleyin.`, batchId: batchId.id };
  return { ok: true, batchId: batchId.id, message: `${batchId.valid} satır geçerli, ${errors.length} hata. Önizlemeyi kontrol edip onaylayın.` };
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
    await tx.update(ingestBatches).set({ status: ok ? "islendi" : "hatali", decidedAt: new Date(), validCount: ok, errors: [...b.errors, ...skipped], errorCount: b.errorCount + skipped.length }).where(eq(ingestBatches.id, id));
    await audit(tx, user, { action: "excel.onayla", entity: "ingest_batches", entityId: id, after: { islenen: ok, reddedilen: skipped.length } });
    revalidatePath("/portal", "layout");
    if (!ok) return { error: `Beyan kaydedilmedi: ${skipped.length} satır reddedildi (nedenleri yükleme geçmişinde).` };
    return { ok: true, message: `${ok} beyan kaydedildi${skipped.length ? `, ${skipped.length} satır reddedildi (nedenleri yükleme geçmişinde)` : ""}.` };
  });
}

/** Z raporu veya POS gün sonu: elle giriş (kâğıt rapordan) ve isteğe bağlı belge dosyası (veritabanında SHA-256 ile saklanır). */
export async function submitEvidence(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("belge.yukle");
  if (!user.tenantId) return { error: "Kiracı hesabı gerekli" };
  const kind = formData.get("kind");
  const [file] = filesOf(formData, "file");
  if (file) {
    const chk = checkUpload(file);
    if (!chk.ok) return { error: chk.error, fieldErrors: { file: chk.error } };
  }
  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string"));
  const attach = async (tx: Parameters<Parameters<typeof withScope>[1]>[0], id: number) => {
    if (!file) return null;
    const [e] = await tx.select({ mallId: evidence.mallId, tenantId: evidence.tenantId, unitId: evidence.unitId }).from(evidence).where(eq(evidence.id, id)).limit(1);
    const f = await storeFile(tx, { mallId: e.mallId, tenantId: e.tenantId, unitId: e.unitId, userId: user.id }, file);
    await tx.update(evidence).set({ fileId: f.id }).where(eq(evidence.id, id));
    return f;
  };
  if (kind === "z_raporu") {
    const p = zReportSchema.safeParse(raw);
    if (!p.success) return { error: "Lütfen işaretli alanları düzeltin.", fieldErrors: fieldErrors(p.error.issues) };
    // Elle girilen Z'nin dayanağı: rapor fotoğrafı ya da PDF'i olmadan kayıt alınmaz (değerler belgeyle karşılaştırılabilsin).
    if (!file) return { error: "Z raporunun fotoğrafını ya da PDF'ini ekleyin.", fieldErrors: { file: "Z raporunun fotoğrafı ya da PDF'i gerekli" } };
    const r = await withScope(user.scope, async (tx) => {
      const res = await insertZReport(tx, ctxOf(user), p.data, "yukleme", file?.name);
      if (res.ok) {
        const f = await attach(tx, res.id);
        await audit(tx, user, { action: "belge.z_raporu", entity: "evidence", entityId: res.id, after: { cihaz: p.data.cihazSeriNo, gun: p.data.isGunu, zNo: p.data.zNo, ...(f ? { dosya: file!.name, sha256: f.sha256 } : {}) } });
      }
      return res;
    });
    if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
    revalidatePath("/portal/belgeler");
    return { ok: true, message: `Z raporu (#${p.data.zNo}) kaydedildi, belge dosyası saklandı.${r.warnings?.length ? ` Not: ${r.warnings.join(" ")}` : ""}` };
  }
  const p = posEodSchema.safeParse(raw);
  if (!p.success) return { error: "Lütfen işaretli alanları düzeltin.", fieldErrors: fieldErrors(p.error.issues) };
  const r = await withScope(user.scope, async (tx) => {
    const res = await insertPosEod(tx, ctxOf(user), p.data, "yukleme", file?.name);
    if (res.ok) {
      const f = await attach(tx, res.id);
      await audit(tx, user, { action: "belge.pos_gun_sonu", entity: "evidence", entityId: res.id, after: { terminal: p.data.terminalId, gun: p.data.isGunu, ...(f ? { dosya: file!.name, sha256: f.sha256 } : {}) } });
    }
    return res;
  });
  if (!r.ok) return { error: r.error };
  revalidatePath("/portal/belgeler");
  return { ok: true, message: `POS gün sonu kaydedildi${file ? ", belge dosyası saklandı" : ""}.` };
}

const responseSchema = z.object({
  requestId: z.coerce.number().int().positive(),
  response: z.string().trim().max(3000).default(""),
  eksikTeyit: z.string().optional(),
});
const MAX_REQUEST_BYTES = 20 * 1024 * 1024;

/**
 * AVM'nin belge talebine yanıt. İstenen her belge kendi alanından yüklenir; tüm kalemlere dosya gelene kadar talep
 * "kısmen yanıtlandı" kalır ve kiracı eklemeye devam edebilir. Kiracı bir belgeyi veremiyorsa açıklayıp talebi kapatır.
 * Her gönderim vaka zaman çizelgesine "kiracı yanıtı" olarak düşer.
 */
export async function respondToRequest(_p: PortalState, formData: FormData): Promise<PortalState> {
  const user = await requirePermission("talep.yanitla");
  const parsed = responseSchema.safeParse(Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { requestId, response } = parsed.data;
  const giveUp = parsed.data.eksikTeyit === "on";
  return withScope(user.scope, async (tx) => {
    const [r] = await tx.select().from(documentRequests).where(eq(documentRequests.id, requestId)).limit(1);
    if (!r || (r.status !== "beklemede" && r.status !== "kismen")) return { error: "Yanıt bekleyen talep bulunamadı" };
    // Kalem başına dosyalar (file_<kalem>) ve kaleme bağlanmamış ek dosyalar (files).
    const perItem = new Map<string, File[]>();
    for (const item of r.items) perItem.set(item, filesOf(formData, `file_${item}`));
    const extra = filesOf(formData, "files");
    const all = [...[...perItem.values()].flat(), ...extra];
    if (all.length > 20) return { error: "Bir gönderimde en çok 20 dosya eklenebilir" };
    if (all.reduce((a, f) => a + f.size, 0) > MAX_REQUEST_BYTES) return { error: "Bir gönderimin toplamı 20 MB'ı aşamaz; dosyaları birkaç gönderimde ekleyin" };
    for (const f of all) {
      const chk = checkUpload(f);
      if (!chk.ok) return { error: chk.error };
    }
    if (!all.length && response.length < 10) return { error: "Dosya ekleyin ya da en az 10 karakterlik açıklama yazın" };
    if (giveUp && response.length < 10) return { error: "Gönderemediğiniz belgenin nedenini açıklamaya yazın" };

    const itemFiles: Record<string, number[]> = { ...(r.itemFiles ?? {}) };
    const files: { id: number; name: string; sha256: string; item: string | null }[] = [];
    for (const [item, list] of perItem) {
      for (const f of list) {
        const s = await storeFile(tx, { mallId: r.mallId, tenantId: r.tenantId, unitId: r.unitId, userId: user.id }, f);
        files.push({ id: s.id, name: f.name, sha256: s.sha256, item });
        itemFiles[item] = [...(itemFiles[item] ?? []), s.id];
      }
    }
    for (const f of extra) {
      const s = await storeFile(tx, { mallId: r.mallId, tenantId: r.tenantId, unitId: r.unitId, userId: user.id }, f);
      files.push({ id: s.id, name: f.name, sha256: s.sha256, item: null });
      itemFiles.diger = [...(itemFiles.diger ?? []), s.id];
    }
    const missing = r.items.filter((i) => !(itemFiles[i]?.length));
    const status = missing.length && !giveUp ? "kismen" : "yanitlandi";
    const label = (i: string) => DOC_LABEL.get(i) ?? i;
    const lines = [
      response,
      files.length ? `Ekler: ${files.map((f) => (f.item ? `${f.name} (${label(f.item)})` : f.name)).join(", ")}` : "",
      missing.length ? (giveUp ? `Gönderilemeyen: ${missing.map(label).join(", ")}` : `Bekleyen: ${missing.map(label).join(", ")}`) : "",
    ].filter(Boolean);
    const text = lines.join("\n\n");
    const prev = r.responseText ? `${r.responseText}\n\n— ${new Date().toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })} —\n` : "";
    await tx
      .update(documentRequests)
      .set({ status, responseText: `${prev}${text}`, itemFiles, respondedAt: new Date(), respondedBy: user.id })
      .where(eq(documentRequests.id, requestId));
    await tx.insert(caseEvents).values({ caseId: r.caseId, mallId: r.mallId, tenantId: r.tenantId, kind: "kiraci_yaniti", body: text, data: { requestId, files, eksik: missing, durum: status }, createdBy: user.id });
    await audit(tx, user, { action: "talep.yanitla", entity: "document_requests", entityId: requestId, mallId: r.mallId, after: { durum: status, eksik: missing, ekler: files.map((f) => ({ dosya: f.name, kalem: f.item, sha256: f.sha256 })) } });
    revalidatePath("/portal/talepler");
    return {
      ok: true,
      message: status === "kismen" ? `Yüklendi. Bekleyen belge: ${missing.map(label).join(", ")}. Kalanları sonra ekleyebilirsiniz.` : "Yanıtınız iletildi, talep tamamlandı.",
    };
  });
}
