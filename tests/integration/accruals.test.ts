/**
 * Tahakkuk defteri entegrasyon testi: beyan düzeltmesinin onaylı kayda fark yazması, ters kayıt, denetim farkının
 * aynı ay için ikinci kez tahakkuk edilmemesi ve yıl sonu kaydının önceki faturaları bir kez düşmesi.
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
import { contractTurnover } from "@/domain/rent";
import type { TurnoverDefinition } from "@/db/schema";

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;

class Rollback extends Error {}

run("tahakkuk defteri", () => {
  let client: postgres.Sql;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(() => {
    client = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    db = drizzle(client, { schema, casing: "snake_case" });
  });
  afterAll(async () => {
    await client?.end();
  });

  /** İşlemi çalıştırır ve her durumda geri alır (demo verisi değişmez). */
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

  /** Ciro kirası asgari kiranın üstünde olan, ERP'ye aktarılmış aylık tahakkuk (aylık mutabakatlı sözleşme). */
  const exportedMonthly = (tx: Tx) =>
    q<{ id: number; lease_id: number; mall_id: number; tenant_id: number; unit_id: number; month: string; additional_rent: number }>(
      tx,
      sql`select a.id, a.lease_id, a.mall_id, a.tenant_id, a.unit_id, a.period_start::text as month, a.additional_rent::float8
          from accruals a join leases l on l.id = a.lease_id
          where a.kind = 'aylik' and a.status = 'aktarildi' and l.reconciliation = 'aylik' and a.additional_rent > 0
            and exists (select 1 from declarations d where d.lease_id = a.lease_id and d.period_type = 'aylik' and d.period_start = a.period_start and d.is_current)
          order by a.period_start desc, a.id limit 1`,
    ).then((r) => r[0]);

  it("onaylı aylık kayıtta beyan artışı bağlı düzeltme kaydına yazılır, ikinci çağrı yeni satır açmaz", async () => {
    await inTx(async (tx) => {
      const a = await exportedMonthly(tx);
      expect(a).toBeTruthy();
      // Kilitli beyan koruması bu işlemde kapatılır (geri alınır); uygulamada düzeltme yeni sürüm olarak yazılır.
      await tx.execute(sql`alter table declarations disable trigger user`);
      await tx.execute(sql`update declarations set net = net + 1000000 where lease_id = ${a.lease_id} and period_type = 'aylik' and period_start = ${a.month} and is_current`);
      const r1 = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      expect(r1.action).toBe("fark");
      expect(r1.delta!).toBeGreaterThan(0);
      const r2 = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      expect(r2.id).toBe(r1.id);
      const kids = await q<{ n: number; status: string }>(tx, sql`select count(*)::int as n, min(status::text) as status from accruals where ref_accrual_id = ${a.id} and kind = 'duzeltme'`);
      expect(kids[0].n).toBe(1);
      expect(kids[0].status).toBe("taslak");
      // Özgün (aktarılmış) kayıt değişmez.
      const [orig] = await q<{ additional_rent: number; status: string }>(tx, sql`select additional_rent::float8, status::text from accruals where id = ${a.id}`);
      expect(orig.additional_rent).toBeCloseTo(a.additional_rent, 2);
      expect(orig.status).toBe("aktarildi");
      // Beyan eski hâline dönünce taslak fark iptal edilir.
      await tx.execute(sql`update declarations set net = net - 1000000 where lease_id = ${a.lease_id} and period_type = 'aylik' and period_start = ${a.month} and is_current`);
      const r3 = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      expect(r3.action).toBe("degismedi");
      const [after] = await q<{ status: string }>(tx, sql`select status::text from accruals where id = ${r1.id}`);
      expect(after.status).toBe("iptal");
    });
  });

  it("ters kayıt eksi tutarla açılır ve ikinci kez açılamaz", async () => {
    await inTx(async (tx) => {
      const a = await exportedMonthly(tx);
      const r = await reverseAccrual(tx, a.id, "Test: yanlış dönem");
      expect("id" in r).toBe(true);
      const [row] = await q<{ additional_rent: number; ref: number; kind: string }>(tx, sql`select additional_rent::float8, ref_accrual_id as ref, kind::text from accruals where id = ${(r as { id: number }).id}`);
      expect(row.kind).toBe("duzeltme");
      expect(row.ref).toBe(a.id);
      expect(row.additional_rent).toBeCloseTo(-a.additional_rent, 2);
      const again = await reverseAccrual(tx, a.id, "Test: yine");
      expect("error" in again).toBe(true);
    });
  });

  it("denetim farkı aynı ay için bir kez tahakkuk eder; büyük karar yalnız aradaki farkı ekler", async () => {
    await inTx(async (tx) => {
      const a = await exportedMonthly(tx);
      const lease = { leaseId: a.lease_id, mallId: a.mall_id, tenantId: a.tenant_id, unitId: a.unit_id };
      await tx.execute(sql`delete from accruals where lease_id = ${a.lease_id} and kind = 'denetim_farki'`);
      const first = await writeAuditDifference(tx, lease, a.month, 1000, 10000, { caseId: null, origin: "mutabakat" });
      expect(first.action).toBe("olusturuldu");
      // Aynı (vakasız) taslak üzerine yazılır.
      const same = await writeAuditDifference(tx, lease, a.month, 1000, 10000, { caseId: null, origin: "mutabakat" });
      expect(same.action).toBe("guncellendi");
      expect(same.id).toBe(first.id);
      await tx.execute(sql`update accruals set status = 'onaylandi' where id = ${first.id}`);
      const covered = await writeAuditDifference(tx, lease, a.month, 1000, 10000, { caseId: null, origin: "vaka" });
      expect(covered.action).toBe("kapsandi");
      const more = await writeAuditDifference(tx, lease, a.month, 1500, 15000, { caseId: null, origin: "vaka" });
      expect(more.action).toBe("ek_fark");
      expect(more.amount).toBeCloseTo(500, 2);
      const [{ n }] = await q<{ n: number }>(tx, sql`select count(*)::int as n from accruals where lease_id = ${a.lease_id} and kind = 'denetim_farki' and status <> 'iptal'`);
      expect(n).toBe(2);
    });
  });

  it("yıl sonu kaydı önceki aylık faturaları bir kez düşer (faturalanacak = ödenecek − faturalanan)", async () => {
    await inTx(async (tx) => {
      const [y] = await q<{ lease_id: number; year: number }>(
        tx,
        sql`select a.lease_id, extract(year from a.period_start)::int as year from accruals a join leases l on l.id = a.lease_id
            where a.kind = 'yil_sonu' and l.reconciliation = 'yillik' order by a.period_start desc limit 1`,
      );
      expect(y).toBeTruthy();
      // Kaydı taslağa çevirip yeniden hesaplat: aynı tanımla tutarlar tutarlı olmalı.
      await tx.execute(sql`update accruals set status = 'taslak', erp_ref = null where lease_id = ${y.lease_id} and kind = 'yil_sonu' and extract(year from period_start) = ${y.year}`);
      const r = await syncYearEndAccrual(tx, y.lease_id, y.year);
      expect(r.action).toBe("guncellendi");
      const [row] = await q<{ payable_rent: number; already_invoiced: number; additional_rent: number }>(
        tx,
        sql`select payable_rent::float8, already_invoiced::float8, additional_rent::float8 from accruals where id = ${r.id}`,
      );
      expect(row.additional_rent).toBeCloseTo(row.payable_rent - row.already_invoiced, 2);
      const [{ monthly }] = await q<{ monthly: number }>(
        tx,
        sql`select coalesce(sum(payable_rent), 0)::float8 as monthly from accruals where lease_id = ${y.lease_id} and kind = 'aylik'
            and status in ('onaylandi', 'aktarildi') and extract(year from period_start) = ${y.year}`,
      );
      expect(row.already_invoiced).toBeGreaterThanOrEqual(monthly - 0.01);
    });
  });

  /** Beyanın yeni sürümü (uygulamadaki düzeltme onayı gibi): eski sürüm güncel olmaktan çıkar, yeni sürüm sonra gönderilmiş sayılır. */
  const newVersion = async (tx: Tx, leaseId: number, month: string, addNet: number, minutesLater: number) => {
    await tx.execute(sql`alter table declarations disable trigger user`);
    const [cur] = await q<{ id: number }>(tx, sql`select id from declarations where lease_id = ${leaseId} and period_type = 'aylik' and period_start = ${month} and is_current`);
    await tx.execute(sql`update declarations set is_current = false where id = ${cur.id}`);
    await tx.execute(sql`insert into declarations (mall_id, tenant_id, unit_id, lease_id, period_type, period_start, period_end, gross, refunds, discounts, net, vat, cash, card, other,
                                                  receipt_count, source, status, version, is_current, is_late, submitted_at, first_submitted_at, submitted_by, batch_id, note)
                         select mall_id, tenant_id, unit_id, lease_id, period_type, period_start, period_end, gross + ${addNet}, refunds, discounts, net + ${addNet}, vat, cash, card, other,
                                receipt_count, source, status, version + 1, true, is_late, now() + make_interval(mins => ${minutesLater}), first_submitted_at, submitted_by, batch_id, 'test düzeltmesi'
                         from declarations where id = ${cur.id}`);
  };

  /** Ayın sözleşme matrahı ve bir ek cironun kira etkisi (aylık mutabakatlı sözleşme). */
  const rentFor = async (tx: Tx, leaseId: number, month: string, gap: number) => {
    const [d] = await q<{ net: number; refunds: number; discounts: number; def: TurnoverDefinition }>(
      tx,
      sql`select d.net::float8, d.refunds::float8, d.discounts::float8, l.turnover_definition as def from declarations d join leases l on l.id = d.lease_id
          where d.lease_id = ${leaseId} and d.period_type = 'aylik' and d.period_start = ${month} and d.is_current`,
    );
    const [r] = await auditRentForGaps(tx, leaseId, [{ month, turnoverGap: gap, declaredBase: contractTurnover(d, d.def) }]);
    return r.rent;
  };

  it("denetim farkı, kiracı beyanını aynı tutarla düzeltince ikinci kez faturalanmaz (F2)", async () => {
    await inTx(async (tx) => {
      const a = await exportedMonthly(tx);
      const lease = { leaseId: a.lease_id, mallId: a.mall_id, tenantId: a.tenant_id, unitId: a.unit_id };
      await tx.execute(sql`delete from accruals where lease_id = ${a.lease_id} and kind in ('denetim_farki', 'duzeltme')`);
      const gap = 1_000_000;
      const rent = await rentFor(tx, a.lease_id, a.month, gap);
      expect(rent).toBeGreaterThan(0);
      const rentDouble = await rentFor(tx, a.lease_id, a.month, gap * 2);
      const audit = await writeAuditDifference(tx, lease, a.month, rent, gap, { caseId: -1, origin: "vaka" });
      await tx.execute(sql`update accruals set status = 'onaylandi' where id = ${audit.id}`);
      // Kiracı farkı beyanına ekledi: aylık kayıt için yeni fark yazılmaz.
      await newVersion(tx, a.lease_id, a.month, gap, 1);
      const same = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      expect(same.action).toBe("degismedi");
      // Denetim farkını aşan düzeltmede yalnız aşan kısım yazılır.
      await newVersion(tx, a.lease_id, a.month, gap, 2);
      const more = await syncMonthlyAccrual(tx, a.lease_id, a.month, { origin: "duzeltme" });
      expect(more.action).toBe("fark");
      expect(more.delta!).toBeCloseTo(rentDouble - rent, 1);
    });
  });

  it("yeniden açılan vakanın ters kayıtla kapanan farkı yeni kararı karşılamaz (F3)", async () => {
    await inTx(async (tx) => {
      const a = await exportedMonthly(tx);
      const lease = { leaseId: a.lease_id, mallId: a.mall_id, tenantId: a.tenant_id, unitId: a.unit_id };
      await tx.execute(sql`delete from accruals where lease_id = ${a.lease_id} and kind = 'denetim_farki'`);
      const first = await writeAuditDifference(tx, lease, a.month, 16_000, 200_000, { caseId: -1, origin: "vaka" });
      await tx.execute(sql`update accruals set status = 'onaylandi' where id = ${first.id}`);
      const rev = await reverseAccrual(tx, first.id!, "Test: vaka yeniden açıldı");
      expect("id" in rev).toBe(true);
      const again = await writeAuditDifference(tx, lease, a.month, 16_000, 200_000, { caseId: -1, origin: "vaka" });
      expect(again.action).toBe("olusturuldu");
      expect(again.amount).toBeCloseTo(16_000, 2);
    });
  });

  it("karara bağlanmış vakanın ayına mutabakat yeni taslak yazmaz (F4)", async () => {
    await inTx(async (tx) => {
      const [c] = await q<{ id: number; lease_id: number; mall_id: number; tenant_id: number; unit_id: number; month: string }>(
        tx,
        sql`select id, lease_id, mall_id, tenant_id, unit_id, month::text from cases order by id limit 1`,
      );
      expect(c).toBeTruthy();
      await tx.execute(sql`update cases set status = 'kapandi', decision = 'dogrulanmadi' where id = ${c.id}`);
      const lease = { leaseId: c.lease_id, mallId: c.mall_id, tenantId: c.tenant_id, unitId: c.unit_id };
      const w = await writeAuditDifference(tx, lease, c.month, 10_000, 100_000, { caseId: null, origin: "mutabakat" });
      expect(w.action).toBe("kapsandi");
      expect(w.id).toBeNull();
    });
  });

  it("yıllık sözleşmede aynı yılın önceki farkı birikimli matraha girer (F7)", async () => {
    await inTx(async (tx) => {
      const [y] = await q<{ lease_id: number; mall_id: number; tenant_id: number; unit_id: number; year: number }>(
        tx,
        sql`select a.lease_id, a.mall_id, a.tenant_id, a.unit_id, extract(year from a.period_start)::int as year from accruals a join leases l on l.id = a.lease_id
            where a.kind = 'yil_sonu' and l.reconciliation = 'yillik' order by a.period_start desc limit 1`,
      );
      expect(y).toBeTruthy();
      await tx.execute(sql`delete from accruals where lease_id = ${y.lease_id} and kind = 'denetim_farki'`);
      const march = `${y.year}-03-01`;
      const june = `${y.year}-06-01`;
      const gap = 2_000_000;
      const both = await auditRentForGaps(tx, y.lease_id, [{ month: march, turnoverGap: gap, declaredBase: 0 }, { month: june, turnoverGap: gap, declaredBase: 0 }]);
      const total = both.reduce((s, r) => s + r.rent, 0);
      const [juneAlone] = await auditRentForGaps(tx, y.lease_id, [{ month: june, turnoverGap: gap, declaredBase: 0 }]);
      await writeAuditDifference(tx, { leaseId: y.lease_id, mallId: y.mall_id, tenantId: y.tenant_id, unitId: y.unit_id }, june, juneAlone.rent || 1, gap, { caseId: -1, origin: "vaka" });
      const [marchAfter] = await auditRentForGaps(tx, y.lease_id, [{ month: march, turnoverGap: gap, declaredBase: 0 }]);
      expect(marchAfter.rent).toBeCloseTo(total - juneAlone.rent, 2);
    });
  });
});
