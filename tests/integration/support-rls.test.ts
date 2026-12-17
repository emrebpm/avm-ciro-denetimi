/**
 * Destek yazışmaları için satır düzeyi güvenlik: kiracı yalnız kendi taleplerini görür, iç not ve iç not eki
 * kiracı oturumunda hiç görünmez, AVM tarafının talebi kiracıya kapalıdır, yazışma satırı değiştirilemez.
 * Demo verisi yüklü bir veritabanı gerekir (npm run db:setup). DATABASE_URL tanımlı değilse atlanır.
 */
import "dotenv/config";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const appUrl = process.env.DATABASE_URL;
const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = appUrl && ownerUrl ? describe : describe.skip;

run("RLS: destek yazışmaları", () => {
  let app: postgres.Sql;
  let owner: postgres.Sql;
  let org: number;
  let a: { tenant_id: number; mall_id: number; unit_id: number };
  let b: { tenant_id: number; mall_id: number; unit_id: number };
  let user: number;
  const ids: { tickets: number[] } = { tickets: [] };

  beforeAll(async () => {
    app = postgres(appUrl!, { max: 1, onnotice: () => {} });
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    const rows = await owner<{ tenant_id: number; mall_id: number; unit_id: number; org_id: number }[]>`
      select distinct on (l.tenant_id) l.tenant_id, l.mall_id, l.unit_id, m.org_id
      from leases l join malls m on m.id = l.mall_id order by l.tenant_id, l.id limit 2`;
    if (rows.length < 2) throw new Error("Demo verisi yok: önce npm run db:setup çalıştırın");
    [a, b] = rows;
    org = rows[0].org_id;
    const [u] = await owner<{ id: number }[]>`select id from users where org_id = ${org} order by id limit 1`;
    user = u.id;
  });

  afterAll(async () => {
    if (ids.tickets.length) {
      await owner`delete from support_reads where ticket_id = any(${ids.tickets})`;
      await owner`delete from support_attachments where ticket_id = any(${ids.tickets})`;
      await owner`delete from support_messages where ticket_id = any(${ids.tickets})`;
      await owner`delete from support_tickets where id = any(${ids.tickets})`;
    }
    await app?.end();
    await owner?.end();
  });

  const scoped = <T>(scope: { malls: string; tenants: string; units?: string; user?: number }, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    app.begin(async (tx) => {
      await tx`select set_config('app.org_id', ${String(org)}, true), set_config('app.user_id', ${String(scope.user ?? "")}, true),
        set_config('app.mall_ids', ${scope.malls}, true), set_config('app.tenant_ids', ${scope.tenants}, true),
        set_config('app.unit_ids', ${scope.units ?? "*"}, true)`;
      return fn(tx);
    }) as Promise<T>;

  const staff = () => ({ malls: `${a.mall_id},${b.mall_id}`, tenants: "*" });
  const tenantA = () => ({ malls: `${a.mall_id},${b.mall_id}`, tenants: String(a.tenant_id) });
  const tenantB = () => ({ malls: `${a.mall_id},${b.mall_id}`, tenants: String(b.tenant_id) });

  async function ticket(scope: { malls: string; tenants: string }, tenantId: number | null, unitId: number | null) {
    const [t] = await scoped(scope, (tx) =>
      tx<{ id: number }[]>`insert into support_tickets (org_id, mall_id, tenant_id, unit_id, category, subject, requester_id)
        values (${org}, ${a.mall_id}, ${tenantId}, ${unitId}, 'genel', 'RLS testi', ${user}) returning id`,
    );
    ids.tickets.push(t.id);
    return t.id;
  }

  it("kiracı yalnız kendi kiracısının talebini görür; AVM tarafının talebi kiracıya kapalı", async () => {
    const own = await ticket(tenantA(), a.tenant_id, a.unit_id);
    const staffOnly = await ticket(staff(), null, null);
    const seenA = await scoped(tenantA(), (tx) => tx<{ id: number }[]>`select id from support_tickets where id = any(${[own, staffOnly]})`);
    expect(seenA.map((r) => r.id)).toEqual([own]);
    const seenB = await scoped(tenantB(), (tx) => tx<{ id: number }[]>`select id from support_tickets where id = any(${[own, staffOnly]})`);
    expect(seenB).toHaveLength(0);
    const seenStaff = await scoped(staff(), (tx) => tx<{ id: number }[]>`select id from support_tickets where id = any(${[own, staffOnly]}) order by id`);
    expect(seenStaff.map((r) => r.id)).toEqual([own, staffOnly].sort((x, y) => x - y));
  });

  it("kiracı başka kiracı adına ya da kiracısız talep açamaz", async () => {
    await expect(ticket(tenantA(), b.tenant_id, null)).rejects.toThrow();
    await expect(ticket(tenantA(), null, null)).rejects.toThrow();
  });

  it("iç not ve iç not eki kiracıya görünmez, kiracı iç not yazamaz", async () => {
    const id = await ticket(tenantA(), a.tenant_id, a.unit_id);
    const [note] = await scoped(staff(), (tx) =>
      tx<{ id: number }[]>`insert into support_messages (ticket_id, org_id, mall_id, tenant_id, unit_id, author_id, side, kind, body)
        values (${id}, ${org}, ${a.mall_id}, ${a.tenant_id}, ${a.unit_id}, ${user}, 'destek', 'ic_not', 'gizli not') returning id`,
    );
    await scoped(staff(), (tx) =>
      tx`insert into support_messages (ticket_id, org_id, mall_id, tenant_id, unit_id, author_id, side, kind, body)
        values (${id}, ${org}, ${a.mall_id}, ${a.tenant_id}, ${a.unit_id}, ${user}, 'destek', 'mesaj', 'açık yanıt')`,
    );
    await scoped(staff(), (tx) =>
      tx`insert into support_attachments (ticket_id, message_id, org_id, mall_id, tenant_id, unit_id, internal, sha256, file_name, mime, size_bytes, content)
        values (${id}, ${note.id}, ${org}, ${a.mall_id}, ${a.tenant_id}, ${a.unit_id}, true, 'x', 'not.pdf', 'application/pdf', 1, ${Buffer.from("x")})`,
    );
    const msgs = await scoped(tenantA(), (tx) => tx<{ kind: string }[]>`select kind from support_messages where ticket_id = ${id}`);
    expect(msgs.map((m) => m.kind)).toEqual(["mesaj"]);
    const files = await scoped(tenantA(), (tx) => tx`select count(*)::int as n from support_attachments where ticket_id = ${id}`);
    expect(files[0].n).toBe(0);
    await expect(
      scoped(tenantA(), (tx) =>
        tx`insert into support_messages (ticket_id, org_id, mall_id, tenant_id, unit_id, author_id, side, kind, body)
          values (${id}, ${org}, ${a.mall_id}, ${a.tenant_id}, ${a.unit_id}, ${user}, 'taraf', 'ic_not', 'x')`,
      ),
    ).rejects.toThrow();
  });

  it("yazışma satırı uygulama rolüyle değiştirilemez ve silinemez", async () => {
    const id = await ticket(staff(), null, null);
    const [m] = await scoped(staff(), (tx) =>
      tx<{ id: number }[]>`insert into support_messages (ticket_id, org_id, mall_id, author_id, side, kind, body)
        values (${id}, ${org}, ${a.mall_id}, ${user}, 'taraf', 'mesaj', 'ilk metin') returning id`,
    );
    await expect(scoped(staff(), (tx) => tx`update support_messages set body = 'değişti' where id = ${m.id}`)).rejects.toThrow();
    await expect(scoped(staff(), (tx) => tx`delete from support_messages where id = ${m.id}`)).rejects.toThrow();
  });

  it("okundu bilgisi kişiseldir", async () => {
    const id = await ticket(staff(), null, null);
    await scoped({ ...staff(), user }, (tx) => tx`insert into support_reads (ticket_id, user_id) values (${id}, ${user})`);
    const other = await scoped({ ...staff(), user: user + 1 }, (tx) => tx`select count(*)::int as n from support_reads where ticket_id = ${id}`);
    expect(other[0].n).toBe(0);
    await expect(scoped({ ...staff(), user: user + 1 }, (tx) => tx`insert into support_reads (ticket_id, user_id) values (${id}, ${user})`)).rejects.toThrow();
  });
});
