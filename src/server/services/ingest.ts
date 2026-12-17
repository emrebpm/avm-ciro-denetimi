import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, gt, lt, sql } from "drizzle-orm";
import { declarations, devices, evidence, leases, rawRecords, units } from "@/db/schema";
import type { Tx } from "@/db/scoped";
import type { DeclarationInput, PosEodInput, ZReportInput } from "@/domain/ingest/schemas";
import { PERIOD_LABELS, periodDueDate, periodEnd, periodLabel, type PeriodType } from "@/domain/periods";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import { round2 } from "@/domain/rent";
import { checkZReport } from "@/domain/ingest/z-check";
import { syncAfterDeclaration } from "./accruals";

export type IngestContext = { tenantId: number; mallIds: number[]; userId: number | null; unitIds?: number[] | "*" };
export type IngestResult = { ok: true; id: number; isLate?: boolean; warnings?: string[] } | { ok: false; status: number; error: string; fieldErrors?: Record<string, string> };

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

/** Değiştirilemez ham kayıt (raw_records): gelen veri dönüştürülmeden saklanır. */
export async function storeRaw(tx: Tx, ctx: { mallId: number; tenantId: number }, source: "excel" | "api_okc" | "api_pos" | "belge_yukleme", payload: unknown, batchId?: number | null) {
  const [r] = await tx
    .insert(rawRecords)
    .values({ mallId: ctx.mallId, tenantId: ctx.tenantId, source, payload, payloadHash: hash(payload), batchId: batchId ?? null })
    .returning({ id: rawRecords.id });
  return r.id;
}

/**
 * Beyan, son günün (İstanbul) bitiminden sonra gelirse geç sayılır: sınır ertesi günün 00.00'ıdır (B07). Son gün
 * 23.59.59,999'da gelen beyan zamanındadır, ertesi gün 00.00.00,000'da gelen geçtir.
 */
export function isLateSubmission(type: PeriodType, periodStart: string, dueDay: number, at: Date): boolean {
  const nextDayStart = new Date(`${addDays(periodDueDate(type, periodStart, dueDay), 1)}T00:00:00+03:00`);
  return at.getTime() >= nextDayStart.getTime();
}

async function findLease(tx: Tx, ctx: IngestContext, unitCode: string, from: string, to: string) {
  const [l] = await tx
    .select({ leaseId: leases.id, unitId: units.id, mallId: leases.mallId, dueDay: leases.declarationDueDay })
    .from(leases)
    .innerJoin(units, eq(units.id, leases.unitId))
    .where(and(eq(units.code, unitCode), eq(leases.tenantId, ctx.tenantId), sql`${leases.startDate} <= ${to} and ${leases.endDate} >= ${from}`, sql`${leases.mallId} = any(${sql.raw(`array[${ctx.mallIds.join(",") || 0}]::int[]`)})`))
    .limit(1);
  if (!l) return null;
  if (ctx.unitIds && ctx.unitIds !== "*" && !ctx.unitIds.includes(l.unitId)) return null;
  return l;
}

/**
 * Beyanın iş kuralları (dönem bitti mi, 3 yıldan eski mi, kullanıcının yetkili olduğu sözleşme var mı,
 * dönem zaten beyan edilmiş mi). Portal, Excel önizlemesi, Excel onayı ve API aynı denetimi kullanır.
 */
