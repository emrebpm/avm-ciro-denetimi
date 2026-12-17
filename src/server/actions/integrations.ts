"use server";

import { and, desc, eq, gte, lte } from "drizzle-orm";
import { toId } from "@/lib/utils";
import { revalidatePath } from "next/cache";
import { declarations, devices, evidence } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { insertPosEod, insertZReport } from "@/server/services/ingest";
import { addDays, addMonths, daysInMonth, monthStart, todayIstanbul } from "@/lib/dates";
import { formatTL } from "@/lib/format";

export type SimState = { ok?: boolean; error?: string; message?: string };

/**
 * Entegrasyon simülatörü: seçilen cihaz için, API ile aynı servis katmanından geçen bir Z raporu
 * veya POS gün sonu üretir. Tutar, mağazanın son aylık beyanının günlük ortalamasından ±%3 sapmayla türetilir.
 * Yalnız DEMO_MODE=true iken çalışır; ekranda da yalnız demoda görünür.
 */
export async function simulateDevice(_p: SimState, formData: FormData): Promise<SimState> {
  const user = await requirePermission("entegrasyon.yonet");
  // Yalnız demo: gerçek ortamda uydurma Z/POS kaydı, beyanı "doğrulayan" sahte belge olur ve cihazın gerçek raporunu 409'a düşürür.
  if (process.env.DEMO_MODE !== "true") return { error: "Cihaz simülatörü yalnız demo ortamında çalışır." };
  const deviceId = toId(formData.get("deviceId")) ?? 0;
  const date = String(formData.get("date") ?? addDays(todayIstanbul(), -1));
  return withScope(user.scope, async (tx) => {
    const [d] = await tx.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
    if (!d) return { error: "Cihaz bulunamadı" };
    const [m] = await tx
      .select()
      .from(declarations)
      .where(and(eq(declarations.unitId, d.unitId), eq(declarations.periodType, "aylik"), eq(declarations.isCurrent, true), lte(declarations.periodStart, monthStart(date)), gte(declarations.periodStart, addMonths(monthStart(date), -2))))
      .orderBy(desc(declarations.periodStart))
      .limit(1);
    // Aylık beyanın günlük ortalaması (fiş adedi de günlüğe bölünür)
    const days = m ? daysInMonth(m.periodStart) : 30;
    const s = m ? { net: m.net / days, vat: m.vat / days, card: m.card / days, receiptCount: Math.round(m.receiptCount / days) } : null;
    const net = s ? s.net * (0.97 + Math.random() * 0.06) : 50000 + Math.random() * 50000;
    const vatRatio = s && s.net > 0 ? s.vat / s.net : 0.1;
    const cardShare = s && s.net > 0 ? s.card / (s.net + s.vat) : 0.85;
    const ctx = { tenantId: d.tenantId, mallIds: user.mallIds, userId: user.id };
    if (d.kind === "okc") {
      const [last] = await tx.select({ zNo: evidence.zNo, cum: evidence.cumulativeTotal }).from(evidence).where(eq(evidence.deviceId, d.id)).orderBy(desc(evidence.zNo)).limit(1);
      const gross = net * (1 + vatRatio);
      const r = await insertZReport(
        tx,
        ctx,
        {
          cihazSeriNo: d.serialNo,
          isGunu: date,
          zNo: (last?.zNo ?? 1000) + 1,
          kumulatifToplam: Math.round(((last?.cum ?? 1e7) + gross) * 100) / 100,
          kdvHaricToplam: Math.round(net * 100) / 100,
          kdvToplam: Math.round(net * vatRatio * 100) / 100,
          kartToplam: Math.round(gross * cardShare * 100) / 100,
          nakitToplam: Math.round(gross * (1 - cardShare) * 100) / 100,
          digerToplam: 0,
          fisAdedi: s?.receiptCount ?? 100,
          iptalAdedi: 0,
          iadeToplam: 0,
          formatSurumu: "sim-1",
        },
        "api",
      );
      if (!r.ok) return { error: r.error };
      await audit(tx, user, { action: "entegrasyon.simulasyon", entity: "evidence", entityId: r.id, mallId: d.mallId, after: { cihaz: d.serialNo, tur: "z_raporu", date } });
      return { ok: true, message: `Z raporu alındı: ${d.serialNo}, ${date}, KDV hariç ${formatTL(net)}${s ? ` (aylık beyanın günlük ortalaması ${formatTL(s.net)})` : ""}.` };
    }
    const r = await insertPosEod(tx, ctx, { terminalId: d.terminalId ?? d.serialNo, isGunu: date, kartToplam: Math.round(net * (1 + vatRatio) * cardShare * 100) / 100, islemAdedi: Math.round((s?.receiptCount ?? 100) * 0.8), iadeToplam: 0 }, "api");
    if (!r.ok) return { error: r.error };
    await audit(tx, user, { action: "entegrasyon.simulasyon", entity: "evidence", entityId: r.id, mallId: d.mallId, after: { terminal: d.terminalId, tur: "pos_gun_sonu", date } });
    return { ok: true, message: `POS gün sonu alındı: ${d.terminalId}, ${date}.` };
  }).finally(() => revalidatePath("/entegrasyonlar"));
}
