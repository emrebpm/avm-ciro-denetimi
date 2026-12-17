/**
 * 48 saatte ön tarama (17.12.2026, parti 4, öneri 4): yalnız sözleşme ve beyanla çalışır; Z, POS, banka, sayaç ve saha
 * kaynaklı kurallar rapora girmez. Demo verisi yüklü veritabanı gerekir; işlem geri alınır.
 */
import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Tx } from "@/db/scoped";
import { PRESCREEN_RULES, prescreenInput, prescreenRange } from "@/domain/prescreen";
import type { AnalysisInput } from "@/domain/analytics/types";
import { runPrescreen } from "@/server/services/prescreen";

describe("ön tarama girdisi", () => {
  it("yalnız sözleşme ve beyan kuralları açık, diğer kaynaklar boş", () => {
    const input = {
      months: ["2026-01-01"], lastDataDate: "2026-01-31", units: [], sales: new Map(), periods: new Map(),
      z: new Map([[1, []]]), pos: new Map([[1, []]]), mallDays: new Map([[1, new Map()]]), activity: new Map([[1, new Map()]]),
      closures: new Map(), calendar: new Map(), rain: new Map(), cpi: new Map(), categoryCpiCode: new Map(), lateAndCorrections: new Map([[1, new Map()]]),
      rules: [
        { code: "R02", certainty: "kesin", weight: 1, enabled: true, params: {} },
        { code: "R09", certainty: "guclu", weight: 0.5, enabled: true, params: {} },
        { code: "R11", certainty: "zayif", weight: 0.2, enabled: false, params: {} },
      ],
      regression: new Map(), external: new Map(), auditCapacity: 10, randomShare: 0.2,
    } as unknown as AnalysisInput;
    const pre = prescreenInput(input);
    expect(pre.z.size + pre.pos.size + pre.mallDays.size + pre.activity.size + pre.lateAndCorrections.size).toBe(0);
    expect(pre.regression).toBeUndefined();
    expect(pre.rules.filter((r) => r.enabled).map((r) => r.code)).toEqual(["R09"]);
    expect(prescreenRange("2026-11-01")).toEqual({ fromMonth: "2024-12-01", toMonth: "2026-11-01" });
  });
});

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;
class Rollback extends Error {}

run("ön tarama raporu (veritabanı)", () => {
  let client: postgres.Sql;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  beforeAll(() => {
    client = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    db = drizzle(client, { schema, casing: "snake_case" });
  });
  afterAll(async () => {
    await client?.end();
  });

  it("sapmalı mağazalar, tahmini kira etkisi ve kapsam", async () => {
    try {
      await db.transaction(async (t) => {
        const tx = t as unknown as Tx;
        const malls = ((await tx.execute(sql`select id from malls order by id`)) as unknown as { id: number }[]).map((m) => m.id);
        const [org] = (await tx.execute(sql`select id from organizations order by id limit 1`)) as unknown as { id: number }[];
        const r = await runPrescreen(tx, { orgId: org.id, mallIds: malls, today: process.env.DEMO_TODAY || undefined });
        const s = r.summary;
        console.log(JSON.stringify({ ...s, ilk: r.stores.slice(0, 6).map((x) => [x.unitCode, x.brandName, x.level, x.topRule, x.flaggedMonths, Math.round(x.impact), x.deviation12 == null ? null : Math.round(x.deviation12 * 100)]) }));
        expect(s.months).toBe(24);
        expect(s.stores).toBeGreaterThan(30);
        expect(s.coverage).toBeGreaterThan(0.5);
        expect(s.coverage).toBeLessThanOrEqual(1);
        expect(s.flaggedStores).toBeGreaterThan(0);
        expect(s.flaggedStores).toBeLessThan(s.stores);
        expect(s.impact).toBeGreaterThan(0);
        const allowed = new Set<string>(PRESCREEN_RULES);
        for (const st of r.stores) for (const code of st.rules) expect(allowed.has(code), code).toBe(true);
        // Sıra: tahmini kira etkisi büyükten küçüğe.
        for (let i = 1; i < r.stores.length; i++) expect(r.stores[i - 1].impact).toBeGreaterThanOrEqual(r.stores[i].impact);
        // Tek AVM seçilince yalnız o AVM'nin mağazaları.
        const one = await runPrescreen(tx, { orgId: org.id, mallIds: [malls[0]], today: process.env.DEMO_TODAY || undefined });
        expect(one.stores.every((x) => x.mallId === malls[0])).toBe(true);
        expect(one.summary.stores).toBeLessThan(s.stores);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  }, 60_000);
});
