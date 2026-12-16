import "server-only";
import { sql } from "drizzle-orm";
import { withScope, type Tx } from "@/db/scoped";
import type { RentTier } from "@/db/schema";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, monthEnd, monthStart, todayIstanbul } from "@/lib/dates";
import { contractTurnover, rentLoss } from "@/domain/rent";
import { channelPolicy, explicitChannels, reconcileChannels, type Channel, type ChannelDefinition, type ChannelPolicy, type ChannelReconciliation } from "@/domain/omnichannel";
import { mallIn, one, rows } from "./common";

export type OmniLeaseMonth = {
  leaseId: number;
  unitId: number;
  tenantId: number;
  mallId: number;
  brand: string;
  unitCode: string;
  mall: string;
  category: string;
  month: string;
  declared: number | null;
  baseTurnover: number | null;
  policy: ChannelPolicy;
  rec: ChannelReconciliation;
  /** Eksik beyanın ek kira etkisi (sözleşmenin o ayki asgari kira ve kademeleriyle). */
  rentEffect: number;
  /** Fazla beyanın kira etkisi (kiracı lehine). */
  rentCredit: number;
};

type Raw = {
  lease_id: number;
  unit_id: number;
  tenant_id: number;
  mall_id: number;
  brand: string;
  unit_code: string;
  mall: string;
  category: string;
  month: string;
  channel: Channel;
  net: number;
  order_count: number;
  in_declaration: boolean;
  source: string;
  definition: ChannelDefinition;
  declared: number | null;
  refunds: number | null;
  discounts: number | null;
  min_rent: number | null;
  tiers: RentTier[] | null;
};

/** Kanal satırlarını sözleşme-ay başına toplar ve sözleşme tanımına göre ayrıştırır. */
export async function loadChannelMonths(tx: Tx, args: { mallIds: number[]; from: string; to: string; leaseId?: number }): Promise<OmniLeaseMonth[]> {
  const list = await rows<Raw>(
    tx,
    sql`select cs.lease_id, cs.unit_id, cs.tenant_id, cs.mall_id, b.name as brand, u.code as unit_code, m.name as mall, c.name as category,
               cs.month::text, cs.channel::text, cs.net::float8, cs.order_count, cs.in_declaration, cs.source, l.turnover_definition as definition,
               d.net::float8 as declared, d.refunds::float8 as refunds, d.discounts::float8 as discounts,
               lt.min_rent_monthly::float8 as min_rent, lt.tiers
        from channel_sales cs
        join leases l on l.id = cs.lease_id join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
        join units u on u.id = cs.unit_id join malls m on m.id = cs.mall_id
        left join declarations d on d.unit_id = cs.unit_id and d.period_type = 'aylik' and d.period_start = cs.month and d.is_current
        left join lateral (
          select min_rent_monthly, tiers from lease_terms t
          where t.lease_id = cs.lease_id and t.valid_from <= (cs.month + interval '1 month - 1 day')::date and (t.valid_to is null or t.valid_to >= cs.month)
          order by t.valid_from desc limit 1
        ) lt on true
        where ${mallIn("cs.mall_id", args.mallIds)} and cs.month between ${args.from} and ${args.to}
          ${args.leaseId ? sql`and cs.lease_id = ${args.leaseId}` : sql``}
        order by cs.month, m.id, u.code, cs.channel`,
  );
  const groups = new Map<string, Raw[]>();
  for (const r of list) groups.set(`${r.lease_id}|${r.month}`, [...(groups.get(`${r.lease_id}|${r.month}`) ?? []), r]);
  return [...groups.values()].map((g) => {
    const h = g[0];
    const policy = channelPolicy(h.definition);
    const rec = reconcileChannels(
      g.map((r) => ({ channel: r.channel, net: r.net, orderCount: r.order_count, inDeclaration: r.in_declaration, source: r.source })),
      policy,
    );
    const base = h.declared != null ? contractTurnover({ net: h.declared, refunds: h.refunds ?? 0, discounts: h.discounts ?? 0 }, h.definition) : null;
    const terms = h.min_rent != null && h.tiers ? { min: h.min_rent, tiers: h.tiers } : null;
    const rentEffect = base != null && terms ? rentLoss(base, rec.underDeclared, terms.min, terms.tiers) : 0;
    const rentCredit = base != null && terms && rec.overDeclared > 0 ? rentLoss(Math.max(0, base - rec.overDeclared), rec.overDeclared, terms.min, terms.tiers) : 0;
    return {
      leaseId: h.lease_id,
      unitId: h.unit_id,
      tenantId: h.tenant_id,
      mallId: h.mall_id,
      brand: h.brand,
      unitCode: h.unit_code,
      mall: h.mall,
      category: h.category,
      month: h.month,
      declared: h.declared,
      baseTurnover: base,
      policy,
      rec,
      rentEffect,
      rentCredit,
    };
  });
}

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
