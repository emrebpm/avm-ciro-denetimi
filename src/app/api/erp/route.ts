import type { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { getAccruals, type AccrualKind } from "@/server/queries/rent";
import { one, rows as q } from "@/server/queries/common";
import { buildErpCsv } from "@/server/services/erp";

/**
 * ERP dosyası (CSV, noktalı virgül ayraçlı, UTF-8 BOM). Yalnız okur.
 *   ?parti=ERP-...  hazırlanmış partinin saklanan dosyası: her indirmede aynı baytlar (SHA-256 başlıkta)
 *   ?ref=ERP-...    parti kaydı olmayan eski aktarımlar: kayıtlardan yeniden üretilir (özgün bayt saklanmamıştı)
 * Parti, Ciro kirası ekranındaki "ERP dosyasını hazırla" ile oluşur (src/server/actions/rent.ts).
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "kira.onayla")) return new Response("Yetkisiz", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const parti = sp.get("parti");
  if (parti) {
    const b = await withScope(user.scope, (tx) => one<{ ref: string; content: string; sha256: string }>(tx, sql`select ref, content, sha256 from erp_batches where ref = ${parti}`));
    if (!b) return new Response("Parti bulunamadı ya da yetkiniz yok", { status: 404 });
    return new Response(b.content, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${b.ref}.csv"`, "Cache-Control": "no-store", "X-Content-SHA256": b.sha256 },
    });
  }
  const ref = sp.get("ref");
  if (!ref) return new Response("Önce Ciro kirası ekranında ERP partisi hazırlayın", { status: 400 });
  const refRows = await withScope(user.scope, (tx) => q<{ id: number; kind: string; mall_id: number }>(tx, sql`select id, kind::text, mall_id from accruals where erp_ref = ${ref}`));
  if (!refRows.length) return new Response("Bu aktarım numarası bulunamadı", { status: 404 });
  const kind = refRows[0].kind as AccrualKind;
  // Eski aktarımın kapsamı ekrandaki AVM seçimine değil, kayıtların kendi AVM'lerine göre belirlenir.
  const mallIds = [...new Set(refRows.map((r) => r.mall_id))].filter((m) => user.mallIds.includes(m));
  const list = (await getAccruals(user, mallIds, kind, undefined, { allMonths: true, ids: refRows.map((r) => r.id) })).list;
  if (!list.length) return new Response("Bu aktarım numarası bulunamadı", { status: 404 });
  const docDate = list.map((a) => a.approved_at).filter(Boolean).map((d) => String(d).slice(0, 10)).sort().at(-1) ?? list[0].period_end;
  const body = buildErpCsv(list, docDate, ref);
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="erp-${ref}.csv"`, "Cache-Control": "no-store" },
  });
}
