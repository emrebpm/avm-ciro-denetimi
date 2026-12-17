/**
 * 03796e2 GPT kod incelemesi (17.12.2026) kabul senaryoları, veritabanı üzerinde.
 * K01: yıllık sözleşmede aynı denetim farkının yeniden hesaplanması toplamı değiştirmez (sıra ve kısmi tekrar dahil).
 * K05: ekstrenin mağazası dosyanın tamamında doğrulanır. K06, K07, K11: devir ayında Z kapsamı, vaka kapsamı ve m² alanı
 * sözleşmeye göre sayılır.
 * Demo verisi yüklü veritabanı gerekir (npm run db:setup). Her test kendi işleminde çalışır ve geri alınır.
 */
import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Tx } from "@/db/scoped";
import { auditRentForGaps, writeAuditDifference } from "@/server/services/accruals";
import { BankImportError, detectStatementUnit } from "@/server/services/bank-import";
import { loadCategoryYield, loadCertainQueue, loadEvidenceCoverage, loadZMissing } from "@/server/queries/dashboard";

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;

class Rollback extends Error {}

run("03796e2 incelemesi (veritabanı)", () => {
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

  /** Yıllık mutabakatlı sözleşme: 2025'in 12 ayı × 95.000 TL beyan, ayda 10.000 TL asgari kira, %10 ciro kirası. */
  async function yearlyLease(tx: Tx) {
    const [p] = await q<{ mall_id: number; tenant_id: number; brand_id: number }>(tx, sql`select mall_id, tenant_id, brand_id from leases order by id limit 1`);
    const [u] = await q<{ id: number }>(tx, sql`insert into units (mall_id, code, floor, net_m2, gross_m2) values (${p.mall_id}, 'K01-YILLIK', 0, 100, 120) returning id`);
    const def = { netBasis: true };
    const [l] = await q<{ id: number }>(
      tx,
      sql`insert into leases (mall_id, tenant_id, brand_id, unit_id, contract_no, start_date, end_date, turnover_definition, reconciliation)
          values (${p.mall_id}, ${p.tenant_id}, ${p.brand_id}, ${u.id}, 'K01-YILLIK', '2025-01-01', '2027-12-31', ${JSON.stringify(def)}::jsonb, 'yillik') returning id`,
    );
    await tx.execute(
      sql`insert into lease_terms (lease_id, mall_id, tenant_id, valid_from, min_rent_monthly, tiers)
          values (${l.id}, ${p.mall_id}, ${p.tenant_id}, '2025-01-01', 10000, ${JSON.stringify([{ from: 0, rate: 0.1 }])}::jsonb)`,
    );
    for (let m = 1; m <= 12; m++) {
      const start = `2025-${String(m).padStart(2, "0")}-01`;
      await tx.execute(
        sql`insert into declarations (mall_id, tenant_id, unit_id, lease_id, period_type, period_start, period_end, gross, net, source)
            values (${p.mall_id}, ${p.tenant_id}, ${u.id}, ${l.id}, 'aylik', ${start}, (${start}::date + interval '1 month - 1 day')::date, 95000, 95000, 'excel')`,
      );
    }
    return { leaseId: l.id, mallId: p.mall_id, tenantId: p.tenant_id, unitId: u.id };
  }

  const total = (tx: Tx, leaseId: number) =>
    q<{ v: number }>(tx, sql`select coalesce(sum(additional_rent), 0)::float8 as v from accruals where lease_id = ${leaseId} and kind = 'denetim_farki' and status <> 'iptal'`).then((r) => r[0].v);

  async function price(tx: Tx, lease: Awaited<ReturnType<typeof yearlyLease>>, months: string[]) {
    const priced = await auditRentForGaps(tx, lease.leaseId, months.map((month) => ({ month, turnoverGap: 50_000, declaredBase: 95_000 })));
    for (const p of priced) await writeAuditDifference(tx, lease, p.month, p.rent, p.turnoverGap, { caseId: null, origin: "mutabakat" });
    return priced.map((p) => p.rent);
  }

  it("K01 · iki ayın 50.000'er TL farkı birlikte 4.000 TL; bir ayı yeniden hesaplamak toplamı değiştirmez", async () => {
    await inTx(async (tx) => {
      const lease = await yearlyLease(tx);
      // 1.140.000 + 100.000 TL ciro × %10 = 124.000 TL; yıllık asgari 120.000 TL → fark 4.000 TL.
      expect(await price(tx, lease, ["2025-01-01", "2025-06-01"])).toEqual([0, 4000]);
      expect(await total(tx, lease.leaseId)).toBe(4000);
      // Raporun senaryosu: ocak aynı farkla yeniden hesaplanınca eski kod ocağa da 4.000 TL yazıp toplamı 8.000 TL yapıyordu.
      await price(tx, lease, ["2025-01-01"]);
      expect(await total(tx, lease.leaseId)).toBe(4000);
      await price(tx, lease, ["2025-06-01"]);
      await price(tx, lease, ["2025-01-01"]);
      expect(await total(tx, lease.leaseId)).toBe(4000);
    });
  });

  it("K01 · aylar ayrı ayrı ve ters sırayla fiyatlansa da yıl toplamı 4.000 TL", async () => {
    await inTx(async (tx) => {
      const lease = await yearlyLease(tx);
      await price(tx, lease, ["2025-06-01"]);
      expect(await total(tx, lease.leaseId)).toBe(0);
      await price(tx, lease, ["2025-01-01"]);
      expect(await total(tx, lease.leaseId)).toBe(4000);
      await price(tx, lease, ["2025-06-01"]);
      await price(tx, lease, ["2025-01-01"]);
      expect(await total(tx, lease.leaseId)).toBe(4000);
    });
  });

  /** Yalıtılmış AVM: iki kiracı (VKN 99000000xx), aynı kategoride iki marka. Sorgular yalnız bu AVM'ye bakar. */
  async function isolatedMall(tx: Tx) {
    const [p] = await q<{ org_id: number; category_id: number }>(tx, sql`select m.org_id, b.category_id from malls m join leases l on l.mall_id = m.id join brands b on b.id = l.brand_id order by l.id limit 1`);
    const [mall] = await q<{ id: number }>(
      tx,
      sql`insert into malls (org_id, code, name, city, district, region, gla_m2) values (${p.org_id}, 'K-TEST', 'İnceleme AVM', 'İzmir', 'Konak', 'anadolu', 10000) returning id`,
    );
    const tenant = async (n: number) => {
      const [t] = await q<{ id: number }>(tx, sql`insert into tenants (org_id, legal_name, tax_no, tax_office) values (${p.org_id}, ${`İnceleme Kiracı ${n} A.Ş.`}, ${`990000000${n}`}, 'Konak') returning id`);
      const [b] = await q<{ id: number }>(tx, sql`insert into brands (tenant_id, name, category_id) values (${t.id}, ${`Marka ${n}`}, ${p.category_id}) returning id`);
      return { tenantId: t.id, brandId: b.id, taxNo: `990000000${n}` };
    };
    const unit = async (code: string) => (await q<{ id: number }>(tx, sql`insert into units (mall_id, code, floor, net_m2, gross_m2) values (${mall.id}, ${code}, 0, 100, 120) returning id`))[0].id;
    const lease = async (t: { tenantId: number; brandId: number }, unitId: number, no: string, start: string, end: string) =>
      (
        await q<{ id: number }>(
          tx,
          sql`insert into leases (mall_id, tenant_id, brand_id, unit_id, contract_no, start_date, end_date, turnover_definition, document_protocol)
              values (${mall.id}, ${t.tenantId}, ${t.brandId}, ${unitId}, ${no}, ${start}, ${end}, ${JSON.stringify({ netBasis: true })}::jsonb, true) returning id`,
        )
      )[0].id;
    return { mallId: mall.id, tenant, unit, lease };
  }

  describe("K05 · ekstre mağazası dosyanın tamamında doğrulanır", () => {
    async function fixture(tx: Tx) {
      const m = await isolatedMall(tx);
      const t1 = await m.tenant(1);
      const t2 = await m.tenant(2);
      const u1 = await m.unit("K05-A");
      const u2 = await m.unit("K05-B");
      await m.lease(t1, u1, "K05-A-1", "2026-01-01", "2027-12-31");
      await m.lease(t2, u2, "K05-B-1", "2026-01-01", "2027-12-31");
      await tx.execute(
        sql`insert into devices (mall_id, tenant_id, unit_id, kind, serial_no, terminal_id) values
              (${m.mallId}, ${t1.tenantId}, ${u1}, 'banka_pos', 'S1', 'TONE'), (${m.mallId}, ${t2.tenantId}, ${u2}, 'banka_pos', 'S2', 'TTWO')`,
      );
      return { ...m, u1, u2 };
    }
    const csv = (...lines: [terminal: string, vkn: string][]) =>
      ["Tarih;Açıklama;Tutar;Terminal;VKN", ...lines.map(([t, v], i) => `0${i + 1}.11.2026;POS TAHSILAT;1.000,00;${t};${v}`)].join("\n");
    const detect = (tx: Tx, mallId: number, content: string, name = "ekstre.csv") => detectStatementUnit(tx, [mallId], content, name);

    it("tek mağazanın terminalleri ve VKN'si: otomatik atanır; kiracı olmayan VKN engel değil", async () => {
      await inTx(async (tx) => {
        const f = await fixture(tx);
        expect(await detect(tx, f.mallId, csv(["TONE", "9900000001"], ["TONE", "9900000001"]))).toEqual({ unitId: f.u1, how: "terminal" });
        expect(await detect(tx, f.mallId, csv(["", "9900000001"], ["", "1234567890"]))).toEqual({ unitId: f.u1, how: "vkn" });
        expect(await detect(tx, f.mallId, csv(["", ""]), "K05-B Kasım.csv")).toEqual({ unitId: f.u2, how: "dosya_adi" });
      });
    });

    it("iki mağazanın terminali, kayıtsız terminal ya da başka kiracının VKN'si: atanmaz, açıklamalı hata", async () => {
      await inTx(async (tx) => {
        const f = await fixture(tx);
        await expect(detect(tx, f.mallId, csv(["TONE", ""], ["TTWO", ""]))).rejects.toThrow(/birden çok mağazaya kayıtlı \(K05-A, K05-B\)/);
        await expect(detect(tx, f.mallId, csv(["TONE", ""], ["TBILINMEYEN", ""]))).rejects.toThrow(/kayıtlı olmayan terminaller/);
        await expect(detect(tx, f.mallId, csv(["TONE", "9900000001"], ["TONE", "9900000002"]))).rejects.toThrow(BankImportError);
        await expect(detect(tx, f.mallId, csv(["", "9900000001"], ["", "9900000002"]))).rejects.toThrow(/farklı mağazaların kiracılarına ait/);
        // VKN tek mağazayı gösteriyorsa dosya adındaki başka birim kodu ona üstün gelmez.
        expect(await detect(tx, f.mallId, csv(["", "9900000001"]), "K05-B.csv")).toEqual({ unitId: f.u1, how: "vkn" });
      });
    });
  });

  describe("K06, K07, K11 · devir ayında kapsam sözleşmeye göre", () => {
    /**
     * K-DEVIR birimi (100 m²): kiracı 1 1–15 Kasım (150.000 TL beyan, yalnız 10 günün Z'si), kiracı 2 16 Kasım'dan
     * (200.000 TL beyan, Z yok). Eski sorgular birimdeki herhangi bir Z'yi ikisine de sayıyordu.
     */
    async function devir(tx: Tx) {
      const m = await isolatedMall(tx);
      const t1 = await m.tenant(1);
      const t2 = await m.tenant(2);
      const unitId = await m.unit("K-DEVIR");
      const a = await m.lease(t1, unitId, "DEVIR-1", "2026-01-01", "2026-11-15");
      const b = await m.lease(t2, unitId, "DEVIR-2", "2026-11-16", "2028-12-31");
      for (const [t, l, net] of [[t1, a, 150_000], [t2, b, 200_000]] as const) {
        await tx.execute(
          sql`insert into declarations (mall_id, tenant_id, unit_id, lease_id, period_type, period_start, period_end, gross, net, source)
              values (${m.mallId}, ${t.tenantId}, ${unitId}, ${l}, 'aylik', '2026-11-01', '2026-11-30', ${net}, ${net}, 'excel')`,
        );
      }
      for (let d = 1; d <= 10; d++) {
        await tx.execute(
          sql`insert into evidence (mall_id, tenant_id, unit_id, kind, business_date, net_total, source)
              values (${m.mallId}, ${t1.tenantId}, ${unitId}, 'z_raporu', ${`2026-11-${String(d).padStart(2, "0")}`}, 15000, 'yukleme')`,
        );
      }
      return { ...m, t1, t2, unitId, a, b };
    }

    it("K06 · Z kapsamı kiracı ve sözleşme günleriyle; Z'siz yeni kiracı eksik listesinde", async () => {
      await inTx(async (tx) => {
        const f = await devir(tx);
        const cov = await loadEvidenceCoverage(tx, [f.mallId], "2026-11-01", "2026-12-17");
        expect(cov!.total).toBe(350_000);
        expect(cov!.z_net).toBeCloseTo(100_000, 2); // 150.000 × 10/15 gün; yeni kiracının 200.000'i kapsanmaz
        expect({ z: cov!.z_units, partial: cov!.partial_units, pos: cov!.pos_units, none: cov!.none_units }).toEqual({ z: 0, partial: 1, pos: 0, none: 1 });
        const missing = await loadZMissing(tx, [f.mallId], "2026-11-01");
        expect(missing.map((r) => r.brand)).toEqual(["Marka 2"]);
      });
    });

    it("K07 · bir kiracının vakası öbürünün kesin bulgusunu gizlemez", async () => {
      await inTx(async (tx) => {
        const f = await devir(tx);
        const [{ org_id }] = await q<{ org_id: number }>(tx, sql`select org_id from malls where id = ${f.mallId}`);
        const [run] = await q<{ id: number }>(tx, sql`insert into analysis_runs (org_id, model_version, status, from_month, to_month) values (${org_id}, 'test', 'tamamlandi', '2026-11-01', '2026-11-01') returning id`);
        for (const [t, l] of [[f.t1, f.a], [f.t2, f.b]] as const) {
          await tx.execute(
            sql`insert into findings (run_id, mall_id, tenant_id, unit_id, lease_id, month, rule_code, certainty, severity, message)
                values (${run.id}, ${f.mallId}, ${t.tenantId}, ${f.unitId}, ${l}, '2026-11-01', 'R01', 'kesin', 1, 'Beyan Z toplamından düşük')`,
          );
        }
        const [c] = await q<{ id: number }>(
          tx,
          sql`insert into cases (mall_id, tenant_id, unit_id, lease_id, month, title, origin) values (${f.mallId}, ${f.t1.tenantId}, ${f.unitId}, ${f.a}, '2026-11-01', 'Devir ayı', 'manuel') returning id`,
        );
        const queue = await loadCertainQueue(tx, [f.mallId], run.id);
        expect(queue.map((r) => ({ lease: r.lease_id, brand: r.brand, open: r.open_case_id }))).toEqual([{ lease: f.b, brand: "Marka 2", open: null }]);
        expect(c.id).toBeGreaterThan(0);
      });
    });

    it("K11 · devir ayında birim alanı bir kez sayılır", async () => {
      await inTx(async (tx) => {
        const f = await devir(tx);
        const cats = await loadCategoryYield(tx, [f.mallId], "2026-11-01", "2025-11-01");
        expect(cats).toHaveLength(1);
        expect(cats[0].net).toBe(350_000);
        expect(cats[0].m2).toBeCloseTo(100, 6); // 100 × 15/30 + 100 × 15/30
        expect(cats[0].units).toBe(1);
      });
    });
  });
});
