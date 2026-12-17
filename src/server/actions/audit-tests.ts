"use server";

import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auditDocuments, bankLines, fieldVisits, leases, tenantInterviews } from "@/db/schema";
import { withScope, type Tx } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { AccrualBasisError, lockAccrualYear, priceReconciliation, writeAuditDifference } from "@/server/services/accruals";
import { addDays, addMonths, monthEnd, todayIstanbul } from "@/lib/dates";
import { parseAmount } from "@/lib/number";
import { formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { audit } from "@/server/audit";
import { checkUpload, filesOf, storeFile } from "@/server/services/files";
import { loadFieldContext, saveObservation } from "@/server/services/field";
import { loadReconciliation } from "@/server/services/reconciliation";
import type { AnyDb } from "@/server/services/analysis";
import { evaluateMysteryVisit, PAYMENT_METHODS, RECEIPT_GIVEN, RECEIPT_TYPES, STOCK_TRACKING, type MysteryVisitInput } from "@/domain/field/mystery-shopper";
import { evaluateInterview, QUESTIONS, type InterviewAnswers } from "@/domain/field/interview";
import { DOC_KINDS, MANUAL_DOC_KINDS, type DocKind, type DocKindSpec } from "@/domain/reconciliation/documents";
import { parseBankFile } from "@/domain/reconciliation/bank";
import { analyzeReceipts, parseReceiptCsv } from "@/domain/reconciliation/receipts";
import type { Basis } from "@/domain/reconciliation/recalc";

export type AuditActionState = { ok?: boolean; error?: string; message?: string };

class UserError extends Error {}

async function guard(fn: () => Promise<AuditActionState>): Promise<AuditActionState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof UserError || e instanceof AccrualBasisError) return { error: e.message };
    throw e;
  }
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const optNum = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (!v) return null;
  const n = parseAmount(v);
  if (n == null) throw new UserError(`"${v}" sayı olarak okunamadı`);
  return n;
};
const reqNum = (fd: FormData, k: string, label: string) => {
  const n = optNum(fd, k);
  if (n == null) throw new UserError(`${label} girin`);
  return n;
};
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && s <= todayIstanbul();
const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const oneOf = <T extends Record<string, string>>(map: T, v: string, label: string) => {
  if (!(v in map)) throw new UserError(`${label} seçin`);
  return v as keyof T & string;
};
/** Oran: "0,06", "6" veya "%6" → 0,06. */
const rateOf = (fd: FormData, k: string) => {
  const raw = str(fd, k).replace("%", "");
  if (!raw) return null;
  const n = parseAmount(raw);
  if (n == null || n <= 0) throw new UserError("Oran 0'dan büyük olmalı");
  return n > 1 ? n / 100 : n;
};

async function contextOrFail(tx: Tx, unitId: number, scope?: Parameters<typeof loadFieldContext>[2]) {
  const ctx = await loadFieldContext(tx as unknown as AnyDb, unitId, scope);
  if (!ctx) throw new UserError("Tarihler seçili sözleşmeye uymuyor veya tek bir sözleşme belirlenemedi.");
  return ctx;
}

/* ------------------------------------------------------------------ */
/* Gizli müşteri                                                       */
/* ------------------------------------------------------------------ */

