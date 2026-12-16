/**
 * Satır düzeyi güvenlik (RLS) entegrasyon testi.
 * Demo verisi yüklü bir veritabanı gerekir (npm run db:setup). DATABASE_URL tanımlı değilse atlanır.
 */
import "dotenv/config";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const appUrl = process.env.DATABASE_URL;
const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = appUrl && ownerUrl ? describe : describe.skip;

run("RLS ile kiracı ve AVM yalıtımı", () => {
  let app: postgres.Sql;
  let owner: postgres.Sql;
  let a: { tenant_id: number; mall_id: number; unit_id: number; org_id: number };
  let b: { tenant_id: number; mall_id: number; unit_id: number };

  beforeAll(async () => {
    app = postgres(appUrl!, { max: 1, onnotice: () => {} });
    owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    const rows = await owner<{ tenant_id: number; mall_id: number; unit_id: number; org_id: number }[]>`
      select distinct on (l.tenant_id) l.tenant_id, l.mall_id, l.unit_id, m.org_id
      from leases l join malls m on m.id = l.mall_id
      where exists (select 1 from declarations s where s.unit_id = l.unit_id)
      order by l.tenant_id, l.id limit 2`;
    if (rows.length < 2) throw new Error("Demo verisi yok: önce npm run db:setup çalıştırın");
    [a, b] = rows;
  });

  afterAll(async () => {
    await app?.end();
    await owner?.end();
  });

  /** Uygulamanın withScope ile yaptığı gibi kapsamı yalnız bu işleme yazar. */
  const scoped = <T>(scope: { org: number; malls: string; tenants: string; units: string }, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    app.begin(async (tx) => {
      await tx`select set_config('app.org_id', ${String(scope.org)}, true), set_config('app.user_id', '', true),
        set_config('app.mall_ids', ${scope.malls}, true), set_config('app.tenant_ids', ${scope.tenants}, true),
        set_config('app.unit_ids', ${scope.units}, true)`;
      return fn(tx);
    }) as Promise<T>;

  it("kapsam ayarlanmadan hiçbir satır görünmez", async () => {
    const [r] = await app.begin((tx) => tx`select count(*)::int as n from declarations`);
    expect(r.n).toBe(0);
  });

  it("kiracı yalnız kendi beyanlarını görür", async () => {
    const seen = await scoped({ org: a.org_id, malls: String(a.mall_id), tenants: String(a.tenant_id), units: "*" }, (tx) =>
      tx<{ tenant_id: number }[]>`select distinct tenant_id from declarations`,
    );
    expect(seen.map((r) => r.tenant_id)).toEqual([a.tenant_id]);
  });

  it("yüklenen belge yalnız kendi kiracısına görünür ve uygulama rolüyle değiştirilemez", async () => {
    const scopeA = { org: a.org_id, malls: String(a.mall_id), tenants: String(a.tenant_id), units: "*" };
    const [f] = await scoped(scopeA, (tx) =>
      tx<{ id: number }[]>`insert into stored_files (mall_id, tenant_id, unit_id, sha256, file_name, mime, size_bytes, content)
        values (${a.mall_id}, ${a.tenant_id}, ${a.unit_id}, 'test', 'test.pdf', 'application/pdf', 4, ${Buffer.from("test")}) returning id`,
    );
    const [other] = await scoped({ org: a.org_id, malls: `${a.mall_id},${b.mall_id}`, tenants: String(b.tenant_id), units: "*" }, (tx) =>
      tx`select count(*)::int as n from stored_files where id = ${f.id}`,
    );
    expect(other.n).toBe(0);
    await expect(scoped(scopeA, (tx) => tx`update stored_files set file_name = 'x.pdf' where id = ${f.id}`)).rejects.toThrow();
    await expect(scoped(scopeA, (tx) => tx`delete from stored_files where id = ${f.id}`)).rejects.toThrow();
    await owner`delete from stored_files where id = ${f.id}`;
  });

  it("kiracı başka kiracının birimini sorgulasa da boş sonuç alır", async () => {
    const [r] = await scoped({ org: a.org_id, malls: `${a.mall_id},${b.mall_id}`, tenants: String(a.tenant_id), units: "*" }, (tx) =>
      tx`select count(*)::int as n from declarations where unit_id = ${b.unit_id}`,
    );
    expect(r.n).toBe(0);
  });

  it("kiracı başka kiracının kaydını değiştiremez ve onun adına kayıt ekleyemez", async () => {
    const scope = { org: a.org_id, malls: `${a.mall_id},${b.mall_id}`, tenants: String(a.tenant_id), units: "*" };
    const updated = await scoped(scope, (tx) => tx`update declarations set note = 'x' where unit_id = ${b.unit_id}`);
    expect(updated.count).toBe(0);
    await expect(
      scoped(scope, (tx) =>
        tx`insert into evidence (mall_id, tenant_id, unit_id, kind, business_date, source) values (${b.mall_id}, ${b.tenant_id}, ${b.unit_id}, 'z_raporu', '2030-01-01', 'yukleme')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("AVM kullanıcısı yetkisi olmayan AVM'yi göremez", async () => {
    const malls = await scoped({ org: a.org_id, malls: String(a.mall_id), tenants: "*", units: "*" }, (tx) => tx<{ id: number }[]>`select id from malls`);
    expect(malls.map((m) => m.id)).toEqual([a.mall_id]);
  });

  it("denetim izi değiştirilemez", async () => {
    await expect(
      scoped({ org: a.org_id, malls: String(a.mall_id), tenants: "*", units: "*" }, (tx) => tx`update audit_log set reason = 'x' where id = (select min(id) from audit_log)`),
    ).rejects.toThrow();
  });
});
