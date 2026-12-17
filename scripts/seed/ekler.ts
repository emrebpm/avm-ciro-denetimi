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
import { buildNoticeText, LEGAL_KIND_INFO, type LegalKind } from "../../src/domain/legal";
import { distanceM } from "../../src/domain/field-evidence";
import { seedSupport } from "./destek";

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
    where a.kind = 'aylik' and a.status in ('onaylandi', 'aktarildi') order by a.lease_id, a.period_start`; // taslak tahakkuk faturalanmaz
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

type ChannelSpec = { channel: string; share: [number, number]; basket: number; source: string; inDecl: (month: string) => boolean };
const always = () => true;
const never = () => false;
const giyimOnline = (extra: Partial<Record<string, (m: string) => boolean>> = {}): ChannelSpec[] => [
  { channel: "tikla_al", share: [0.05, 0.08], basket: 1400, source: "eticaret_api", inDecl: extra.tikla_al ?? always },
  { channel: "magazadan_gonderim", share: [0.02, 0.04], basket: 1300, source: "eticaret_api", inDecl: always },
  { channel: "online_iade_magazada", share: [0.008, 0.015], basket: 1200, source: "eticaret_api", inDecl: always },
  { channel: "online_genel", share: [0.12, 0.18], basket: 1100, source: "eticaret_api", inDecl: never },
];

/**
 * Omnikanal demo senaryoları (marka|birim → kanallar):
 *  - Vadi L-120: tıkla-al satışları beyana eklenmiyor; Eylül düzeltmeyle eklendi, Temmuz–Ağustos ve Ekim–Kasım eksik.
 *  - Atlas Spor L-140: sözleşmede online satış hariç, ama mağazada iade edilen online siparişler beyandan düşülüyor.
 *  - Pizza Fırını F-05: Ağustos 2026'dan beri paket servis platformu satışları beyan dışı.
 *  - Dijital Dünya L-008: sözleşmede hariç olan mağazadan gönderim beyana eklenmiş (fazla beyan, kiracı lehine).
 *  - Bereket Market: online market siparişleri mağaza stoğundan; sözleşmede açık hükümle dahil.
 */
const CHANNEL_SCENARIOS: Record<string, ChannelSpec[]> = {
  "Vadi|L-120": giyimOnline({ tikla_al: (m) => m < "2026-07-01" || m === "2026-09-01" }),
  "Vadi|D-115": giyimOnline(),
  "Moda Kuzey|D-105": giyimOnline(),
  "Nova|L-125": giyimOnline(),
  "Urban Hat|L-130": giyimOnline(),
  "Sahil Denim|L-135": giyimOnline(),
  "Atlas Spor|L-140": [
    { channel: "tikla_al", share: [0.04, 0.06], basket: 1900, source: "eticaret_api", inDecl: always },
    { channel: "online_iade_magazada", share: [0.012, 0.02], basket: 1700, source: "eticaret_api", inDecl: always },
  ],
  "Dijital Dünya|L-008": [
    { channel: "tikla_al", share: [0.08, 0.11], basket: 5200, source: "eticaret_api", inDecl: always },
    { channel: "magazadan_gonderim", share: [0.05, 0.08], basket: 4800, source: "eticaret_api", inDecl: always },
  ],
  "Lale Kozmetik|D-012": [{ channel: "tikla_al", share: [0.03, 0.05], basket: 700, source: "eticaret_api", inDecl: always }],
  "Pizza Fırını|F-05": [{ channel: "paket_servis", share: [0.24, 0.3], basket: 390, source: "platform_raporu", inDecl: (m) => m < "2026-08-01" }],
  "Döner Ustası|DF-06": [{ channel: "paket_servis", share: [0.28, 0.33], basket: 340, source: "platform_raporu", inDecl: always }],
  "Burger Atölyesi|F-11": [
    { channel: "paket_servis", share: [0.2, 0.24], basket: 420, source: "platform_raporu", inDecl: always },
    { channel: "qr_siparis", share: [0.1, 0.14], basket: 380, source: "eticaret_api", inDecl: always },
  ],
  "Kahve Durağı|F-07": [
    { channel: "qr_siparis", share: [0.18, 0.22], basket: 210, source: "eticaret_api", inDecl: always },
    { channel: "paket_servis", share: [0.06, 0.09], basket: 260, source: "platform_raporu", inDecl: always },
  ],
  "Bereket Market|B-01": [{ channel: "magazadan_gonderim", share: [0.09, 0.12], basket: 950, source: "eticaret_api", inDecl: always }],
  "Bereket Market|DB-01": [{ channel: "magazadan_gonderim", share: [0.07, 0.1], basket: 900, source: "eticaret_api", inDecl: always }],
};

/** Omnikanal satış dökümü: son 12 kapanmış ay, beyanın payı olarak. */
export async function seedChannelSales(sql: Sql, today: string) {
  if (!(await isEmpty(sql, "channel_sales"))) return 0;
  const last = addMonths(`${today.slice(0, 7)}-01`, -1);
  const from = addMonths(last, -11);
  const decls = await sql<{ lease_id: number; mall_id: number; tenant_id: number; unit_id: number; month: string; net: number; brand: string; code: string }[]>`
    select d.lease_id, d.mall_id, d.tenant_id, d.unit_id, d.period_start::text as month, d.net::float8 as net, b.name as brand, u.code
    from declarations d join leases l on l.id = d.lease_id join brands b on b.id = l.brand_id join units u on u.id = d.unit_id
    where d.is_current and d.period_type = 'aylik' and d.period_start between ${from} and ${last}`;
  const rows: Record<string, unknown>[] = [];
  for (const d of decls) {
    const specs = CHANNEL_SCENARIOS[`${d.brand}|${d.code}`];
    if (!specs) continue;
    const rnd = seededRandom(hashString(`kanal-${d.unit_id}-${d.month}`));
    for (const c of specs) {
      // Vadi Eylül: onaylı düzeltmeyle eklenen tutar (42.000 TL) tıkla-al dökümüyle aynıdır.
      const net = d.brand === "Vadi" && d.code === "L-120" && c.channel === "tikla_al" && d.month === "2026-09-01" ? 42000 : r2(d.net * (c.share[0] + rnd() * (c.share[1] - c.share[0])));
      const refunds = c.channel === "online_iade_magazada" ? 0 : r2(net * 0.02 * rnd());
      rows.push({
        mall_id: d.mall_id,
        tenant_id: d.tenant_id,
        unit_id: d.unit_id,
        lease_id: d.lease_id,
        month: d.month,
        channel: c.channel,
        order_count: Math.max(1, Math.round(net / c.basket)),
        gross: r2(net + refunds),
        refunds,
        net,
        in_declaration: c.inDecl(d.month),
        source: c.source,
      });
    }
  }
  for (let i = 0; i < rows.length; i += 1000) await sql`insert into channel_sales ${sql(rows.slice(i, i + 1000) as never)}`;
  // Bereket Market sözleşmesi: online market siparişleri mağaza stoğundan hazırlandığı için açık hükümle ciroya dahil.
  await sql`update leases l set turnover_definition = l.turnover_definition || ${JSON.stringify({ kanallar: { magazadan_gonderim: true, online_iade_magazada: true } })}::jsonb
            from brands b where b.id = l.brand_id and b.name = 'Bereket Market'`;
  return rows.length;
}

/** Tüm ek demo verisi. Her bölüm yalnız tablosu boşsa çalışır. */
type LeaseRow = {
  lease_id: number;
  mall_id: number;
  tenant_id: number;
  unit_id: number;
  brand: string;
  unit_code: string;
  mall: string;
  org: string;
  tenant: string;
  tax_no: string | null;
  tax_office: string | null;
  contract_no: string;
  start_date: string;
  declaration_due_day: number;
  late_penalty: string | null;
};

async function leaseByUnit(sql: Sql, unitCode: string): Promise<LeaseRow | undefined> {
  const [r] = await sql<LeaseRow[]>`
    select l.id as lease_id, l.mall_id, l.tenant_id, l.unit_id, b.name as brand, u.code as unit_code, m.name as mall, o.name as org,
           t.legal_name as tenant, t.tax_no, t.tax_office, l.contract_no, l.start_date::text, l.declaration_due_day, l.late_penalty
    from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
    join organizations o on o.id = m.org_id join tenants t on t.id = l.tenant_id
    where u.code = ${unitCode} order by l.end_date desc limit 1`;
  return r;
}

/**
 * Hukuki takip örnekleri: Ev Sanat'a eylül kirası için ödeme ihtarı (tebliğ edildi, süresi doldu) ve
 * TeknoNokta'nın doğrulanmış vakasından eksik beyan dosyası (noterden gönderildi).
 */
async function seedLegalFiles(sql: Sql, today: string) {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from legal_files`;
  if (n > 0) return 0;
  let count = 0;
  const insert = async (lease: LeaseRow, kind: LegalKind, opts: { caseId?: number | null; created: string; sent?: string; served?: string; items: { label: string; period: string | null; due: string | null; amount: number; kind: "kira" | "ceza" | "fark" }[]; turnoverGap?: number | null; reason: string }) => {
    const noticeDays = LEGAL_KIND_INFO[kind].noticeDays;
    const text = buildNoticeText({
      kind,
      orgName: lease.org,
      mallName: lease.mall,
      tenantName: lease.tenant,
      taxNo: lease.tax_no,
      taxOffice: lease.tax_office,
      brand: lease.brand,
      unitCode: lease.unit_code,
      contractNo: lease.contract_no,
      startDate: lease.start_date,
      items: opts.items,
      interestRate: 0.4,
      noticeDays,
      today: opts.created,
      penaltyClause: lease.late_penalty,
      dueDay: lease.declaration_due_day,
      caseRef: opts.caseId ? `#${opts.caseId} numaralı denetim vakası` : null,
      turnoverGap: opts.turnoverGap ?? null,
    });
    const principal = opts.items.filter((i) => i.kind !== "ceza").reduce((a, i) => a + i.amount, 0);
    const status = opts.served ? "teblig_edildi" : opts.sent ? "gonderildi" : "taslak";
    const deadline = opts.served ? addDays(opts.served, noticeDays) : null;
    const notary = `Demo 4. Noterliği, yevmiye ${20431 + count * 57}`; // her dosyada ayrı yevmiye numarası
    const [f] = await sql<{ id: number }[]>`
      insert into legal_files (mall_id, tenant_id, unit_id, lease_id, case_id, kind, status, title, items, principal, penalty, interest_rate, notice_days,
                               notice_text, notary, sent_at, served_at, deadline, created_at, updated_at)
      values (${lease.mall_id}, ${lease.tenant_id}, ${lease.unit_id}, ${lease.lease_id}, ${opts.caseId ?? null}, ${kind}, ${status},
              ${`${LEGAL_KIND_INFO[kind].label}: ${lease.brand} ${lease.unit_code}`}, ${JSON.stringify(opts.items)}::jsonb, ${principal}, 0, 0.4, ${noticeDays},
              ${text}, ${opts.sent ? notary : null}, ${opts.sent ?? null}, ${opts.served ?? null}, ${deadline},
              ${`${opts.created}T09:00:00+03:00`}, ${`${opts.served ?? opts.sent ?? opts.created}T09:00:00+03:00`})
      returning id`;
    const events: [string, string, string][] = [[opts.created, "olusturuldu", `Dosya açıldı: ${opts.reason}. İhtarname taslağı hazırlandı.`]];
    if (opts.sent) events.push([opts.sent, "gonderildi", `Noterden gönderildi: ${notary}`]);
    if (opts.served && deadline) events.push([opts.served, "teblig", `Muhataba tebliğ edildi. Süre ${noticeDays} gün: son gün ${deadline.split("-").reverse().join(".")}.`]);
    for (const [d, k, body] of events) await sql`insert into legal_events (file_id, mall_id, kind, body, event_date, created_at) values (${f.id}, ${lease.mall_id}, ${k}, ${body}, ${d}, ${`${d}T09:00:00+03:00`})`;
    count++;
  };

  const ev = await leaseByUnit(sql, "D-030");
  if (ev) {
    const created = addDays(today, -43);
    const unpaid = await sql<{ period_start: string; invoice_no: string | null; due_date: string; open: number }[]>`
      select period_start::text, invoice_no, due_date::text, (amount - paid_amount)::float8 as open
      from rent_payments where lease_id = ${ev.lease_id} and paid_amount < amount and due_date < ${created} order by due_date`;
    if (unpaid.length) {
      const months = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
      await insert(ev, "odeme_ihtari", {
        created,
        sent: addDays(today, -41),
        served: addDays(today, -36),
        items: unpaid.map((u) => ({ label: `${months[Number(u.period_start.slice(5, 7)) - 1]} ${u.period_start.slice(0, 4)} kira faturası${u.invoice_no ? ` (${u.invoice_no})` : ""}`, period: u.period_start, due: u.due_date, amount: Math.round(u.open * 100) / 100, kind: "kira" as const })),
        reason: `${unpaid.length} fatura ödenmedi`,
      });
    }
  }

  const tekno = await leaseByUnit(sql, "L-005");
  if (tekno) {
    const [c] = await sql<{ id: number; month: string; month_to: string | null; additional_rent: number; additional_turnover: number | null; closed: string }[]>`
      select id, month::text, month_to::text, additional_rent::float8, additional_turnover::float8, (closed_at at time zone 'Europe/Istanbul')::date::text as closed
      from cases where lease_id = ${tekno.lease_id} and status = 'kapandi' and decision in ('dogrulandi', 'kismen_dogrulandi') and additional_rent > 0
      order by closed_at desc limit 1`;
    if (c) {
      const created = addDays(c.closed, 3) <= today ? addDays(c.closed, 3) : c.closed;
      const sent = addDays(created, 2) <= today ? addDays(created, 2) : undefined;
      await insert(tekno, "eksik_beyan", {
        caseId: c.id,
        created,
        sent,
        items: [{ label: `Vaka #${c.id} kira farkı`, period: c.month, due: c.closed, amount: c.additional_rent, kind: "fark" }],
        turnoverGap: c.additional_turnover,
        reason: `Vaka #${c.id} denetimde doğrulandı`,
      });
    }
  }
  return count;
}