export async function createMysteryVisit(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("saha.yonet");
  let id = 0;
  const res = await guard(async () => {
    const unitId = toId(fd.get("unitId"));
    if (!unitId) throw new UserError("Mağaza seçin");
    const visitDate = str(fd, "visitDate");
    const visitTime = str(fd, "visitTime");
    if (!isDate(visitDate)) throw new UserError("Ziyaret tarihi bugün veya öncesi olmalı");
    if (!isTime(visitTime)) throw new UserError("Ziyaret saatini SS:DD biçiminde girin");
    const titleMatch = str(fd, "receiptTitleMatches");
    const v: MysteryVisitInput = {
      visitDate,
      visitTime,
      purchaseAmount: reqNum(fd, "purchaseAmount", "Ödenen tutarı"),
      paymentMethod: oneOf(PAYMENT_METHODS, str(fd, "paymentMethod"), "Ödeme şeklini"),
      receiptGiven: oneOf(RECEIPT_GIVEN, str(fd, "receiptGiven"), "Fiş verilip verilmediğini"),
      receiptType: oneOf(RECEIPT_TYPES, str(fd, "receiptType"), "Belge türünü"),
      receiptAmount: optNum(fd, "receiptAmount"),
      receiptTitleMatches: titleMatch === "evet" ? true : titleMatch === "hayir" ? false : null,
      receiptTitle: str(fd, "receiptTitle") || null,
      posSlipTaxNo: str(fd, "posSlipTaxNo") || null,
      posSlipTitle: str(fd, "posSlipTitle") || null,
      registersObserved: optNum(fd, "registersObserved"),
      posObserved: optNum(fd, "posObserved"),
      unregisteredDevice: fd.get("unregisteredDevice") === "on",
      stockTracking: oneOf(STOCK_TRACKING, str(fd, "stockTracking") || "bilinmiyor", "Stok takibini"),
      staffCount: optNum(fd, "staffCount"),
      customersInStore: optNum(fd, "customersInStore"),
      notes: str(fd, "notes").slice(0, 4000),
    };
    if (v.purchaseAmount <= 0) throw new UserError("Ödenen tutar 0'dan büyük olmalı");
    const photos = filesOf(fd, "photos");
    for (const f of photos) {
      const c = checkUpload(f);
      if (!c.ok) throw new UserError(c.error);
    }
    await withScope(user.scope, async (tx) => {
      const ctx = await contextOrFail(tx, unitId, { from: visitDate });
      const ev = evaluateMysteryVisit(v, { registeredRegisters: ctx.registeredRegisters, registeredPos: ctx.registeredPos, tenantTaxNo: ctx.taxNo, tenantName: ctx.legalName });
      const fileIds: number[] = [];
      for (const f of photos) fileIds.push((await storeFile(tx, { mallId: ctx.mallId, tenantId: ctx.tenantId, unitId, userId: user.id, internal: true }, f)).id);
      const [row] = await tx
        .insert(fieldVisits)
        .values({ mallId: ctx.mallId, tenantId: ctx.tenantId, unitId, leaseId: ctx.leaseId, visitDate, visitTime, data: { ...v, fotograflar: fileIds }, findings: ev.findings, score: ev.score, createdBy: user.id })
        .returning({ id: fieldVisits.id });
      id = row.id;
      await audit(tx, user, { action: "saha.gizli_musteri", entity: "field_visits", entityId: id, mallId: ctx.mallId, after: { birim: ctx.unitCode, bulgular: ev.findings.map((f) => f.code) } });
    });
    return { ok: true };
  });
  if (res.error) return res;
  revalidatePath("/saha-testleri");
  redirect(`/saha-testleri/ziyaret/${id}`);
}

/* ------------------------------------------------------------------ */
/* Kiracı görüşmesi                                                    */
/* ------------------------------------------------------------------ */

