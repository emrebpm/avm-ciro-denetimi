import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { RentTier } from "@/db/schema";
import { rows } from "@/server/queries/common";
import { getPortalSummary, getTenantRequests } from "@/server/queries/portal";

export type TenantTerms = { lease_id: number; min_rent: number; tiers: RentTier[]; valid_from: string };

/**
 * Kiracı beyan asistanının verisi: portal özeti, açık belge talepleri, bekleyen düzeltmeler ve geçerli kira koşulları.
 * Hepsi kiracının kendi RLS kapsamında okunur; hiçbir rakam yapay zekâ hizmetine gönderilmez.
 */
export async function getTenantAssistant(user: AuthUser) {
  const [summary, requests] = await Promise.all([getPortalSummary(user), getTenantRequests(user)]);
  const leaseIds = [...new Set(summary.units.map((u) => u.lease_id))];
  const period = summary.rent[0]?.period_start ?? summary.lastMonth;
  const extra = await withScope(user.scope, async (tx) => {
    const terms = leaseIds.length
      ? await rows<TenantTerms>(
          tx,
          sql`select distinct on (t.lease_id) t.lease_id, t.min_rent_monthly::float8 as min_rent, t.tiers, t.valid_from::text
              from lease_terms t
              where t.lease_id in (${sql.join(leaseIds.map((id) => sql`${id}`), sql`, `)}) and t.valid_from <= ${period} and (t.valid_to is null or t.valid_to >= ${period})
              order by t.lease_id, t.valid_from desc`,
        )
      : [];
    const corrections = await rows<{ id: number; unit_code: string; period_type: string; period_start: string; requested_at: string }>(
      tx,
      sql`select c.id, u.code as unit_code, d.period_type::text, c.period_start::text, c.requested_at::text
          from correction_requests c join declarations d on d.id = c.declaration_id join units u on u.id = c.unit_id
          where c.status = 'beklemede' order by c.requested_at desc limit 20`,
    );
    return { terms, corrections };
  });
  return {
    ...summary,
    openRequests: requests.filter((r) => r.status === "beklemede" || r.status === "kismen"),
    terms: new Map(extra.terms.map((t) => [t.lease_id, t])),
    corrections: extra.corrections,
  };
}

export type TenantAssistantData = Awaited<ReturnType<typeof getTenantAssistant>>;