export async function seedExtras(sql: Sql, today: string) {
  const payments = await seedRentPayments(sql, today);
  if (payments) console.log(`  ${payments.toLocaleString("tr-TR")} kira faturası ve tahsilat kaydı`);
  const channels = await seedChannelSales(sql, today);
  if (channels) console.log(`  ${channels.toLocaleString("tr-TR")} omnikanal satış satırı`);
  const legal = await seedLegalFiles(sql, today);
  if (legal) console.log(`  ${legal} hukuki takip dosyası`);
  const evidence = await seedFieldEvidence(sql, today);
  if (evidence) console.log(`  ${evidence} saha kanıtı (telefon formu)`);
  const support = await seedSupport(sql, today);
  if (support) console.log(`  ${support} destek yazışması`);
}

/** Sabit "rastgele" UUID: aynı tohumdan aynı client_id (demo yeniden üretilince değişmesin). */
function seededUuid(seed: string) {
  const h = (n: number) => (hashString(`${seed}:${n}`) >>> 0).toString(16).padStart(8, "0");
  const x = `${h(1)}${h(2)}${h(3)}${h(4)}`;
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-a${x.slice(17, 20)}-${x.slice(20, 32)}`;
}

/**
 * Saha kanıtı örnekleri (telefondaki çevrimdışı form). AVM koordinatları kurgusal AVM'lerin ilçe merkezine yakın
 * noktalardır. Kuşak'ta fiş verilmeyen satış (SAH-1), Kahve Durağı'nda temiz gözlem, Defne'de konumu AVM'den uzak kayıt.
 */
async function seedFieldEvidence(sql: Sql, today: string) {
  await sql`update malls set lat = 40.99231, lon = 29.12447 where code = 'LAL' and lat is null`;
  await sql`update malls set lat = 38.46215, lon = 27.21641 where code = 'DEF' and lat is null`;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from field_evidence`;
  if (n > 0) return 0;
  const [auditor] = await sql<{ id: number }[]>`select id from users where email = 'denetci@avm.example.com'`;
  if (!auditor) return 0;
  const device = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
  const samples: { unit: string; daysAgo: number; time: string; minutes: number; kind: string; lat: number; lon: number; acc: number; checklist: Record<string, string>; counts: Record<string, number | null>; note: string; delayMin: number }[] = [
    {
      unit: "L-210",
      daysAgo: 6,
      time: "15:05",
      minutes: 45,
      kind: "kasa_kontrolu",
      lat: 40.99262,
      lon: 29.12398,
      acc: 18,
      checklist: { okc: "evet", fis: "hayir", pos_vkn: "evet", ikinci_kasa: "gozlenmedi", kampanya: "evet" },
      counts: { minutes: 45, visitors: 31, receipts: 9, observedSales: 7850 },
      note: "14:20-15:05 arası 9 satıştan 3'ünde fiş verilmedi; üçü de nakit ödemeydi ve kasa çekmecesi ÖKC açılmadan kullanıldı.",
      delayMin: 2,
    },
    {
      unit: "F-07",
      daysAgo: 3,
      time: "13:40",
      minutes: 60,
      kind: "gozlem",
      lat: 40.99205,
      lon: 29.12488,
      acc: 24,
      checklist: { okc: "evet", fis: "evet", pos_vkn: "evet", ikinci_kasa: "evet", kampanya: "evet" },
      counts: { minutes: 60, visitors: 118, receipts: 74, observedSales: 13420 },
      note: "Öğle yoğunluğu. Tüm satışlarda fiş verildi, POS slipleri kiracı unvanıyla basılıyor.",
      delayMin: 1,
    },
    {
      unit: "DF-04",
      daysAgo: 2,
      time: "19:10",
      minutes: 30,
      kind: "gozlem",
      lat: 38.44102,
      lon: 27.21955,
      acc: 35,
      checklist: { okc: "evet", fis: "evet", pos_vkn: "gozlenmedi", ikinci_kasa: "gozlenmedi", kampanya: "hayir" },
      counts: { minutes: 30, visitors: 42, receipts: 21, observedSales: 6150 },
      note: "Menüde kampanya fiyatı yok, kasada indirim uygulanıyor. Kayıt AVM dışında tamamlandı (konum farkı).",
      delayMin: 26 * 60,
    },
  ];
  let count = 0;
  for (const s of samples) {
    const lease = await leaseByUnit(sql, s.unit);
    if (!lease) continue;
    const [m] = await sql<{ lat: number; lon: number }[]>`select lat, lon from malls where id = ${lease.mall_id}`;
    const day = addDays(today, -s.daysAgo);
    const captured = new Date(`${day}T${s.time}:00+03:00`);
    const started = new Date(captured.getTime() - s.minutes * 60_000);
    const sent = new Date(captured.getTime() + s.delayMin * 60_000);
    const received = new Date(sent.getTime() + 2_000);
    const dist = m?.lat != null ? distanceM(s.lat, s.lon, m.lat, m.lon) : null;
    await sql`
      insert into field_evidence (client_id, mall_id, tenant_id, unit_id, lease_id, kind, started_at, captured_at, sent_at, received_at, clock_skew_sec,
                                  lat, lon, accuracy_m, distance_m, checklist, counts, note, photo_count, device, created_by)
      values (${seededUuid(`saha-${s.unit}`)}, ${lease.mall_id}, ${lease.tenant_id}, ${lease.unit_id}, ${lease.lease_id}, ${s.kind}, ${started.toISOString()}, ${captured.toISOString()}, ${sent.toISOString()}, ${received.toISOString()}, 2,
              ${s.lat}, ${s.lon}, ${s.acc}, ${dist}, ${JSON.stringify(s.checklist)}::jsonb, ${JSON.stringify(s.counts)}::jsonb, ${s.note}, 0, ${device}, ${auditor.id})`;
    count++;
  }
  return count;
}