export async function createInterview(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("saha.yonet");
  let id = 0;
  const res = await guard(async () => {
    const unitId = toId(fd.get("unitId"));
    if (!unitId) throw new UserError("Mağaza seçin");
    const date = str(fd, "interviewDate");
    if (!isDate(date)) throw new UserError("Görüşme tarihi bugün veya öncesi olmalı");
    const interviewee = str(fd, "interviewee");
    if (interviewee.length < 3) throw new UserError("Görüşülen kişinin adını yazın");
    const answers: InterviewAnswers = {};
    for (const q of QUESTIONS) {
      const a = str(fd, `q_${q.code}`);
      const note = str(fd, `n_${q.code}`);
      if (!a && !note) continue;
      if (q.type === "secim" && a && !q.options?.[a]) throw new UserError(`${q.code}: geçersiz seçenek`);
      if (q.type === "sayi" && a && parseAmount(a) == null) throw new UserError(`${q.code}: sayı girin`);
      answers[q.code] = { answer: a.slice(0, 2000), ...(note ? { note: note.slice(0, 2000) } : {}) };
    }
    if (!Object.keys(answers).length) throw new UserError("En az bir soruyu yanıtlayın");
    await withScope(user.scope, async (tx) => {
      const ctx = await contextOrFail(tx, unitId, { from: date });
      const ev = evaluateInterview(answers, { registeredRegisters: ctx.registeredRegisters, registeredPos: ctx.registeredPos, franchise: ctx.isFranchise });
      const [row] = await tx
        .insert(tenantInterviews)
        .values({
          mallId: ctx.mallId,
          tenantId: ctx.tenantId,
          unitId,
          leaseId: ctx.leaseId,
          interviewDate: date,
          interviewee: interviewee.slice(0, 200),
          intervieweeTitle: str(fd, "intervieweeTitle").slice(0, 200) || null,
          answers,
          findings: ev.findings,
          score: ev.score,
          createdBy: user.id,
        })
        .returning({ id: tenantInterviews.id });
      id = row.id;
      await audit(tx, user, { action: "saha.gorusme", entity: "tenant_interviews", entityId: id, mallId: ctx.mallId, after: { birim: ctx.unitCode, yanit: ev.answered, bulgular: ev.findings.map((f) => f.code) } });
    });
    return { ok: true };
  });
  if (res.error) return res;
  revalidatePath("/saha-testleri");
  redirect(`/saha-testleri/gorusme/${id}`);
}

/* ------------------------------------------------------------------ */
/* Tam gün satış gözlemi                                               */
/* ------------------------------------------------------------------ */

const OPEN_MINUTES = 12 * 60; // AVM açık saatleri 10:00–22:00
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export async function createObservation(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("saha.yonet");
  let id = 0;
  const res = await guard(async () => {
    const unitId = toId(fd.get("unitId"));
    if (!unitId) throw new UserError("Mağaza seçin");
    const date = str(fd, "observationDate");
    const today = todayIstanbul();
    if (!isDate(date) || date < addDays(today, -60)) throw new UserError("Gözlem tarihi son 60 gün içinde olmalı");
    const startTime = str(fd, "startTime");
    const endTime = str(fd, "endTime");
    if (!isTime(startTime) || !isTime(endTime) || minutesOf(endTime) <= minutesOf(startTime)) throw new UserError("Başlangıç ve bitiş saatini kontrol edin");
    const fullDay = fd.get("fullDay") === "on";
    const coverage = fullDay ? 1 : Math.min(1, (minutesOf(endTime) - minutesOf(startTime)) / OPEN_MINUTES);
    if (coverage < 0.3) throw new UserError("Kısmi gözlem en az açık saatlerin %30'unu kapsamalı");
    const gross = reqNum(fd, "observedGross", "Gözlenen satış tutarını (KDV dahil)");
    if (gross <= 0) throw new UserError("Gözlenen satış 0'dan büyük olmalı");
    const vatRaw = optNum(fd, "vatRate") ?? 20;
    const vatRate = vatRaw > 1 ? vatRaw / 100 : vatRaw;
    const observedNet = Math.round((gross / (1 + vatRate)) * 100) / 100;
    await withScope(user.scope, async (tx) => {
      const r = await saveObservation(tx as unknown as AnyDb, {
        unitId,
        date,
        observedNet,
        fullDay,
        coverage,
        lastDataDate: addDays(today, -1),
        startTime,
        endTime,
        observedGross: gross,
        vatRate,
        receiptCount: optNum(fd, "receiptCount"),
        customerCount: optNum(fd, "customerCount"),
        note: str(fd, "note").slice(0, 4000) || null,
        createdBy: user.id,
      });
      id = r.id;
      await audit(tx, user, {
        action: "saha.tam_gun_gozlem",
        entity: "sales_observations",
        entityId: id,
        mallId: r.ctx.mallId,
        after: { birim: r.ctx.unitCode, gozlenenNet: observedNet, oran: r.result?.ratio ?? null, ekKira: r.result?.totalAdditionalRent ?? null },
      });
    });
    return { ok: true };
  });
  if (res.error) return res;
  revalidatePath("/saha-testleri");
  redirect(`/saha-testleri/gozlem/${id}`);
}

