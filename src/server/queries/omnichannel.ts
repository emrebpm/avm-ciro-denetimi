import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, monthEnd, monthStart, todayIstanbul } from "@/lib/dates";
import { channelPolicy, explicitChannels, type ChannelDefinition } from "@/domain/omnichannel";
import { mallIn, one, rows } from "./common";

import { loadChannelMonths, type OmniLeaseMonth } from "@/server/services/omnichannel";

export { loadChannelMonths, type OmniLeaseMonth };

/** Omnikanal genel görünüm: seçili ay ve son 12 ayın özeti. */
export async function getOmnichannelOverview(user: AuthUser, mallIds: number[], month?: string) {
  return withScope(user.scope, async (tx) => {
    const months = (await rows<{ month: string }>(tx, sql`select distinct month::text from channel_sales where ${mallIn("mall_id", mallIds)} order by 1 desc`)).map((r) => r.month);
    const selected = month && months.includes(month) ? month : (months[0] ?? monthStart(addMonths(todayIstanbul(), -1)));
    const from12 = addMonths(selected, -11);
    const all = await loadChannelMonths(tx, { mallIds, from: from12, to: selected });
    const current = all.filter((r) => r.month === selected);
    const byLease = new Map<number, { under: number; rent: number; months: number }>();
    for (const r of all) {
      const a = byLease.get(r.leaseId) ?? { under: 0, rent: 0, months: 0 };
      a.under += r.rec.underDeclared;
      a.rent += r.rentEffect;
      if (r.rec.underDeclared > 0) a.months++;
      byLease.set(r.leaseId, a);
    }
    return { months, selected, current, year: byLease, from12 };
  });
}

/** Tek sözleşmenin kanal dökümü (son 12 ay), kanal politikası ve açık vaka. */
export async function getOmnichannelLease(user: AuthUser, leaseId: number) {
  return withScope(user.scope, async (tx) => {
    const lease = await one<{ id: number; unit_id: number; mall_id: number; brand: string; tenant: string; unit_code: string; mall: string; category: string; contract_no: string; definition: ChannelDefinition }>(
      tx,
      sql`select l.id, l.unit_id, l.mall_id, b.name as brand, t.legal_name as tenant, u.code as unit_code, m.name as mall, c.name as category, l.contract_no, l.turnover_definition as definition
          from leases l join brands b on b.id = l.brand_id join categories c on c.id = b.category_id join tenants t on t.id = l.tenant_id
          join units u on u.id = l.unit_id join malls m on m.id = l.mall_id where l.id = ${leaseId}`,
    );
    if (!lease) return null;
    const last = monthStart(addMonths(todayIstanbul(), -1));
    const months = await loadChannelMonths(tx, { mallIds: [lease.mall_id], from: addMonths(last, -11), to: monthEnd(last), leaseId });
    return { lease, policy: channelPolicy(lease.definition), defaults: channelPolicy({ ...lease.definition, kanallar: undefined }), explicit: explicitChannels(lease.definition), months };
  });
}
