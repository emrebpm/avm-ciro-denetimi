/**
 * Demo boşta sıfırlaması (scripts/demo-bosta.mjs): son seed'den sonra ziyaretçi değişikliği varsa ve kimse gezinmiyorsa
 * sıfırlama gerekir. Demo verisi yüklü veritabanı gerekir; her durum kendi işleminde çalışır ve geri alınır.
 */
import "dotenv/config";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { idleResetNeeded } from "../../scripts/demo-bosta.mjs";

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;
class Rollback extends Error {}

run("demo boşta sıfırlaması", () => {
  let client: postgres.Sql;
  beforeAll(() => {
    client = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
  });
  afterAll(async () => {
    await client?.end();
  });

  /** Yeni bir seed anı yazar (öncekiler sayılmasın), oturumları temizler, sonra senaryoyu kurup sonucu döndürür. */
  const scenario = async (setup: (tx: postgres.TransactionSql) => Promise<void>, idleMinutes = 45) => {
    let out: { needed: boolean; changes: number } | undefined;
    try {
      await client.begin(async (tx) => {
        await tx`insert into demo_meta (version, seeded_at) values ('test', now())`;
        await tx`delete from sessions`;
        await setup(tx);
        out = await idleResetNeeded(tx, idleMinutes, Date.now() + 1000);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
    return out!;
  };
  const userId = async (tx: postgres.TransactionSql) => (await tx<{ id: number }[]>`select id from users order by id limit 1`)[0].id;
  // Denetim izi zamanı işlem başlangıcıdır (now()); seed anının hemen ardından yazılmış sayılsın.
  const auditRow = (tx: postgres.TransactionSql, action: string) =>
    tx`insert into audit_log (action, entity, at) values (${action}, 'cases', clock_timestamp() + interval '1 second')`;

  it("değişiklik yoksa sıfırlama gerekmez", async () => {
    const r = await scenario(async () => {});
    expect(r).toMatchObject({ needed: false, changes: 0 });
  });

  it("yalnız oturum açma/kapama değişiklik sayılmaz", async () => {
    const r = await scenario(async (tx) => {
      await auditRow(tx, "oturum.ac");
      await auditRow(tx, "oturum.kapat");
    });
    expect(r).toMatchObject({ needed: false, changes: 0 });
  });

  it("ziyaretçi değişikliği var ve kimse gezinmiyorsa sıfırlanır", async () => {
    const r = await scenario(async (tx) => {
      await auditRow(tx, "vaka.ac");
      const uid = await userId(tx);
      await tx`insert into sessions (id, user_id, last_seen_at, expires_at) values ('eski', ${uid}, now() - interval '2 hours', now() + interval '1 day')`;
    });
    expect(r).toMatchObject({ needed: true, changes: 1 });
  });

  it("biri gezinirken sıfırlanmaz", async () => {
    const r = await scenario(async (tx) => {
      await auditRow(tx, "vaka.ac");
      const uid = await userId(tx);
      await tx`insert into sessions (id, user_id, last_seen_at, expires_at) values ('yeni', ${uid}, now(), now() + interval '1 day')`;
    });
    expect(r).toMatchObject({ needed: false, changes: 1 });
  });
});