/* ------------------------------------------------------------------ */
/* Belge mutabakatı                                                    */
/* ------------------------------------------------------------------ */

export async function addAuditDocument(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("mutabakat.yonet");
  return guard(async () => {
    const unitId = toId(fd.get("unitId"));
    if (!unitId) throw new UserError("Mağaza bulunamadı");
    const kind = str(fd, "kind") as DocKind;
    if (!(MANUAL_DOC_KINDS as DocKind[]).includes(kind)) throw new UserError("Belge türünü seçin");
    const month = str(fd, "month");
    if (!/^\d{4}-\d{2}$/.test(month) || `${month}-01` > todayIstanbul()) throw new UserError("Dönemi YYYY-AA biçiminde girin");
    const spec: DocKindSpec = DOC_KINDS[kind];
    const amount = reqNum(fd, "amount", spec.amountLabel);
    if (amount < 0) throw new UserError("Tutar negatif olamaz");
    const rate = spec.rateLabel ? rateOf(fd, "rate") : null;
    if ((kind === "royalty" || kind === "reklam_fonu") && !rate) throw new UserError(`${spec.rateLabel} girin`);
    const files = filesOf(fd, "file");
    for (const f of files) {
      const c = checkUpload(f);
      if (!c.ok) throw new UserError(c.error);
    }
    await withScope(user.scope, async (tx) => {
      const ctx = await contextOrFail(tx, unitId, { from: `${month}-01`, to: monthEnd(`${month}-01`), leaseId: toId(fd.get("leaseId")) ?? undefined, overlaps: true });
      const fileId = files[0] ? (await storeFile(tx, { mallId: ctx.mallId, tenantId: ctx.tenantId, unitId, userId: user.id, internal: true }, files[0])).id : null;
      const [row] = await tx
        .insert(auditDocuments)
        .values({
          mallId: ctx.mallId,
          tenantId: ctx.tenantId,
          unitId,
          leaseId: ctx.leaseId,
          kind,
          periodStart: `${month}-01`,
          periodEnd: monthEnd(`${month}-01`),
          amount,
          rate,
          vatIncluded: fd.get("vatIncluded") === "on",
          outsideOkc: fd.get("outsideOkc") === "on",
          counterparty: str(fd, "counterparty").slice(0, 200) || null,
          note: str(fd, "note").slice(0, 2000) || null,
          fileName: files[0]?.name.slice(0, 200) ?? null,
          fileId,
          createdBy: user.id,
        })
        .returning({ id: auditDocuments.id });
      await audit(tx, user, { action: "mutabakat.belge_ekle", entity: "audit_documents", entityId: row.id, mallId: ctx.mallId, after: { birim: ctx.unitCode, tur: kind, donem: month, tutar: amount, oran: rate } });
    });
    revalidatePath(`/mutabakat/${unitId}`);
    return { ok: true, message: `${spec.label} eklendi. Mutabakat yeniden hesaplandı.` };
  });
}

export async function deleteAuditDocument(fd: FormData) {
  const user = await requirePermission("mutabakat.yonet");
  const id = toId(fd.get("id"));
  if (!id) throw new Error("Geçersiz istek");
  const unitId = await withScope(user.scope, async (tx) => {
    const [doc] = await tx.select().from(auditDocuments).where(eq(auditDocuments.id, id)).limit(1);
    if (!doc) throw new Error("Belge bulunamadı");
    await tx.delete(bankLines).where(eq(bankLines.documentId, id));
    await tx.delete(auditDocuments).where(eq(auditDocuments.id, id));
    await audit(tx, user, { action: "mutabakat.belge_sil", entity: "audit_documents", entityId: id, mallId: doc.mallId, before: { tur: doc.kind, donem: doc.periodStart, tutar: doc.amount, dosya: doc.fileName } });
    return doc.unitId;
  });
  revalidatePath(`/mutabakat/${unitId}`);
}