export async function checkDeclaration(tx: Tx, ctx: IngestContext, input: Pick<DeclarationInput, "birimKodu" | "donemTuru" | "donem">) {
  const today = todayIstanbul();
  const type = input.donemTuru;
  const start = input.donem;
  const end = periodEnd(type, start);
  const label = `${periodLabel(type, start)} ${PERIOD_LABELS[type].toLocaleLowerCase("tr-TR")} beyanı`;
  const fail = (status: number, error: string) => ({ ok: false as const, status, error });
  if (end >= today) return fail(422, `Dönem bitmeden beyan verilemez (${label} ${addDays(end, 1).split("-").reverse().join(".")} tarihinde açılır)`);
  if (start < addMonths(today, -36)) return fail(422, "3 yıldan eski dönem için beyan girilemez");
  const lease = await findLease(tx, ctx, input.birimKodu, start, end);
  if (!lease) return fail(404, `${input.birimKodu} biriminde bu dönem için yetkili olduğunuz bir sözleşme yok`);
  const [existing] = await tx
    .select({ id: declarations.id })
    .from(declarations)
    .where(and(eq(declarations.unitId, lease.unitId), eq(declarations.periodType, type), eq(declarations.periodStart, start), eq(declarations.isCurrent, true)))
    .limit(1);
  if (existing) return fail(409, `${label} zaten verilmiş; değişiklik için düzeltme talebi oluşturun`);
  return { ok: true as const, lease, end, label };
}

export async function insertDeclaration(tx: Tx, ctx: IngestContext, input: DeclarationInput, source: "portal" | "excel" | "api", batchId?: number | null): Promise<IngestResult> {
  const type = input.donemTuru;
  const start = input.donem;
  const chk = await checkDeclaration(tx, ctx, input);
  if (!chk.ok) return chk;
  const { lease, end } = chk;
  const now = new Date();
  const isLate = isLateSubmission(type, start, lease.dueDay, now);
  const [row] = await tx
    .insert(declarations)
    .values({
      mallId: lease.mallId,
      tenantId: ctx.tenantId,
      unitId: lease.unitId,
      leaseId: lease.leaseId,
      periodType: type,
      periodStart: start,
      periodEnd: end,
      gross: round2(input.brut),
      refunds: round2(input.iade),
      discounts: round2(input.indirim),
      net: round2(input.net),
      vat: round2(input.kdv),
      cash: round2(input.nakit),
      card: round2(input.kart),
      other: round2(input.diger),
      receiptCount: input.fisAdedi,
      source,
      status: "gonderildi",
      isLate,
      submittedAt: now,
      firstSubmittedAt: now,
      submittedBy: ctx.userId,
      batchId: batchId ?? null,
      note: input.not ?? null,
    })
    .returning({ id: declarations.id });
  // Tahakkuk defteri: aylık beyan o ayın taslak tahakkukunu kurar (ya da beyan bekleyen satırı günceller).
  await syncAfterDeclaration(tx, lease.leaseId, type, start, "beyan");
  return { ok: true, id: row.id, isLate };
}

