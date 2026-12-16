import type { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { getSelectedMallIds } from "@/server/context";
import { getAccruals, type AccrualRow } from "@/server/queries/rent";
import { rows as q } from "@/server/queries/common";

/**
 * ERP aktarım dosyası (CSV, noktalı virgül ayraçlı, UTF-8 BOM). Yalnız okur, kaydın durumunu değiştirmez.
 *   ?tur=aylik&ay=2026-11-01  onaylı ve henüz aktarılmamış tahakkuklar
 *   ?ref=ERP-...              daha önce aktarılmış bir partinin dosyası (yeniden indirme)
 * "ERP'ye aktarıldı" durumu, kullanıcı dosyanın ERP'ye yüklendiğini onaylayınca yazılır (markExported).
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "kira.onayla")) return new Response("Yetkisiz", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const ref = sp.get("ref");
  const kind = (["aylik", "yil_sonu", "denetim_farki"].includes(sp.get("tur") ?? "") ? sp.get("tur") : "aylik") as "aylik" | "yil_sonu" | "denetim_farki";
  const month = sp.get("ay") ?? undefined;
  const { ids } = await getSelectedMallIds(user);

  let list: AccrualRow[];
  if (ref) {
    const refIds = await withScope(user.scope, (tx) => q<{ id: number; kind: string }>(tx, sql`select id, kind::text from accruals where erp_ref = ${ref}`));
    if (!refIds.length) return new Response("Bu aktarım numarası bulunamadı", { status: 404 });
    const k = refIds[0].kind as typeof kind;
    const all = (await getAccruals(user, ids, k, undefined, { allMonths: true })).list;
    const set = new Set(refIds.map((r) => r.id));
    list = all.filter((a) => set.has(a.id));
  } else {
    list = (await getAccruals(user, ids, kind, month)).list.filter((a) => a.status === "onaylandi");
  }
  if (!list.length) return new Response("Aktarılacak onaylı tahakkuk yok", { status: 404 });

  const header = ["belge_tarihi", "donem_bas", "donem_bit", "sozlesme_no", "vkn", "unvan", "avm", "birim", "tur", "matrah_ciro", "asgari_kira", "ciro_kirasi", "odenecek_kira", "ek_ciro_kirasi", "daha_once_faturalanan", "faturalanacak", "gec_beyan_gun", "gec_beyan_cezasi", "aktarim_no"];
  const fmt = (n: number) => n.toFixed(2).replace(".", ",");
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const lines = list.map((a) =>
    [today, a.period_start, a.period_end, a.contract_no, a.tax_no, a.tenant, a.mall, a.unit_code, a.kind, fmt(a.turnover), fmt(a.min_rent), fmt(a.turnover_rent), fmt(a.payable_rent), fmt(a.additional_rent), fmt(a.already_invoiced), fmt(Math.max(0, a.additional_rent - a.already_invoiced)), a.penalty?.daysLate ?? 0, fmt(a.penalty?.amount ?? 0), a.erp_ref ?? ""]
      .map((v) => esc(String(v)))
      .join(";"),
  );
  const body = "﻿" + [header.join(";"), ...lines].join("\r\n");
  const name = ref ? `erp-${ref}.csv` : `erp-ciro-kirasi-${kind}-${month ?? "tum"}.csv`;
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
