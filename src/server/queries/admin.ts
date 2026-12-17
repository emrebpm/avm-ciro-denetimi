import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { latestRun, mallIn, one, rows } from "./common";

export async function getRules(user: AuthUser) {
  return withScope(user.scope, async (tx) => {
    const list = await rows<{ code: string; name: string; description: string; data_sources: string; certainty: "kesin" | "guclu" | "zayif"; action: string; phase: string; enabled: boolean; weight: number; params: Record<string, number>; param_labels: Record<string, string>; version: number; updated_at: Date; updated_by: string | null }>(
      tx,
      sql`select r.code, r.name, r.description, r.data_sources, r.certainty::text as certainty, r.action, r.phase, r.enabled, r.weight, r.params, r.param_labels, r.version, r.updated_at, u.name as updated_by
          from rules r left join users u on u.id = r.updated_by order by r.phase desc, r.code`,
    );
    const run = await latestRun(tx, user.orgId);
    const counts = run
      ? await rows<{ rule_code: string; n: number; units: number }>(
          tx,
          sql`select rule_code, count(*) filter (where not suppressed)::int as n, count(distinct unit_id) filter (where not suppressed)::int as units from findings where run_id = ${run.id} group by 1`,
        )
      : [];
    return { list, run, counts: new Map(counts.map((c) => [c.rule_code, c])) };
  });
}

export async function getModelValidation(user: AuthUser) {
  return withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    const runs = await rows<{ id: number; model_version: string; status: string; from_month: string; to_month: string; stats: Record<string, number>; started_at: Date; finished_at: Date | null; by: string | null }>(
      tx,
      sql`select r.id, r.model_version, r.status, r.from_month::text, r.to_month::text, r.stats, r.started_at, r.finished_at, u.name as by
          from analysis_runs r left join users u on u.id = r.triggered_by order by r.id desc limit 10`,
    );
    const byMonth = run
      ? await rows<{ month: string; n: number; mape: number; coverage: number; peer: number; traffic: number; regression: number }>(
          tx,
          sql`select f.month::text, count(*)::int as n,
                     avg(abs(f.declared - f.expected) / nullif(f.declared,0))::float8 as mape,
                     avg(case when f.declared between f.lower and f.upper then 1 else 0 end)::float8 as coverage,
                     avg((f.weights->>'peer')::float8)::float8 as peer, avg((f.weights->>'traffic')::float8)::float8 as traffic, avg((f.weights->>'regression')::float8)::float8 as regression
              from forecasts_monthly f
              where f.run_id = ${run.id} and not f.cold_start and f.declared > 0
                and not exists (select 1 from findings x where x.run_id = f.run_id and x.unit_id = f.unit_id and x.month = f.month and x.certainty in ('kesin','guclu') and not x.suppressed)
              group by 1 order by 1`,
        )
      : [];
    const byCategory = run
      ? await rows<{ category: string; mape: number; n: number }>(
          tx,
          sql`select c.name as category, avg(abs(f.declared - f.expected) / nullif(f.declared,0))::float8 as mape, count(*)::int as n
              from forecasts_monthly f join leases l on l.id = f.lease_id join brands b on b.id = l.brand_id join categories c on c.id = b.category_id
              where f.run_id = ${run.id} and not f.cold_start and f.declared > 0
                and not exists (select 1 from findings x where x.run_id = f.run_id and x.unit_id = f.unit_id and x.month = f.month and x.certainty in ('kesin','guclu') and not x.suppressed)
              group by 1 order by 2`,
        )
      : [];
    const caseHit = await one<{ decided: number; verified: number }>(
      tx,
      sql`select count(*) filter (where decision is not null)::int as decided, count(*) filter (where decision in ('dogrulandi','kismen_dogrulandi'))::int as verified from cases`,
    );
    return { run, runs, byMonth, byCategory, caseHit };
  });
}

