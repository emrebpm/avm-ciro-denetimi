import "server-only";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import type { Tx } from "@/db/scoped";
import { users } from "@/db/schema";
import { mallIn, rows } from "@/server/queries/common";
import { inviteStatus, normalizeEmail, type InviteStatus } from "@/domain/tenant-invite";
import { issueToken } from "./user-tokens";

export type InviteCandidate = {
  tenantId: number;
  name: string;
  email: string | null;
  mallIds: number[];
  malls: string;
  units: number;
  userId: number | null;
  status: InviteStatus;
  inviteExpires: string | null;
};

/**
 * Yöneticinin AVM'lerinde sözleşmesi süren (ya da son 90 günde biten) kiracılar ve davet durumları. E-posta Excel'in
 * Kiracılar sayfasından (tenants.contact_email) gelir.
 */
export async function inviteCandidates(tx: Tx, p: { orgId: number; mallIds: number[]; tenantIds?: number[] }): Promise<InviteCandidate[]> {
  const list = await rows<{
    tenant_id: number; name: string; email: string | null; mall_ids: number[]; malls: string; units: number;
    user_id: number | null; user_org: number | null; user_tenant: number | null; user_active: boolean | null; last_login_at: Date | null; must_change: boolean | null;
    invite_expires: Date | null; other_active: boolean;
  }>(
    tx,
    sql`with lt as (
          select l.tenant_id, array_agg(distinct l.mall_id order by l.mall_id) as mall_ids, count(distinct l.unit_id)::int as units
          from leases l
          where ${mallIn("l.mall_id", p.mallIds)} and l.end_date >= current_date - 90 and l.start_date <= current_date + 60
          group by l.tenant_id)
        select t.id as tenant_id, t.legal_name as name, nullif(lower(trim(t.contact_email)), '') as email, lt.mall_ids, lt.units,
          (select string_agg(m.name, ', ' order by m.name) from malls m where m.id = any(lt.mall_ids)) as malls,
          u.id as user_id, u.org_id as user_org, u.tenant_id as user_tenant, u.is_active as user_active, u.last_login_at, u.must_change_password as must_change,
          (select max(k.expires_at) from user_tokens k where k.user_id = u.id and k.kind = 'davet' and k.used_at is null and k.revoked_at is null and k.expires_at > now()) as invite_expires,
          exists (select 1 from users o where o.tenant_id = t.id and o.org_id = t.org_id and o.is_active and o.last_login_at is not null
                    and o.email <> coalesce(lower(trim(t.contact_email)), '')) as other_active
        from lt join tenants t on t.id = lt.tenant_id and t.org_id = ${p.orgId}
        left join users u on lower(u.email) = lower(trim(t.contact_email))
        ${p.tenantIds ? sql`where ${mallIn("t.id", p.tenantIds)}` : sql``}
        order by t.legal_name`,
  );
  return list.map((r) => ({
    tenantId: r.tenant_id,
    name: r.name,
    email: normalizeEmail(r.email),
    mallIds: r.mall_ids,
    malls: r.malls ?? "",
    units: r.units,
    userId: r.user_id,
    inviteExpires: r.invite_expires ? new Date(r.invite_expires).toISOString() : null,
    status: inviteStatus({
      orgId: p.orgId,
      tenantId: r.tenant_id,
      email: normalizeEmail(r.email),
      user: r.user_id ? { orgId: r.user_org!, tenantId: r.user_tenant, active: !!r.user_active, lastLoginAt: r.last_login_at, mustChangePassword: !!r.must_change } : null,
      invitePending: !!r.invite_expires,
      otherActiveUser: r.other_active,
    }),
  }));
}

export type IssuedInvite = { tenantId: number; tenant: string; email: string; malls: string; token: string; expiresAt: Date; userId: number; created: boolean };

/**
 * Seçilen adaylara hesap açar (yoksa; kiracı merkez rolü, yöneticinin AVM'leriyle sınırlı, kimsenin bilmediği şifreyle
 * ve "ilk girişte şifre belirle" işaretiyle) ve 14 günlük davet bağlantısı üretir. Bağlantının kendisi yalnız dönüşte.
 */
export async function issueInvites(tx: Tx, p: { orgId: number; adminId: number; candidates: InviteCandidate[] }): Promise<IssuedInvite[]> {
  const out: IssuedInvite[] = [];
  // Hesap davetle açılır; bu şifreyi kimse bilmez (tek özet yeter: düz metni hiçbir yerde durmaz).
  const unusable = await bcrypt.hash(randomBytes(24).toString("base64url"), 10);
  for (const c of p.candidates) {
    if (!c.email) continue;
    let userId = c.userId;
    let created = false;
    if (!userId) {
      const [u] = await tx
        .insert(users)
        .values({ orgId: p.orgId, email: c.email, name: c.name, title: "Kiracı yetkilisi", role: "kiraci_merkez", tenantId: c.tenantId, mallIds: c.mallIds, passwordHash: unusable, mustChangePassword: true })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });
      if (!u) continue;
      userId = u.id;
      created = true;
    }
    const { token, expiresAt } = await issueToken(tx, { orgId: p.orgId, userId, kind: "davet", createdBy: p.adminId });
    out.push({ tenantId: c.tenantId, tenant: c.name, email: c.email, malls: c.malls, token, expiresAt, userId, created });
  }
  return out;
}
