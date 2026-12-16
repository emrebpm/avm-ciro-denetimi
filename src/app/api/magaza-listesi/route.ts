import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { mallIn, rows } from "@/server/queries/common";
import { todayIstanbul } from "@/lib/dates";

/** Komut menüsünde (Ctrl K) mağaza adıyla doğrudan gitmek için kullanıcının kapsamındaki mağazalar. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "magaza.gor")) return Response.json([], { status: 403 });
  const today = todayIstanbul();
  const list = await withScope(user.scope, (tx) =>
    rows<{ id: number; code: string; brand: string | null; mall: string }>(
      tx,
      sql`select u.id, u.code, m.name as mall,
                 (select b.name from leases l join brands b on b.id = l.brand_id where l.unit_id = u.id order by (${today}::date between l.start_date and l.end_date) desc, l.start_date desc limit 1) as brand
          from units u join malls m on m.id = u.mall_id where ${mallIn("u.mall_id", user.mallIds)} order by m.name, u.code`,
    ),
  );
  return Response.json(list, { headers: { "Cache-Control": "private, max-age=120" } });
}
