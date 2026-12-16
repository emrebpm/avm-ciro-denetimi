"use server";

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { calendarEvents, externalSeries } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const SERIES_NAMES: Record<string, string> = {
  ayd_m2_ciro_genel: "AYD m² başına aylık ciro (Türkiye)",
  ayd_m2_ciro_istanbul: "AYD m² başına aylık ciro (İstanbul)",
  ayd_m2_ciro_anadolu: "AYD m² başına aylık ciro (Anadolu)",
  tufe_genel: "TÜFE (genel)",
  tufe_giyim: "TÜFE giyim ve ayakkabı",
  tufe_lokanta: "TÜFE lokanta ve oteller",
  tufe_gida: "TÜFE gıda ve alkolsüz içecekler",
  tufe_ev: "TÜFE ev eşyası",
  tufe_eglence: "TÜFE eğlence ve kültür",
};

const seriesSchema = z.object({
  code: z.enum(Object.keys(SERIES_NAMES) as [string, ...string[]]),
  period: z.string().regex(/^\d{4}-\d{2}$/, "Dönem seçin"),
  value: z.coerce.number().positive("Değer pozitif olmalı"),
  source: z.string().trim().min(3, "Kaynak yazın").max(200),
});

/** Aylık endeks girişi (AYD, TÜFE). Aynı dönem varsa güncellenir; eski değer denetim izine yazılır. */
export async function upsertSeries(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("dis_veri.yonet");
  const parsed = seriesSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { code, period, value, source } = parsed.data;
  const p = `${period}-01`;
  await withScope(user.scope, async (tx) => {
    const before = await tx.execute(sql`select value from external_series where code = ${code} and period = ${p}`);
    await tx
      .insert(externalSeries)
      .values({ code, name: SERIES_NAMES[code], period: p, value, source, publishedAt: new Date().toISOString().slice(0, 10), enteredBy: user.id })
      .onConflictDoUpdate({ target: [externalSeries.code, externalSeries.period], set: { value, source, enteredBy: user.id } });
    await audit(tx, user, { action: "dis_veri.endeks", entity: "external_series", entityId: `${code}:${period}`, before: before[0] ?? null, after: { value, source } });
  });
  revalidatePath("/veri-kaynaklari");
  return { ok: true, message: "Endeks değeri kaydedildi. Sonraki analizde kullanılır." };
}

const eventSchema = z.object({
  mallId: z.string(),
  kind: z.enum(["kampanya", "avm_etkinligi", "resmi_tatil", "okul_tatili"]),
  name: z.string().trim().min(3, "Ad yazın").max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Başlangıç tarihi seçin"),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Bitiş tarihi seçin"),
});

export async function addCalendarEvent(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("dis_veri.yonet");
  const parsed = eventSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { mallId, kind, name, startDate, endDate } = parsed.data;
  if (endDate < startDate) return { error: "Bitiş, başlangıçtan önce olamaz" };
  const mid = mallId === "" ? null : Number(mallId);
  if (mid !== null && !user.mallIds.includes(mid)) return { error: "AVM yetkisi yok" };
  await withScope(user.scope, async (tx) => {
    const [e] = await tx.insert(calendarEvents).values({ mallId: mid, kind, name, startDate, endDate, createdBy: user.id }).returning({ id: calendarEvents.id });
    await audit(tx, user, { action: "dis_veri.takvim", entity: "calendar_events", entityId: e.id, mallId: mid, after: { kind, name, startDate, endDate } });
  });
  revalidatePath("/veri-kaynaklari");
  return { ok: true, message: "Takvim olayı eklendi." };
}
