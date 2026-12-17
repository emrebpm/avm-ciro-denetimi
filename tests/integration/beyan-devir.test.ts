/**
 * B10 · ay ortası sözleşme devrinde beyan, veritabanı üzerinde (Emre'nin kuralı, 17.12.2026):
 * - Kiracı değişirse eski ve yeni kiracı aynı birim ve ay için kendi sözleşmeleriyle ayrı beyan verir; her sözleşmenin
 *   tahakkuku kendi beyanından hesaplanır.
 * - Aynı kiracı ay ortasında yeni sözleşmeye geçerse ay için tek beyan verir; tutarlar gün oranıyla bölünür, düzeltme
 *   de aynı oranla yeniden bölünür. İkinci beyan reddedilir.
 * Demo verisi yüklü veritabanı gerekir (npm run db:setup). Her test kendi işleminde çalışır ve geri alınır.
 */
import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Tx } from "@/db/scoped";
import { insertDeclaration } from "@/server/services/ingest";
import { loadDeclarationGroup, replaceDeclarationGroup } from "@/server/services/declaration-group";
import { syncAfterDeclaration } from "@/server/services/accruals";
import type { DeclarationInput } from "@/domain/ingest/schemas";

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;

class Rollback extends Error {}

const MONTH = "2026-03-01";

