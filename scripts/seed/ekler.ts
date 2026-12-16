/**
 * Ek modüllerin demo verisi: kira tahsilatı (kiracı karnesi) ve sonraki modüller.
 *
 * Demo seed'in sonunda çalışır. Her bölüm kendi tablosu boşsa çalışır, iki kez çalıştırmak bir şey değiştirmez.
 * Bu dosyadaki demo verisi değişince scripts/seed/version.ts içindeki DEMO_DATA_VERSION artırılır.
 * Veriler veritabanındaki tahakkuklardan ve sözleşmelerden türetilir; her çalıştırmada aynı sonuç oluşur.
 */
import type postgres from "postgres";
import { addDays, addMonths, monthEnd } from "../../src/lib/dates";
import { hashString, seededRandom } from "../../src/domain/risk";

type Sql = postgres.Sql;
const r2 = (x: number) => Math.round(x * 100) / 100;

async function isEmpty(sql: Sql, table: string) {
  const [r] = await sql`select not exists (select 1 from ${sql(table)}) as empty`;
  return Boolean(r.empty);
}

/** Ödeme alışkanlığı: marka adına göre demo profili. */
type Profile = { from?: string; lateMin: number; lateMax: number; lateShare: number; unpaidFrom?: string; partial?: Record<string, number> };
const PROFILES: Record<string, Profile> = {
  // Düşük verimli mağaza: 2026 başından beri kira geç ödeniyor, Ekim'den beri ödenmiyor.
  "Ev Sanat": { from: "2026-02-01", lateMin: 14, lateMax: 41, lateShare: 1, unpaidFrom: "2026-10-01", partial: { "2026-09-01": 0.5 } },
  // Şahıs şirketi: yaz döneminden beri gecikmeli ödüyor, Kasım faturası açık.
  "Elif Butik": { from: "2026-06-01", lateMin: 6, lateMax: 24, lateShare: 0.85, unpaidFrom: "2026-11-01" },
  "Tatlı Köşe": { from: "2026-04-01", lateMin: 8, lateMax: 19, lateShare: 0.45 },
  "Minik Adımlar": { from: "2026-07-01", lateMin: 3, lateMax: 12, lateShare: 0.5 },
};

/** Kira faturası ve tahsilat: her aylık tahakkuk için izleyen ayın 15'inde vadeli fatura. */
export async function seedRentPayments(sql: Sql, today: string) {
  if (!(await isEmpty(sql, "rent_payments"))) return 0;
  const accruals = await sql<{ id: number; mall_id: number; tenant_id: number; unit_id: number; lease_id: number; period_start: string; payable_rent: number; brand: string }[]>`
    select a.id, a.mall_id, a.tenant_id, a.unit_id, a.lease_id, a.period_start::text, a.payable_rent::float8 as payable_rent, b.name as brand
    from accruals a join leases l on l.id = a.lease_id join brands b on b.id = l.brand_id
    where a.kind = 'aylik' order by a.lease_id, a.period_start`;
  const rows: Record<string, unknown>[] = [];
  for (const a of accruals) {
    const due = addDays(addMonths(a.period_start, 1), 14);
    if (due > addDays(today, 20)) continue; // henüz faturalanmadı
    const rnd = seededRandom(hashString(`odeme-${a.lease_id}-${a.period_start}`));
    const p = PROFILES[a.brand];
    const active = p && (!p.from || a.period_start >= p.from);
    let paidAt: string | null;
    let paid = a.payable_rent;
    if (active && p.unpaidFrom && a.period_start >= p.unpaidFrom) {
      paidAt = null;
      paid = 0;
    } else if (active && rnd() < p.lateShare) {
      paidAt = addDays(due, Math.round(p.lateMin + rnd() * (p.lateMax - p.lateMin)));
      if (p.partial?.[a.period_start]) {
        paid = r2(a.payable_rent * p.partial[a.period_start]);
      }
    } else if (rnd() < 0.04) {
      paidAt = addDays(due, 1 + Math.floor(rnd() * 8));
    } else {
      paidAt = addDays(due, -Math.floor(rnd() * 7));
    }
    // Vadesi bugünden sonra olan ya da bugün henüz ödenmemiş görünen faturalar açık kalır.
    if (paidAt && paidAt >= today) {
      paidAt = due >= today && rnd() < 0.85 ? addDays(today, -1 - Math.floor(rnd() * 3)) : null;
      if (!paidAt) paid = 0;
    }
    rows.push({
      mall_id: a.mall_id,
      tenant_id: a.tenant_id,
      unit_id: a.unit_id,
      lease_id: a.lease_id,
      accrual_id: a.id,
      period_start: a.period_start,
      invoice_no: `KF-${a.period_start.slice(0, 7).replace("-", "")}-${String(a.lease_id).padStart(4, "0")}`,
      due_date: due,
      amount: a.payable_rent,
      paid_amount: paidAt ? paid : 0,
      paid_at: paidAt,
      source: "erp",
    });
  }
  for (let i = 0; i < rows.length; i += 1000) await sql`insert into rent_payments ${sql(rows.slice(i, i + 1000) as never)}`;
  // Yenileme kararı yaklaşan iki sözleşme (karnedeki "sözleşme bitişi" uyarısı için).
  await sql`update leases l set end_date = ${monthEnd(addMonths(today, 5))} from brands b where b.id = l.brand_id and b.name = 'Tatlı Köşe'`;
  await sql`update leases l set end_date = ${monthEnd(addMonths(today, 10))} from brands b, units u where b.id = l.brand_id and u.id = l.unit_id and b.name = 'Zümrüt' and u.code = 'D-008'`;
  return rows.length;
}

/** Tüm ek demo verisi. Her bölüm yalnız tablosu boşsa çalışır. */
export async function seedExtras(sql: Sql, today: string) {
  const payments = await seedRentPayments(sql, today);
  if (payments) console.log(`  ${payments.toLocaleString("tr-TR")} kira faturası ve tahsilat kaydı`);
}
