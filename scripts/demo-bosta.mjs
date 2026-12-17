/** Demo boşta sıfırlaması için denetim: scripts/gece-sifirla.mjs kullanır, tests/integration/demo-koruma.test.ts sınar. */

/**
 * Demoda ziyaretçi değişikliği var mı ve demo boşta mı? Son seed'den (demo_meta.seeded_at) sonra denetim izine düşen,
 * oturum açma/kapama dışındaki kayıtlar değişiklik sayılır; boşta = hiçbir oturumun son hareketi idleMinutes'ten yeni değil.
 */
export async function idleResetNeeded(sql, idleMinutes, now = Date.now()) {
  const [meta] = await sql`select to_regclass('public.demo_meta') is not null as has`;
  if (!meta?.has) return { needed: false, changes: 0, lastSeen: null };
  const [r] = await sql`
    with m as (select coalesce(max(seeded_at), 'epoch'::timestamptz) as at from demo_meta)
    select (select count(*)::int from audit_log a, m where a.at > m.at and a.action not like 'oturum.%') as changes,
           (select max(last_seen_at) from sessions) as last_seen`;
  const lastSeen = r.last_seen ? new Date(r.last_seen) : null;
  const idle = !lastSeen || now - lastSeen.getTime() >= idleMinutes * 60_000;
  return { needed: r.changes > 0 && idle, changes: r.changes, lastSeen };
}