run("B10 · devir ayında beyan (veritabanı)", () => {
  let client: postgres.Sql;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(() => {
    client = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    db = drizzle(client, { schema, casing: "snake_case" });
  });
  afterAll(async () => {
    await client?.end();
  });

  const inTx = async (fn: (tx: Tx) => Promise<void>) => {
    try {
      await db.transaction(async (tx) => {
        await fn(tx as unknown as Tx);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  };
  const q = async <T>(tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)) as unknown as T[];

  /** Aynı AVM'de iki farklı kiracı (markalarıyla) ve yeni bir birim; birimde 15 Mart'ta biten ve 16 Mart'ta başlayan iki sözleşme. */
  async function setup(tx: Tx, sameTenant: boolean) {
    const [p] = await q<{ mall_id: number; t1: number; b1: number; t2: number; b2: number; def: unknown }>(
      tx,
      sql`select l1.mall_id, l1.tenant_id as t1, l1.brand_id as b1, l2.tenant_id as t2, l2.brand_id as b2, l1.turnover_definition as def
          from leases l1 join leases l2 on l2.mall_id = l1.mall_id and l2.tenant_id <> l1.tenant_id
          order by l1.id, l2.id limit 1`,
    );
    const code = sameTenant ? "B10-AYNI" : "B10-DEVIR";
    const [u] = await q<{ id: number }>(tx, sql`insert into units (mall_id, code, floor, net_m2, gross_m2) values (${p.mall_id}, ${code}, 0, 100, 120) returning id`);
    const lease = async (tenant: number, brand: number, start: string, end: string, no: string) => {
      const [l] = await q<{ id: number }>(
        tx,
        sql`insert into leases (mall_id, tenant_id, brand_id, unit_id, contract_no, start_date, end_date, turnover_definition)
            values (${p.mall_id}, ${tenant}, ${brand}, ${u.id}, ${no}, ${start}, ${end}, ${JSON.stringify(p.def)}::jsonb) returning id`,
      );
      await tx.execute(
        sql`insert into lease_terms (lease_id, mall_id, tenant_id, valid_from, min_rent_monthly, tiers)
            values (${l.id}, ${p.mall_id}, ${tenant}, ${start}, 1000, ${JSON.stringify([{ from: 0, rate: 0.1 }])}::jsonb)`,
      );
      return l.id;
    };
    const a = await lease(p.t1, p.b1, "2026-01-01", "2026-03-15", `${code}-A`);
    const b = await lease(sameTenant ? p.t1 : p.t2, sameTenant ? p.b1 : p.b2, "2026-03-16", "2027-12-31", `${code}-B`);
    return { mallId: p.mall_id, unitId: u.id, code, t1: p.t1, t2: sameTenant ? p.t1 : p.t2, a, b };
  }

  const input = (code: string, net: number): DeclarationInput =>
    ({ birimKodu: code, donemTuru: "aylik", donem: MONTH, brut: net, iade: 0, indirim: 0, net, kdv: Math.round(net * 20) / 100, nakit: 0, kart: Math.round(net * 120) / 100, diger: 0, fisAdedi: 31 }) as DeclarationInput;

  const accrual = (tx: Tx, leaseId: number) =>
    q<{ turnover: number; status: string }>(tx, sql`select turnover::float8, status::text from accruals where lease_id = ${leaseId} and kind = 'aylik' and period_start = ${MONTH}`).then((r) => r[0]);
  const current = (tx: Tx, unitId: number) =>
    q<{ lease_id: number; tenant_id: number; net: number; version: number; receipt_count: number }>(
      tx,
      sql`select lease_id, tenant_id, net::float8, version, receipt_count from declarations where unit_id = ${unitId} and is_current order by lease_id`,
    );

  it("kiracı değişince eski ve yeni kiracı ayrı beyan verir; her tahakkuk kendi beyanından", async () => {
    await inTx(async (tx) => {
      const s = await setup(tx, false);
      const r1 = await insertDeclaration(tx, { tenantId: s.t1, mallIds: [s.mallId], userId: null }, input(s.code, 150_000), "api");
      expect(r1.ok).toBe(true);
      // Eski uygulamada ikinci kiracının beyanı "zaten verilmiş" diye reddediliyor ya da birim tekilliğine takılıyordu.
      const r2 = await insertDeclaration(tx, { tenantId: s.t2, mallIds: [s.mallId], userId: null }, input(s.code, 200_000), "api");
      expect(r2.ok).toBe(true);
      const rows = await current(tx, s.unitId);
      expect(rows.map((r) => [r.lease_id, r.tenant_id, r.net])).toEqual([[s.a, s.t1, 150_000], [s.b, s.t2, 200_000]]);
      expect((await accrual(tx, s.a)).turnover).toBeGreaterThan(0);
      expect((await accrual(tx, s.a)).turnover).not.toBe((await accrual(tx, s.b)).turnover);
      // Aynı kiracı ikinci kez beyan veremez.
      const again = await insertDeclaration(tx, { tenantId: s.t2, mallIds: [s.mallId], userId: null }, input(s.code, 1), "api");
      expect(again.ok).toBe(false);
      expect(!again.ok && again.status).toBe(409);
    });
  });

  it("aynı kiracı ay ortasında yenilerse tek beyan gün oranıyla bölünür; düzeltme de aynı oranla bölünür", async () => {
    await inTx(async (tx) => {
      const s = await setup(tx, true);
      const r = await insertDeclaration(tx, { tenantId: s.t1, mallIds: [s.mallId], userId: null }, input(s.code, 310_000), "api");
      expect(r.ok).toBe(true);
      let rows = await current(tx, s.unitId);
      // 15 gün eski sözleşmeye, 16 gün yenisine.
      expect(rows.map((x) => [x.lease_id, x.net, x.receipt_count])).toEqual([[s.a, 150_000, 15], [s.b, 160_000, 16]]);
      const ta = (await accrual(tx, s.a)).turnover;
      const tb = (await accrual(tx, s.b)).turnover;
      expect(ta + tb).toBeGreaterThan(0);
      expect(tb / ta).toBeCloseTo(16 / 15, 6);

      // İkinci beyan reddedilir: kiracı ay için tek beyan verir.
      const again = await insertDeclaration(tx, { tenantId: s.t1, mallIds: [s.mallId], userId: null }, input(s.code, 1), "api");
      expect(!again.ok && again.status).toBe(409);

      // Kiracı toplamı düzeltir: grup toplamı görülür, yeni toplam yine 15/16 bölünür, iki parça da yeni sürüm olur.
      const group = await loadDeclarationGroup(tx, (r as { id: number }).id);
      expect(group?.rows.length).toBe(2);
      expect(group?.totals.net).toBe(310_000);
      const inserted = await replaceDeclarationGroup(tx, group!, { ...group!.totals, net: 620_000, gross: 620_000 }, { source: "duzeltme", submittedAt: new Date(), submittedBy: null, note: "Test" });
      for (const x of inserted) await syncAfterDeclaration(tx, x.leaseId, "aylik", MONTH, "duzeltme");
      rows = await current(tx, s.unitId);
      expect(rows.map((x) => [x.lease_id, x.net, x.version])).toEqual([[s.a, 300_000, 2], [s.b, 320_000, 2]]);
      expect((await accrual(tx, s.b)).turnover).toBeCloseTo(tb * 2, 2);
    });
  });
});
