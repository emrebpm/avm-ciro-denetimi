"use server";

import { and, desc, eq } from "drizzle-orm";
import { devices, evidence } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { todayIstanbul } from "@/lib/dates";
import { normalizeZRead, serialKey, simulateZRead, type ZRead, type ZReadResult } from "@/domain/ocr/z-report";
import { aiEnabled } from "@/server/ai/common";
import { readZWithClaude } from "@/server/ocr/z-report-claude";

export type ZPhotoState = { ok: boolean; error?: string; mode: "claude" | "demo"; result?: ZReadResult };

const MEDIA = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Z raporu fotoğrafını okur ve formu doldurmak için değer döndürür; hiçbir şey kaydetmez.
 * Anahtar yoksa (demo) fotoğraf okunmaz, seçili cihazın son raporundan örnek değer üretilir.
 */
export async function readZReportPhoto(formData: FormData): Promise<ZPhotoState> {
  const user = await requirePermission("belge.yukle");
  const mode = aiEnabled() ? "claude" : "demo";
  if (!user.tenantId) return { ok: false, mode, error: "Kiracı hesabı gerekli" };
  const photo = formData.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return { ok: false, mode, error: "Fotoğraf seçilmedi" };
  const mediaType = MEDIA.find((m) => m === photo.type);
  if (!mediaType) return { ok: false, mode, error: "Fotoğraf JPG, PNG ya da WebP olmalı" };
  if (photo.size > MAX_BYTES) return { ok: false, mode, error: "Fotoğraf 5 MB'tan büyük olamaz" };
  const selected = typeof formData.get("cihazSeriNo") === "string" ? String(formData.get("cihazSeriNo")) : null;
  const today = todayIstanbul();

  const okc = await withScope(user.scope, (tx) =>
    tx.select({ id: devices.id, serial: devices.serialNo }).from(devices).where(and(eq(devices.kind, "okc"), eq(devices.active, true))),
  );
  if (!okc.length) return { ok: false, mode, error: "Kayıtlı yazarkasa yok. AVM yönetimiyle iletişime geçin." };
  const serials = okc.map((d) => d.serial);

  const lastOf = async (serial: string | null) => {
    const dev = serial ? okc.find((d) => serialKey(d.serial) === serialKey(serial)) : undefined;
    if (!dev) return null;
    const [row] = await withScope(user.scope, (tx) =>
      tx
        .select({ zNo: evidence.zNo, date: evidence.businessDate, cumulative: evidence.cumulativeTotal, net: evidence.netTotal, vat: evidence.vatTotal, receipts: evidence.receiptCount })
        .from(evidence)
        .where(and(eq(evidence.deviceId, dev.id), eq(evidence.kind, "z_raporu")))
        .orderBy(desc(evidence.zNo))
        .limit(1),
    );
    if (!row || row.zNo == null || !row.date) return null;
    return { zNo: row.zNo, date: String(row.date), cumulative: Number(row.cumulative ?? 0), net: Number(row.net ?? 0), vat: Number(row.vat ?? 0), receipts: Number(row.receipts ?? 0), serial: dev.serial };
  };

  let read: ZRead;
  if (mode === "claude") {
    const r = await readZWithClaude({ base64: Buffer.from(await photo.arrayBuffer()).toString("base64"), mediaType }, { userId: user.id, serials, today });
    if (!r.read) return { ok: false, mode, error: r.error };
    read = r.read;
  } else {
    const serial = selected && serials.includes(selected) ? selected : serials[0];
    read = simulateZRead(await lastOf(serial), { today, serial });
  }

  const pre = normalizeZRead(read, { serials, today, selectedSerial: selected });
  const previous = pre.isZReport ? await lastOf(pre.values.cihazSeriNo ?? selected) : null;
  const result = previous ? normalizeZRead(read, { serials, today, selectedSerial: selected, previous }) : pre;
  return { ok: result.isZReport, mode, result, error: result.isZReport ? undefined : result.warnings[0]?.text };
}
