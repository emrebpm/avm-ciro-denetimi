import type { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { rows } from "@/server/queries/common";
import { audit } from "@/server/audit";

/** Denetim izi CSV dışa aktarımı (dışa aktarma işlemi de denetim izine yazılır). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "denetim_izi.gor")) return new Response("Yetkisiz", { status: 403 });
  const action = req.nextUrl.searchParams.get("islem");
  const list = await withScope(user.scope, async (tx) => {
    const r = await rows<Record<string, unknown>>(
      tx,
      sql`select id, at, user_email, role, ip, mall_id, action, entity, entity_id, before, after, reason, prev_hash, hash
          from audit_log where org_id = ${user.orgId} ${action ? sql`and action like ${action + "%"}` : sql``} order by id`,
    );
    await audit(tx, user, { action: "denetim_izi.disa_aktar", entity: "audit_log", after: { adet: r.length, filtre: action } });
    return r;
  });
  const cols = ["id", "at", "user_email", "role", "ip", "mall_id", "action", "entity", "entity_id", "before", "after", "reason", "prev_hash", "hash"];
  const esc = (v: unknown) => {
    if (v == null) return "";
    const s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = "﻿" + [cols.join(";"), ...list.map((r) => cols.map((c) => esc(r[c])).join(";"))].join("\r\n");
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="denetim-izi.csv"`, "Cache-Control": "no-store" } });
}
