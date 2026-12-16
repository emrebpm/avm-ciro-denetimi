import "server-only";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { dailySales, devices, evidence, leases, rawRecords, units } from "@/db/schema";
import type { Tx } from "@/db/scoped";
import type { DailySalesInput, PosEodInput, ZReportInput } from "@/domain/ingest/schemas";
import { addDays, todayIstanbul } from "@/lib/dates";
import { round2 } from "@/domain/rent";

export type IngestContext = { tenantId: number; mallIds: number[]; userId: number | null; unitIds?: number[] | "*" };
export type IngestResult = { ok: true; id: number; isLate?: boolean } | { ok: false; status: number; error: string };

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

/** Değiştirilemez ham kayıt (raw_records): gelen veri dönüştürülmeden saklanır. */
export async function storeRaw(tx: Tx, ctx: { mallId: number; tenantId: number }, source: "excel" | "api_okc" | "api_pos" | "belge_yukleme", payload: unknown, batchId?: number | null) {
  const [r] = await tx
    .insert(rawRecords)
    .values({ mallId: ctx.mallId, tenantId: ctx.tenantId, source, payload, payloadHash: hash(payload), batchId: batchId ?? null })
    .returning({ id: rawRecords.id });
  return r.id;
}

/** Beyan, iş gününü izleyen gün sözleşmedeki saatten (İstanbul) sonra gelirse geç sayılır. */
export function isLateSubmission(businessDate: string, deadlineHour: number, at: Date): boolean {
  const deadline = new Date(`${addDays(businessDate, 1)}T${String(deadlineHour).padStart(2, "0")}:00:00+03:00`);
  return at.getTime() > deadline.getTime();
}

async function findLease(tx: Tx, ctx: IngestContext, unitCode: string, date: string) {
  const [l] = await tx
    .select({ leaseId: leases.id, unitId: units.id, mallId: leases.mallId, deadline: leases.reportingDeadlineHour })
    .from(leases)
    .innerJoin(units, eq(units.id, leases.unitId))
    .where(and(eq(units.code, unitCode), eq(leases.tenantId, ctx.tenantId), sql`${leases.startDate} <= ${date} and ${leases.endDate} >= ${date}`, sql`${leases.mallId} = any(${sql.raw(`array[${ctx.mallIds.join(",") || 0}]::int[]`)})`))
    .limit(1);
  if (!l) return null;
  if (ctx.unitIds && ctx.unitIds !== "*" && !ctx.unitIds.includes(l.unitId)) return null;
  return l;
}

export async function insertDailySales(tx: Tx, ctx: IngestContext, input: DailySalesInput, source: "portal" | "excel" | "api", batchId?: number | null): Promise<IngestResult> {
  const today = todayIstanbul();
  if (input.isGunu >= today) return { ok: false, status: 422, error: "İş günü bugünden önce olmalı (gün sonu kapandıktan sonra beyan edilir)" };
  if (input.isGunu < addDays(today, -400)) return { ok: false, status: 422, error: "400 günden eski beyan girilemez" };
  const lease = await findLease(tx, ctx, input.birimKodu, input.isGunu);
  if (!lease) return { ok: false, status: 404, error: `${input.birimKodu} biriminde ${input.isGunu} için yetkili olduğunuz bir sözleşme yok` };
  const [existing] = await tx
    .select({ id: dailySales.id, status: dailySales.status })
    .from(dailySales)
    .where(and(eq(dailySales.unitId, lease.unitId), eq(dailySales.businessDate, input.isGunu), eq(dailySales.isCurrent, true)))
    .limit(1);
  if (existing) return { ok: false, status: 409, error: "Bu gün için beyan zaten var; değişiklik için düzeltme talebi oluşturun" };
  const now = new Date();
  const isLate = isLateSubmission(input.isGunu, lease.deadline, now);
  const [row] = await tx
    .insert(dailySales)
    .values({
      mallId: lease.mallId,
      tenantId: ctx.tenantId,
      unitId: lease.unitId,
      leaseId: lease.leaseId,
      businessDate: input.isGunu,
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
      submittedBy: ctx.userId,
      batchId: batchId ?? null,
      note: input.not ?? null,
    })
    .returning({ id: dailySales.id });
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
  return { ok: true, id: e.id };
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
