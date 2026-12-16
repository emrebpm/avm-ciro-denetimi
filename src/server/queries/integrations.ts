import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { mallIn, rows } from "./common";
import { todayIstanbul } from "@/lib/dates";

export async function getIntegrations(user: AuthUser, mallIds: number[], tenantId?: number | null) {
  return withScope(user.scope, async (tx) => {
    const tenantCond = tenantId ? sql`and k.tenant_id = ${tenantId}` : sql``;
    const keys = await rows<{ id: number; name: string; key_prefix: string; scopes: string[]; tenant: string; mall: string; created_at: Date; last_used_at: Date | null; revoked_at: Date | null }>(
      tx,
      sql`select k.id, k.name, k.key_prefix, k.scopes, t.legal_name as tenant, m.name as mall, k.created_at, k.last_used_at, k.revoked_at
          from api_keys k join tenants t on t.id = k.tenant_id join malls m on m.id = k.mall_id
          where k.org_id = ${user.orgId} and ${mallIn("k.mall_id", mallIds)} ${tenantCond} order by k.revoked_at nulls first, k.created_at desc`,
    );
    const raw = await rows<{ id: number; source: string; tenant: string; received_at: Date; payload_hash: string; summary: string | null }>(
      tx,
      sql`select r.id, r.source::text, t.legal_name as tenant, r.received_at, r.payload_hash,
                 coalesce(r.payload->>'cihazSeriNo', r.payload->>'terminalId', r.payload->>'birimKodu', r.payload->>'dosya') || ' · ' || coalesce(r.payload->>'isGunu', r.payload->>'donem', '') as summary
          from raw_records r join tenants t on t.id = r.tenant_id where ${mallIn("r.mall_id", mallIds)} ${tenantId ? sql`and r.tenant_id = ${tenantId}` : sql``}
          order by r.id desc limit 25`,
    );
    const devicesList = tenantId
      ? []
      : await rows<{ id: number; kind: string; serial_no: string; terminal_id: string | null; brand: string; unit_code: string }>(
          tx,
          sql`select d.id, d.kind::text, d.serial_no, d.terminal_id, b.name as brand, u.code as unit_code
              from devices d join units u on u.id = d.unit_id join leases l on l.unit_id = u.id and ${todayIstanbul()}::date between l.start_date and l.end_date join brands b on b.id = l.brand_id
              where d.active and ${mallIn("d.mall_id", mallIds)} order by b.name, d.kind`,
        );
    const tenants = tenantId
      ? []
      : await rows<{ id: number; name: string }>(tx, sql`select distinct t.id, t.legal_name as name from tenants t join leases l on l.tenant_id = t.id where ${mallIn("l.mall_id", mallIds)} order by 2`);
    const stats = await rows<{ source: string; n: number }>(
      tx,
      sql`select source::text, count(*)::int as n from evidence where created_at > now() - interval '30 days' and ${mallIn("mall_id", mallIds)} group by 1`,
    );
    return { keys, raw, devices: devicesList, tenants, stats };
  });
}