const MAX_TEXT_BYTES = 5 * 1024 * 1024;

async function readText(file: File) {
  if (file.size > MAX_TEXT_BYTES) throw new UserError("Dosya 5 MB'tan büyük olamaz");
  const buf = Buffer.from(await file.arrayBuffer());
  const utf8 = buf.toString("utf8");
  // Bankaların bir kısmı Windows-1254 (Türkçe) kodlamasıyla verir: bozuk karakter varsa latin1 olarak okunur.
  return utf8.includes("�") ? buf.toString("latin1") : utf8;
}

export async function uploadBankStatement(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("mutabakat.yonet");
  return guard(async () => {
    const unitId = toId(fd.get("unitId"));
    const file = filesOf(fd, "file")[0];
    if (!unitId || !file) throw new UserError("Ekstre dosyasını seçin (CSV, TXT veya MT940)");
    if (!/\.(csv|txt|sta|mt940|940)$/i.test(file.name)) throw new UserError("Yalnız CSV, TXT veya MT940 (.sta) ekstre yüklenebilir");
    const content = await readText(file);
    const hash = createHash("sha256").update(content.replace(/\r\n/g, "\n").trim()).digest("hex");
    const parsed = parseBankFile(content, { valueLagDays: 1 });
    if (!parsed.lines.length) throw new UserError(parsed.errors[0] ?? "Dosyada okunabilir hareket bulunamadı");
    const dates = parsed.lines.map((l) => l.txnDate).sort();
    const bank = str(fd, "bank").slice(0, 120) || null;
    const n = await withScope(user.scope, async (tx) => {
      const ctx = await contextOrFail(tx, unitId, { from: dates[0], to: dates[dates.length - 1], leaseId: toId(fd.get("leaseId")) ?? undefined });
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`banka_ekstresi:${ctx.leaseId}:${hash}`}))`);
      const [duplicate] = await tx.select({ id: auditDocuments.id }).from(auditDocuments).where(and(
        eq(auditDocuments.leaseId, ctx.leaseId), eq(auditDocuments.kind, "banka_ekstresi"), sql`${auditDocuments.details}->>'sha256' = ${hash}`,
      )).limit(1);
      if (duplicate) return 0;
      const [doc] = await tx
        .insert(auditDocuments)
        .values({
          mallId: ctx.mallId,
          tenantId: ctx.tenantId,
          unitId,
          leaseId: ctx.leaseId,
          kind: "banka_ekstresi",
          periodStart: dates[0],
          periodEnd: dates[dates.length - 1],
          amount: Math.round(parsed.lines.reduce((a, l) => a + l.amount, 0) * 100) / 100,
          fileName: file.name.slice(0, 200),
          details: { format: parsed.format, satir: parsed.lines.length, hatalar: parsed.errors.slice(0, 20), banka: bank, sha256: hash },
          createdBy: user.id,
        })
        .returning({ id: auditDocuments.id });
      const rowsToInsert = parsed.lines.map((l) => ({
        mallId: ctx.mallId,
        tenantId: ctx.tenantId,
        unitId,
        documentId: doc.id,
        bank,
        txnDate: l.txnDate,
        valueDate: l.valueDate,
        kind: l.kind,
        amount: l.amount,
        commission: l.commission,
        terminalId: l.terminalId,
        merchantTaxNo: l.merchantTaxNo,
        description: l.description.slice(0, 500),
        transactionRef: l.transactionRef ?? null,
      }));
      for (let i = 0; i < rowsToInsert.length; i += 1000) await tx.insert(bankLines).values(rowsToInsert.slice(i, i + 1000));
      await audit(tx, user, { action: "mutabakat.banka_ekstresi", entity: "audit_documents", entityId: doc.id, mallId: ctx.mallId, after: { birim: ctx.unitCode, dosya: file.name, satir: rowsToInsert.length, bicim: parsed.format } });
      return rowsToInsert.length;
    });
    revalidatePath(`/mutabakat/${unitId}`);
    if (!n) return { ok: true, message: "Bu ekstre seçili sözleşmeye daha önce yüklenmiş." };
    const skipped = parsed.errors.length ? ` ${parsed.errors.length} satır okunamadı.` : "";
    return { ok: true, message: `${parsed.format} ekstresinden ${n} hareket alındı (${dates[0].split("-").reverse().join(".")} – ${dates[dates.length - 1].split("-").reverse().join(".")}).${skipped}` };
  });
}

export async function uploadReceipts(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("mutabakat.yonet");
  return guard(async () => {
    const unitId = toId(fd.get("unitId"));
    const file = filesOf(fd, "file")[0];
    if (!unitId || !file) throw new UserError("Fiş dökümü dosyasını seçin (CSV)");
    if (!/\.(csv|txt)$/i.test(file.name)) throw new UserError("Fiş dökümü CSV veya TXT olmalı");
    const parsed = parseReceiptCsv(await readText(file));
    if (!parsed.receipts.length) throw new UserError(parsed.errors[0] ?? "Dosyada fiş bulunamadı");
    const analysis = analyzeReceipts(parsed.receipts, { closing: "22:00" });
    const dates = parsed.receipts.map((r) => r.date).sort();
    const msg = await withScope(user.scope, async (tx) => {
      const ctx = await contextOrFail(tx, unitId, { from: dates[0], to: dates[dates.length - 1], leaseId: toId(fd.get("leaseId")) ?? undefined });
      const [doc] = await tx
        .insert(auditDocuments)
        .values({
          mallId: ctx.mallId,
          tenantId: ctx.tenantId,
          unitId,
          leaseId: ctx.leaseId,
          kind: "fis_dokumu",
          periodStart: dates[0],
          periodEnd: dates[dates.length - 1],
          amount: Math.round(parsed.receipts.reduce((a, r) => a + r.amount, 0) * 100) / 100,
          fileName: file.name.slice(0, 200),
          details: { analysis, hatalar: parsed.errors.slice(0, 20) },
          createdBy: user.id,
        })
        .returning({ id: auditDocuments.id });
      await audit(tx, user, { action: "mutabakat.fis_dokumu", entity: "audit_documents", entityId: doc.id, mallId: ctx.mallId, after: { birim: ctx.unitCode, fis: analysis.receipts, iptal: analysis.cancelled, isaret: analysis.flags } });
      return analysis.flags.length ? `İşaret: ${analysis.flags.join("; ")}.` : "İptal örüntüsünde işaret yok.";
    });
    revalidatePath(`/mutabakat/${unitId}`);
    return { ok: true, message: `${parsed.receipts.length} fiş okundu. ${msg}` };
  });
}

export async function saveLeaseAuditSettings(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("mutabakat.yonet");
  return guard(async () => {
    const unitId = toId(fd.get("unitId"));
    if (!unitId) throw new UserError("Mağaza bulunamadı");
    const isFranchise = fd.get("isFranchise") === "on";
    const after = {
      recordsAccess: fd.get("recordsAccess") === "on",
      isFranchise,
      franchisor: isFranchise ? str(fd, "franchisor").slice(0, 200) || null : null,
      royaltyRate: isFranchise ? rateOf(fd, "royaltyRate") : null,
      adFundRate: isFranchise ? rateOf(fd, "adFundRate") : null,
    };
    await withScope(user.scope, async (tx) => {
      const leaseStart = str(fd, "leaseStart");
      const ctx = await contextOrFail(tx, unitId, { leaseId: toId(fd.get("leaseId")) ?? undefined, from: isDate(leaseStart) ? leaseStart : undefined });
      const [before] = await tx
        .select({ recordsAccess: leases.recordsAccess, isFranchise: leases.isFranchise, franchisor: leases.franchisor, royaltyRate: leases.royaltyRate, adFundRate: leases.adFundRate })
        .from(leases)
        .where(eq(leases.id, ctx.leaseId));
      await tx.update(leases).set(after).where(eq(leases.id, ctx.leaseId));
      await audit(tx, user, { action: "mutabakat.sozlesme_ayari", entity: "leases", entityId: ctx.leaseId, mallId: ctx.mallId, before, after });
    });
    revalidatePath(`/mutabakat/${unitId}`);
    return { ok: true, message: "Sözleşme ayarları kaydedildi." };
  });
}

/**
 * Mutabakatta bulunan ek ciro kirasını "denetim farkı" taslak tahakkuku olarak finans onayına gönderir.
 * Aynı ay için vakaya bağlı olmayan taslak varsa güncellenir; onaylanmış tahakkuka dokunulmaz.
 */
export async function createReconAccruals(_s: AuditActionState, fd: FormData): Promise<AuditActionState> {
  const user = await requirePermission("mutabakat.yonet");
  return guard(async () => {
    const unitId = toId(fd.get("unitId"));
    if (!unitId) throw new UserError("Mağaza bulunamadı");
    const basis = (str(fd, "basis") || "en_yuksek") as Basis;
    const today = todayIstanbul();
    const to = `${addMonths(today, -1).slice(0, 7)}-01`;
    const from = addMonths(to, -11);
    const res = await withScope(user.scope, async (tx) => {
      const rec = await loadReconciliation(tx as unknown as AnyDb, unitId, { from, to, lastDataDate: addDays(today, -1), basis, leaseId: toId(fd.get("leaseId")) ?? undefined });
      if (!rec) throw new UserError("Mağazanın sözleşmesi bulunamadı");
      let created = 0;
      let updated = 0;
      let skipped = 0;
      let total = 0;
      const lease = { leaseId: rec.unit.leaseId, mallId: rec.unit.mallId, tenantId: rec.unit.tenantId, unitId };
      for (const year of new Set(rec.result.months.filter((m) => m.gap > 0).map((m) => m.month.slice(0, 4)))) {
        await lockAccrualYear(tx, lease.leaseId, year);
      }
      const result = await priceReconciliation(tx, lease.leaseId, rec.result);
      // Tek tahakkuk defteri: aynı ay için vaka kararı ya da onaylı kayıt farkı karşılıyorsa ikinci kayıt açılmaz.
      for (const m of result.months.filter((x) => x.additionalRent > 0)) {
        const w = await writeAuditDifference(tx, lease, m.month, m.additionalRent, m.additionalTurnover, { caseId: null, origin: "mutabakat", note: `Ciro yeniden hesaplama: ${m.auditedSource ?? "belgeler"}` });
        if (w.action === "kapsandi") skipped++;
        else if (w.action === "guncellendi") updated++;
        else created++;
        total += w.amount;
      }
      await audit(tx, user, { action: "mutabakat.tahakkuk", entity: "accruals", entityId: rec.unit.leaseId, mallId: rec.unit.mallId, after: { birim: rec.unit.unitCode, dayanak: basis, yeni: created, guncellenen: updated, atlanan: skipped, toplam: Math.round(total * 100) / 100 } });
      return { created, updated, skipped, total };
    });
    revalidatePath(`/mutabakat/${unitId}`);
    revalidatePath("/ciro-kirasi");
    if (!res.created && !res.updated) return { error: res.skipped ? "Bu ayların farkı mevcut tahakkuklarla (vaka kararı ya da onaylı kayıt) zaten karşılanıyor; ikinci kayıt açılmadı." : "Ek ciro kirası doğuran fark yok." };
    return { ok: true, message: `${formatTL(res.total)} ek ciro kirası ${res.created + res.updated} ay için taslak tahakkuk olarak finans onayına gönderildi${res.skipped ? ` (${res.skipped} ay mevcut tahakkukla karşılandı)` : ""}.` };
  });
}