export async function insertZReport(tx: Tx, ctx: IngestContext, input: ZReportInput, source: "api" | "yukleme", fileName?: string): Promise<IngestResult> {
  const [d] = await tx
    .select({ id: devices.id, unitId: devices.unitId, mallId: devices.mallId })
    .from(devices)
    .where(and(eq(devices.serialNo, input.cihazSeriNo), eq(devices.tenantId, ctx.tenantId), eq(devices.kind, "okc")))
    .limit(1);
  if (!d || !ctx.mallIds.includes(d.mallId)) return { ok: false, status: 404, error: "ÖKC seri numarası kayıtlı değil veya yetkiniz yok" };
  if (ctx.unitIds && ctx.unitIds !== "*" && !ctx.unitIds.includes(d.unitId)) return { ok: false, status: 403, error: "Bu cihazın mağazası için yetkiniz yok" };
  const [dup] = await tx.select({ id: evidence.id }).from(evidence).where(and(eq(evidence.deviceId, d.id), eq(evidence.zNo, input.zNo), eq(evidence.kind, "z_raporu"))).limit(1);
  if (dup) return { ok: false, status: 409, error: `Z no ${input.zNo} bu cihaz için daha önce alınmış` };
  // İç tutarlılık: aynı cihazın bir önceki ve bir sonraki iş günü Z'siyle karşılaştırılır.
  const near = (dir: "prev" | "next") =>
    tx
      .select({ businessDate: evidence.businessDate, zNo: evidence.zNo, cumulative: evidence.cumulativeTotal })
      .from(evidence)
      .where(and(eq(evidence.deviceId, d.id), eq(evidence.kind, "z_raporu"), dir === "prev" ? lt(evidence.businessDate, input.isGunu) : gt(evidence.businessDate, input.isGunu)))
      .orderBy(dir === "prev" ? desc(evidence.businessDate) : asc(evidence.businessDate))
      .limit(1);
  const [[p], [n]] = await Promise.all([near("prev"), near("next")]);
  const ref = (x: typeof p | undefined) => (x?.zNo != null && x.businessDate ? { businessDate: x.businessDate, zNo: x.zNo, cumulative: x.cumulative } : null);
  const checks = checkZReport(input, ref(p), ref(n));
  const errors = checks.filter((c) => !c.warning);
  if (errors.length) return { ok: false, status: 422, error: errors.map((e) => e.message).join(" "), fieldErrors: Object.fromEntries(errors.map((e) => [e.field, e.message])) };
  const warnings = checks.filter((c) => c.warning).map((c) => c.message);
  const rawId = source === "api" ? await storeRaw(tx, { mallId: d.mallId, tenantId: ctx.tenantId }, "api_okc", input) : await storeRaw(tx, { mallId: d.mallId, tenantId: ctx.tenantId }, "belge_yukleme", { ...input, dosya: fileName });
  const [e] = await tx
    .insert(evidence)
    .values({
      mallId: d.mallId,
      tenantId: ctx.tenantId,
      unitId: d.unitId,
      deviceId: d.id,
      kind: "z_raporu",
      businessDate: input.isGunu,
      zNo: input.zNo,
      cumulativeTotal: input.kumulatifToplam,
      netTotal: input.kdvHaricToplam,
      vatTotal: input.kdvToplam,
      cardTotal: input.kartToplam,
      cashTotal: input.nakitToplam,
      otherTotal: input.digerToplam,
      receiptCount: input.fisAdedi,
      cancelCount: input.iptalAdedi,
      refundTotal: input.iadeToplam,
      formatVersion: input.formatSurumu ?? null,
      source,
      fileName: fileName ?? null,
      rawRecordId: rawId,
      createdBy: ctx.userId,
    })
    .returning({ id: evidence.id });
  return { ok: true, id: e.id, warnings };
}

export async function insertPosEod(tx: Tx, ctx: IngestContext, input: PosEodInput, source: "api" | "yukleme", fileName?: string): Promise<IngestResult> {
  const [d] = await tx
    .select({ id: devices.id, unitId: devices.unitId, mallId: devices.mallId })
    .from(devices)
    .where(and(eq(devices.terminalId, input.terminalId), eq(devices.tenantId, ctx.tenantId), eq(devices.kind, "banka_pos")))
    .limit(1);
  if (!d || !ctx.mallIds.includes(d.mallId)) return { ok: false, status: 404, error: "POS terminali kayıtlı değil veya yetkiniz yok" };
  if (ctx.unitIds && ctx.unitIds !== "*" && !ctx.unitIds.includes(d.unitId)) return { ok: false, status: 403, error: "Bu terminalin mağazası için yetkiniz yok" };
  const [dup] = await tx.select({ id: evidence.id }).from(evidence).where(and(eq(evidence.deviceId, d.id), eq(evidence.businessDate, input.isGunu), eq(evidence.kind, "pos_gun_sonu"))).limit(1);
  if (dup) return { ok: false, status: 409, error: "Bu terminal ve gün için gün sonu daha önce alınmış" };
  const rawId = await storeRaw(tx, { mallId: d.mallId, tenantId: ctx.tenantId }, source === "api" ? "api_pos" : "belge_yukleme", { ...input, dosya: fileName });
  const [e] = await tx
    .insert(evidence)
    .values({ mallId: d.mallId, tenantId: ctx.tenantId, unitId: d.unitId, deviceId: d.id, kind: "pos_gun_sonu", businessDate: input.isGunu, cardTotal: input.kartToplam, txnCount: input.islemAdedi, refundTotal: input.iadeToplam, source, fileName: fileName ?? null, rawRecordId: rawId, createdBy: ctx.userId })
    .returning({ id: evidence.id });
  return { ok: true, id: e.id };
}