export async function getUsers(user: AuthUser) {
  return withScope(user.scope, async (tx) => {
    const list = await rows<{ id: number; name: string; email: string; title: string | null; role: string; tenant_id: number | null; tenant: string | null; mall_ids: number[] | null; unit_ids: number[] | null; is_active: boolean; last_login_at: Date | null; mfa_enabled: boolean; must_change_password: boolean; invite_expires: Date | null }>(
      tx,
      sql`select u.id, u.name, u.email, u.title, u.role::text, u.tenant_id, t.legal_name as tenant, u.mall_ids, u.unit_ids, u.is_active, u.last_login_at, u.mfa_enabled, u.must_change_password,
            (select max(k.expires_at) from user_tokens k where k.user_id = u.id and k.kind = 'davet' and k.used_at is null and k.revoked_at is null and k.expires_at > now()) as invite_expires
          from users u left join tenants t on t.id = u.tenant_id where u.org_id = ${user.orgId} order by u.is_active desc, u.role, u.name`,
    );
    const tenants = await rows<{ id: number; name: string }>(tx, sql`select id, legal_name as name from tenants where org_id = ${user.orgId} order by 2`);
    // Mağaza ataması için: kiracının yetkili AVM'lerdeki güncel sözleşmeli birimleri.
    const units = await rows<{ id: number; tenant_id: number; label: string }>(
      tx,
      sql`select distinct on (u.id) u.id, l.tenant_id, (m.name || ' · ' || u.code || ' · ' || b.name) as label
          from leases l join units u on u.id = l.unit_id join malls m on m.id = l.mall_id join brands b on b.id = l.brand_id
          where ${mallIn("l.mall_id", user.mallIds)} order by u.id, l.start_date desc`,
    );
    return { list, tenants, units };
  });
}

export type AuditFilter = { action?: string; email?: string; days?: number };

/** Denetim izi süzgeci: işlem türü (önek), kullanıcı e-postası, son N gün. Ekran ve CSV aynı koşulu kullanır. */
export function auditCond(f: AuditFilter) {
  return sql`${f.action ? sql`and a.action like ${f.action + "%"}` : sql``}
             ${f.email ? sql`and a.user_email = ${f.email}` : sql``}
             ${f.days ? sql`and a.at >= now() - make_interval(days => ${f.days}::int)` : sql``}`;
}

export async function getAuditTrail(user: AuthUser, f: AuditFilter & { page: number }) {
  return withScope(user.scope, async (tx) => {
    const cond = auditCond(f);
    const list = await rows<{ id: number; at: Date; user_email: string | null; role: string | null; ip: string | null; action: string; entity: string; entity_id: string | null; before: unknown; after: unknown; reason: string | null; hash: string | null; mall: string | null }>(
      tx,
      sql`select a.id, a.at, a.user_email, a.role, a.ip, a.action, a.entity, a.entity_id, a.before, a.after, a.reason, a.hash, m.name as mall
          from audit_log a left join malls m on m.id = a.mall_id where a.org_id = ${user.orgId} ${cond} order by a.id desc limit 50 offset ${(f.page - 1) * 50}`,
    );
    const total = await one<{ n: number }>(tx, sql`select count(*)::int as n from audit_log a where a.org_id = ${user.orgId} ${cond}`);
    const actions = await rows<{ prefix: string; n: number }>(tx, sql`select split_part(action, '.', 1) as prefix, count(*)::int as n from audit_log where org_id = ${user.orgId} group by 1 order by 2 desc`);
    const users = await rows<{ email: string; n: number }>(tx, sql`select user_email as email, count(*)::int as n from audit_log where org_id = ${user.orgId} and user_email is not null group by 1 order by 1`);
    return { list, total: total?.n ?? 0, actions, users };
  });
}

export async function verifyAuditChain(user: AuthUser) {
  return withScope(user.scope, async (tx) => {
    const r = await rows<{ checked: number; first_broken_id: number | null }>(tx, sql`select checked::int, first_broken_id from app.verify_audit_chain(${user.orgId})`);
    return r[0] ?? { checked: 0, first_broken_id: null };
  });
}
