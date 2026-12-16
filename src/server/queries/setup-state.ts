import "server-only";
import { cache } from "react";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { one } from "./common";

export type DataState = { units: number; tenants: number; leases: number; declarations: number; tenantUsers: number; analysed: boolean };

/** Yeni (pilot) ortamın veri durumu: boş ekranlarda "Başlarken" yönlendirmesi için. İstek başına bir kez çalışır. */
export const getDataState = cache(async (user: AuthUser): Promise<DataState> => {
  const r = await withScope(user.scope, (tx) =>
    one<DataState>(
      tx,
      sql`select (select count(*)::int from units) as units,
                 (select count(*)::int from tenants where org_id = ${user.orgId}) as tenants,
                 (select count(*)::int from leases) as leases,
                 (select count(*)::int from declarations where is_current) as declarations,
                 (select count(*)::int from users where org_id = ${user.orgId} and tenant_id is not null) as "tenantUsers",
                 exists (select 1 from analysis_runs where org_id = ${user.orgId} and status = 'tamamlandi') as analysed`,
    ),
  );
  return r ?? { units: 0, tenants: 0, leases: 0, declarations: 0, tenantUsers: 0, analysed: false };
});
