/**
 * Omnikanal kanal satışlarının sözleşme-ay mutabakatı. Hem omnikanal ekranı hem analiz çalıştırması
 * (R50 bulgusu olarak denetim masasına ve risk skoruna girer) kullanır; bu yüzden "server-only" içermez.
 */
import { sql, type SQL } from "drizzle-orm";
import type { RentTier } from "@/db/schema";
import { contractTurnover, rentLoss } from "@/domain/rent";
import { channelPolicy, reconcileChannels, CHANNEL_INFO, type Channel, type ChannelDefinition, type ChannelPolicy, type ChannelReconciliation } from "@/domain/omnichannel";
import type { ExternalFinding } from "@/domain/analytics/types";
import type { AnyDb } from "./analysis";

const mallIn = (column: string, ids: number[]): SQL => sql`${sql.raw(column)} = any(${sql.raw(`array[${ids.map((i) => Number(i)).join(",") || "0"}]::int[]`)})`;
const rows = async <T>(db: AnyDb, query: SQL) => (await db.execute(query)) as unknown as T[];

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
export async function loadChannelMonths(tx: AnyDb, args: { mallIds: number[]; from: string; to: string; leaseId?: number }): Promise<OmniLeaseMonth[]> {
  const list = await rows<Raw>(
    tx,
    sql`select cs.lease_id, cs.unit_id, cs.tenant_id, cs.mall_id, b.name as brand, u.code as unit_code, m.name as mall, c.name as category,
               cs.month::text, cs.channel::text, cs.net::float8, cs.order_count, cs.in_declaration, cs.source, l.turnover_definition as definition,
               d.net::float8 as declared, d.refunds::float8 as refunds, d.discounts::float8 as discounts,
               lt.min_rent_monthly::float8 as min_rent, lt.tiers
        from channel_sales cs
        join leases l on l.id = cs.lease_id join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
        join units u on u.id = cs.unit_id join malls m on m.id = cs.mall_id
        left join declarations d on d.lease_id = cs.lease_id and d.period_type = 'aylik' and d.period_start = cs.month and d.is_current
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

/** R50: sözleşmeye göre ciroya dahil olduğu hâlde beyan dışında kalan kanal satışı (kesin bulgu). */
export async function omnichannelFindings(db: AnyDb, mallIds: number[], from: string, to: string) {
  const out: { unitId: number; month: string; finding: ExternalFinding }[] = [];
  if (!mallIds.length) return out;
  const tl = (v: number) => `${Math.round(v).toLocaleString("tr-TR")} TL`;
  for (const m of await loadChannelMonths(db, { mallIds, from, to })) {
    if (!(m.rec.underDeclared > 0)) continue;
    const missing = m.rec.lines.filter((l) => l.status === "eksik");
    out.push({
      unitId: m.unitId,
      month: m.month,
      finding: {
        ruleCode: "R50",
        severity: Math.min(1, Math.max(0.25, (m.rec.underDeclared / Math.max(1, m.declared ?? 1)) * 8)),
        gapAmount: m.rec.underDeclared,
        message: `Omnikanal: ${missing.map((l) => `${CHANNEL_INFO[l.channel].short} ${tl(l.net)} ${CHANNEL_INFO[l.channel].kind === "iade" ? "beyandan düşülmüş (sözleşme izin vermiyor)" : "beyana eklenmemiş"}`).join("; ")}.`,
        details: { kaynak: "omnikanal", eksik: Math.round(m.rec.underDeclared * 100) / 100, kanallar: missing.map((l) => l.channel), sozlesme: m.leaseId },
      },
    });
  }
  return out;
}
