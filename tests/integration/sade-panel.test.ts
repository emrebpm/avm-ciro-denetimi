/**
 * Sade panel turu (17.12.2026, parti 3): Genel bakıştaki kira farkı hunisi ve kart/özet satırlarındaki açık kural adı.
 * Huni: şüpheli ⊇ kesin (risk puanı), doğrulanan ⊇ faturalanan (tahakkuk defteri); vaka kararıyla yazılan taslak fark
 * doğrulananı artırır ama onaylanana kadar faturalanana girmez; iptal edilen fark hiçbir aşamada sayılmaz.
 * Demo verisi yüklü veritabanı gerekir (npm run db:setup). Her test kendi işleminde çalışır ve geri alınır.
 */
import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Tx } from "@/db/scoped";
import { loadMoneyFunnel } from "@/server/queries/dashboard";
import { rankCodes } from "@/components/domain/rule-codes";
import { RULE_CATALOG } from "@/domain/rules/catalog";

describe("kural adı sırası", () => {
  it("önce belgeye dayalı (kesin) kurallar, sonra ağırlık, eşitlikte kod", () => {
    const kesin = RULE_CATALOG.filter((r) => r.certainty === "kesin").map((r) => r.code);
    const zayif = RULE_CATALOG.filter((r) => r.certainty === "zayif").map((r) => r.code);
    expect(kesin.length && zayif.length).toBeTruthy();
    const ranked = rankCodes([zayif[0], kesin[kesin.length - 1], kesin[0]]);
    expect(ranked[2]).toBe(zayif[0]);
    expect(new Set(ranked.slice(0, 2))).toEqual(new Set([kesin[0], kesin[kesin.length - 1]]));
    expect(rankCodes(["R99", "R98"])).toEqual(["R98", "R99"]);
  });
});

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;

class Rollback extends Error {}

run("kira farkı hunisi (veritabanı)", () => {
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
  const q = async <T,>(tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)) as unknown as T[];

  const context = async (tx: Tx) => {
    const [r] = await q<{ id: number; from_month: string; to_month: string }>(tx, sql`select id, from_month::text, to_month::text from analysis_runs where status = 'tamamlandi' order by id desc limit 1`);
    const malls = await q<{ id: number }>(tx, sql`select id from malls order by id`);
    return { run: { id: r.id, fromMonth: r.from_month, toMonth: r.to_month }, mallIds: malls.map((m) => m.id) };
  };

  it("aşamalar iç içe: şüpheli ≥ kesin, doğrulanan ≥ faturalanan", async () => {
    await inTx(async (tx) => {
      const { run, mallIds } = await context(tx);
      const f = await loadMoneyFunnel(tx, mallIds, run);
      expect(f.suspect).toBeGreaterThan(0);
      expect(f.certain).toBeGreaterThan(0);
      expect(f.suspect).toBeGreaterThanOrEqual(f.certain);
      expect(f.suspectN).toBeGreaterThanOrEqual(f.certainN);
      expect(f.verified).toBeGreaterThanOrEqual(f.billed);
      expect(f.verifiedCases).toBeGreaterThanOrEqual(1);
    });
  });

  it("taslak fark doğrulananı artırır, faturalananı değil; iptal sayılmaz", async () => {
    await inTx(async (tx) => {
      const { run, mallIds } = await context(tx);
      const before = await loadMoneyFunnel(tx, mallIds, run);
      const [l] = await q<{ id: number; mall_id: number; tenant_id: number; unit_id: number }>(
        tx,
        sql`select id, mall_id, tenant_id, unit_id from leases where id not in (select lease_id from accruals where kind = 'denetim_farki') order by id limit 1`,
      );
      const month = run.toMonth.slice(0, 10);
      const insert = (status: string, amount: number) =>
        tx.execute(sql`insert into accruals (mall_id, tenant_id, lease_id, unit_id, kind, period_start, period_end, turnover, min_rent, turnover_rent, payable_rent, additional_rent, status, origin)
          values (${l.mall_id}, ${l.tenant_id}, ${l.id}, ${l.unit_id}, 'denetim_farki', ${month}, (${month}::date + interval '1 month' - interval '1 day')::date, ${amount * 10}, 0, ${amount}, ${amount}, ${amount}, ${status}, 'vaka')`);
      await insert("taslak", 12345);
      const draft = await loadMoneyFunnel(tx, mallIds, run);
      expect(draft.verified).toBeCloseTo(before.verified + 12345, 2);
      expect(draft.billed).toBeCloseTo(before.billed, 2);
      await tx.execute(sql`update accruals set status = 'iptal' where lease_id = ${l.id} and kind = 'denetim_farki'`);
      const cancelled = await loadMoneyFunnel(tx, mallIds, run);
      expect(cancelled.verified).toBeCloseTo(before.verified, 2);
      expect(cancelled.billed).toBeCloseTo(before.billed, 2);
    });
  });
});
