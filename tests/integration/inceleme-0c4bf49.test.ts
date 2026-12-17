/**
 * 0c4bf49 kod ve test raporu (17.12.2026) kabul senaryoları, veritabanı üzerinde: B01 ters kayıt ayrı ve sabit kalır,
 * B03 yıllık sözleşmede fark kendi koşul döneminin oranıyla fiyatlanır, B12 yıl sonu asgari kirayı aylık kayıtların onay
 * durumundan bağımsız düşer, B06/B11 rapor toplamları kırılımdan bağımsızdır, B13 eksik tekillik dizini kurulur.
 * Demo verisi yüklü veritabanı gerekir (npm run db:setup). Her test kendi işleminde çalışır ve geri alınır.
 */
import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Tx } from "@/db/scoped";
import { auditRentForGaps, reverseAccrual, syncMonthlyAccrual, syncYearEndAccrual, writeAuditDifference } from "@/server/services/accruals";
import { checkEvidenceIndexes } from "../../scripts/dizin-kontrol";

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;

class Rollback extends Error {}

run("0c4bf49 incelemesi (veritabanı)", () => {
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

  const exportedMonthly = (tx: Tx) =>
    q<{ id: number; lease_id: number; month: string; additional_rent: number }>(
      tx,
      sql`select a.id, a.lease_id, a.period_start::text as month, a.additional_rent::float8
          from accruals a join leases l on l.id = a.lease_id
          where a.kind = 'aylik' and a.status = 'aktarildi' and l.reconciliation = 'aylik' and a.additional_rent > 0
            and exists (select 1 from declarations d where d.lease_id = a.lease_id and d.period_type = 'aylik' and d.period_start = a.period_start and d.is_current)
          order by a.period_start desc, a.id limit 1`,
    ).then((r) => r[0]);

  it("B01 · yeniden hesaplama ters kaydı değiştirmez; ters kayıt ve yeni fark ayrı satır kalır, tekrar aynı sonucu verir", async () => {
    await inTx(async (tx) => {
      const a = await exportedMonthly(tx);
      expect(a).toBeTruthy();
      await tx.execute(sql`delete from accruals where ref_accrual_id = ${a.id}`);
      await tx.execute(sql`alter table declarations disable trigger user`);
      await tx.execute(sql`update declarations set net = net + 1000000 where lease_id = ${a.lease_id} and period_type = 'aylik' and period_start = ${a.month} and is_current`);
      // Ters kayıt yokken fark: yeni ek kira − faturalanan.
      const plain = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      expect(plain.action).toBe("fark");
      const newRent = plain.delta! + a.additional_rent;

      const rev = await reverseAccrual(tx, a.id, "Test: hatalı fatura");
      expect("id" in rev).toBe(true);
      const revId = (rev as { id: number }).id;
      const r1 = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      const r2 = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      expect(r1.id).not.toBe(revId);
      expect(r2.id).toBe(r1.id);
      expect(r2.delta).toBeCloseTo(r1.delta!, 2);

      const kids = await q<{ id: number; origin: string; additional_rent: number; status: string }>(
        tx,
        sql`select id, origin, additional_rent::float8, status::text from accruals where ref_accrual_id = ${a.id} and status <> 'iptal' order by id`,
      );
      const reversal = kids.find((k) => k.id === revId)!;
      expect(reversal.origin).toBe("ters_kayit");
      expect(reversal.additional_rent).toBeCloseTo(-a.additional_rent, 2);
      const corrections = kids.filter((k) => k.origin !== "ters_kayit");
      expect(corrections).toHaveLength(1);
      // Özgün kayıt ters kayıtla kapandığı için yeni fark, yeni ek kiranın tamamıdır; net = özgün + ters + fark = yeni ek kira.
      expect(corrections[0].additional_rent).toBeCloseTo(newRent, 2);
      expect(a.additional_rent + reversal.additional_rent + corrections[0].additional_rent).toBeCloseTo(newRent, 2);
    });
  });

  /** Yıllık mutabakatlı, 2025'i tam kapsayan sözleşme: Oca–Haz %5, Tem–Ara %10, asgari kira 0, her ay 100.000 TL beyan. */
  const splitYearLease = async (tx: Tx) => {
    const [l] = await q<{ id: number; mall_id: number; tenant_id: number; unit_id: number }>(
      tx,
      sql`select l.id, l.mall_id, l.tenant_id, l.unit_id from leases l where l.reconciliation = 'yillik' and l.start_date <= '2025-01-01' and l.end_date >= '2025-12-31'
            and (select count(*) from declarations d where d.lease_id = l.id and d.period_type = 'aylik' and d.is_current and d.period_start between '2025-01-01' and '2025-12-01') = 12
          order by l.id limit 1`,
    );
    expect(l).toBeTruthy();
    await tx.execute(sql`alter table declarations disable trigger user`);
    await tx.execute(sql`update declarations set net = 100000, refunds = 0, discounts = 0 where lease_id = ${l.id} and period_type = 'aylik' and is_current and period_start between '2025-01-01' and '2025-12-01'`);
    await tx.execute(sql`update declarations set is_current = false where lease_id = ${l.id} and period_type = 'yillik' and period_start = '2025-01-01'`);
    await tx.execute(sql`delete from accruals where lease_id = ${l.id} and kind = 'denetim_farki'`);
    await tx.execute(sql`delete from lease_terms where lease_id = ${l.id}`);
    await tx.execute(sql`insert into lease_terms (lease_id, mall_id, tenant_id, valid_from, valid_to, min_rent_monthly, tiers) values
      (${l.id}, ${l.mall_id}, ${l.tenant_id}, '2023-01-01', '2025-06-30', 0, '[{"from":0,"rate":0.05}]'::jsonb),
      (${l.id}, ${l.mall_id}, ${l.tenant_id}, '2025-07-01', null, 0, '[{"from":0,"rate":0.1}]'::jsonb)`);
    return { leaseId: l.id, mallId: l.mall_id, tenantId: l.tenant_id, unitId: l.unit_id };
  };

  it("B03 · 100.000 TL fark Ocak'ta 5.000, Temmuz'da 10.000 TL; birlikte ve ayrı girilen kararların toplamı aynı", async () => {
    await inTx(async (tx) => {
      const lease = await splitYearLease(tx);
      const gap = (month: string) => ({ month, turnoverGap: 100_000, declaredBase: 0 });
      const [jan] = await auditRentForGaps(tx, lease.leaseId, [gap("2025-01-01")]);
      const [jul] = await auditRentForGaps(tx, lease.leaseId, [gap("2025-07-01")]);
      expect(jan.rent).toBeCloseTo(5_000, 2);
      expect(jul.rent).toBeCloseTo(10_000, 2);
      const both = await auditRentForGaps(tx, lease.leaseId, [gap("2025-01-01"), gap("2025-07-01")]);
      expect(both.reduce((s, r) => s + r.rent, 0)).toBeCloseTo(15_000, 2);
      // Önce Temmuz kararı yazılır, sonra Ocak fiyatlanır: Ocak yine 5.000 TL.
      await writeAuditDifference(tx, lease, "2025-07-01", jul.rent, 100_000, { caseId: -1, origin: "vaka" });
      const [janAfter] = await auditRentForGaps(tx, lease.leaseId, [gap("2025-01-01")]);
      expect(janAfter.rent).toBeCloseTo(5_000, 2);
      expect(jul.rent + janAfter.rent).toBeCloseTo(15_000, 2);
    });
  });

  it("B12 · yıl sonu, aylık kayıtları onaylanmamış ya da eksik olsa da asgari kirayı bir kez düşer", async () => {
    await inTx(async (tx) => {
      const [y] = await q<{ lease_id: number; year: number }>(
        tx,
        sql`select a.lease_id, extract(year from a.period_start)::int as year from accruals a join leases l on l.id = a.lease_id
            where a.kind = 'yil_sonu' and l.reconciliation = 'yillik' order by a.period_start desc limit 1`,
      );
      expect(y).toBeTruthy();
      await tx.execute(sql`update accruals set status = 'taslak', erp_ref = null, erp_batch_id = null where lease_id = ${y.lease_id} and kind = 'yil_sonu' and extract(year from period_start) = ${y.year}`);
      const r1 = await syncYearEndAccrual(tx, y.lease_id, y.year);
      const [before] = await q<{ additional_rent: number; already_invoiced: number; min_rent: number }>(tx, sql`select additional_rent::float8, already_invoiced::float8, min_rent::float8 from accruals where id = ${r1.id}`);
      // Yıllık asgari kira (sözleşmeden) daha önce faturalanmış sayılır.
      expect(before.already_invoiced).toBeGreaterThanOrEqual(before.min_rent - 0.01);
      // Aylık kayıtlar onaylanmamış / beyan bekliyor durumuna düşse de yıl sonu tutarı değişmez (asgari kira ERP'nin faturasıdır).
      await tx.execute(sql`update accruals set status = 'taslak', declaration_missing = true where lease_id = ${y.lease_id} and kind = 'aylik' and extract(year from period_start) = ${y.year}`);
      const r2 = await syncYearEndAccrual(tx, y.lease_id, y.year);
      const [after] = await q<{ additional_rent: number; already_invoiced: number }>(tx, sql`select additional_rent::float8, already_invoiced::float8 from accruals where id = ${r2.id}`);
      expect(after.additional_rent).toBeCloseTo(before.additional_rent, 2);
      expect(after.already_invoiced).toBeCloseTo(before.already_invoiced, 2);
    });
  });

  it("B13 · eksik tekillik dizini, tekrar yoksa açılışta kurulur", async () => {
    try {
      await client.begin(async (tx) => {
        await tx.unsafe(`drop index if exists evidence_z_tekil`);
        const checks = await checkEvidenceIndexes(tx as unknown as postgres.Sql);
        const z = checks.find((c) => c.name === "evidence_z_tekil")!;
        expect(z.created).toBe(true);
        expect(z.present).toBe(true);
        const again = await checkEvidenceIndexes(tx as unknown as postgres.Sql);
        expect(again.every((c) => c.present && !c.created)).toBe(true);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  });
});

const appRun = process.env.DATABASE_URL && ownerUrl ? describe : describe.skip;

appRun("0c4bf49 incelemesi (rapor)", () => {
  it("B06 · portföy nominal ve reel değişimi kırılımdan bağımsız; B11 · doğrulanan ek ciro çeyrek = ayların toplamı", async () => {
    const owner = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    const [u] = await owner<{ id: number }[]>`select id from users where email = 'yonetim@avm.example.com'`;
    await owner.end();
    const { userForJob } = await import("@/lib/auth/session");
    const user = (await userForJob(u.id))!;
    const { getPeriodReport } = await import("@/server/queries/reports");
    const views = await Promise.all((["kategori", "avm", "kat", "magaza"] as const).map((by) => getPeriodReport(user, user.mallIds, "ay", "2026-11", by)));
    const [first] = views;
    expect(first.totals.realChange).not.toBeNull();
    for (const v of views) {
      expect(v.totals.change).toBeCloseTo(first.totals.change!, 10);
      expect(v.totals.realChange).toBeCloseTo(first.totals.realChange!, 10);
      expect(v.coverage.verified).toBeCloseTo(first.coverage.verified, 2);
    }
    const quarter = await getPeriodReport(user, user.mallIds, "ceyrek", "2026-C3", "avm");
    const months = await Promise.all(["2026-07", "2026-08", "2026-09"].map((m) => getPeriodReport(user, user.mallIds, "ay", m, "avm")));
    expect(quarter.coverage.verified).toBeCloseTo(months.reduce((s, m) => s + m.coverage.verified, 0), 2);
  });
});
