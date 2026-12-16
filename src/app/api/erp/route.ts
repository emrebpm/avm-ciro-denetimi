import type { NextRequest } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { accruals } from "@/db/schema";
import { getSelectedMallIds } from "@/server/context";
import { getAccruals } from "@/server/queries/rent";
import { audit } from "@/server/audit";

/**
 * ERP aktarım dosyası (CSV, noktalı virgül ayraçlı, UTF-8 BOM): onaylı tahakkukları içerir ve
 * dosya alındığında kayıtları "aktarıldı" olarak işaretler. Muhasebe kodları sözleşme numarasıyla eşleşir.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "kira.onayla")) return new Response("Yetkisiz", { status: 403 });
  const kind = (["aylik", "yil_sonu", "denetim_farki"].includes(req.nextUrl.searchParams.get("tur") ?? "") ? req.nextUrl.searchParams.get("tur") : "aylik") as "aylik" | "yil_sonu" | "denetim_farki";
  const month = req.nextUrl.searchParams.get("ay") ?? undefined;
  const { ids } = await getSelectedMallIds(user);
  const { list } = await getAccruals(user, ids, kind, month);
  const rows = list.filter((a) => a.status === "onaylandi");
  const header = ["belge_tarihi", "donem_bas", "donem_bit", "sozlesme_no", "vkn", "unvan", "avm", "birim", "tur", "matrah_ciro", "asgari_kira", "ciro_kirasi", "odenecek_kira", "ek_ciro_kirasi", "daha_once_faturalanan", "faturalanacak"];
  const fmt = (n: number) => n.toFixed(2).replace(".", ",");
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const today = new Date().toISOString().slice(0, 10);
  const lines = rows.map((a) =>
    [today, a.period_start, a.period_end, a.contract_no, a.tax_no, a.tenant, a.mall, a.unit_code, a.kind, fmt(a.turnover), fmt(a.min_rent), fmt(a.turnover_rent), fmt(a.payable_rent), fmt(a.additional_rent), fmt(a.already_invoiced), fmt(Math.max(0, a.additional_rent - a.already_invoiced))]
      .map((v) => esc(String(v)))
      .join(";"),
  );
  if (rows.length) {
    await withScope(user.scope, async (tx) => {
      const ref = `ERP-${today.replaceAll("-", "")}-${Date.now().toString(36).toUpperCase()}`;
      await tx.update(accruals).set({ status: "aktarildi", exportedAt: new Date(), erpRef: ref }).where(and(eq(accruals.status, "onaylandi"), inArray(accruals.id, rows.map((r) => r.id))));
      await audit(tx, user, { action: "tahakkuk.erp_aktar", entity: "accruals", entityId: ref, after: { adet: rows.length, tur: kind, ay: month ?? null } });
    });
  }
  const body = "﻿" + [header.join(";"), ...lines].join("\r\n");
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="erp-ciro-kirasi-${kind}-${month ?? "tum"}.csv"`, "Cache-Control": "no-store" },
  });
}
