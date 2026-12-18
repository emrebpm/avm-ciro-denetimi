/**
 * Demo verisi üretici.
 *
 *   npm run db:seed        → şemayı sıfırlar, göçleri uygular, 2 yıllık demo verisini üretir ve analizi çalıştırır.
 *
 * Tüm değerler tohumlanmış rastgele sayılarla üretilir; her çalıştırmada aynı veri oluşur.
 * Veri, "bugün" = DEMO_TODAY (boşsa İstanbul'da bugünün tarihi) kabul edilerek bir gün öncesine kadar üretilir.
 * DEMO_TODAY boş bırakılan demo ortamında gece sıfırlaması veriyi her gün o güne göre yeniden üretir;
 * sunum senaryosu (S15) her zaman son beyan edilen aya düşer. Diğer senaryoların tarihleri 2026'ya sabittir.
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../../src/db/schema";
import { addDays, addMonths, dayOfWeek, eachDay, eachMonth, monthEnd, monthStart, todayIstanbul } from "../../src/lib/dates";
import { calculateRent, contractTurnover } from "../../src/domain/rent";
import { periodDueDate, periodEnd, periodMonths } from "../../src/domain/periods";
import { RULE_CATALOG } from "../../src/domain/rules/catalog";
import { seededRandom } from "../../src/domain/risk";
import { runAndStoreAnalysis, type AnyDb } from "../../src/server/services/analysis";
import { CATEGORIES, DEMO_PASSWORD, MALLS, TENANTS, type CategorySpec, type Scenario } from "./catalog";
import { buildCalendar, type CalendarEvent } from "./calendar";
import { DEMO_DATA_VERSION } from "./version";
import { seedChannelSales, seedExtras } from "./ekler";
import { seedAuditTests, seedObservations } from "./denetim-testleri";
import { demoWipeAllowed } from "./guard";


/** Demo sözleşmelerinde geç beyan cezası biçimleri (sırayla dağıtılır). */
const PENALTY_VARIANTS = [
  { late_penalty: "Aylık beyan süresinde verilmezse o ayın asgari kirasının %5'i oranında cezai şart", late_penalty_method: "oran", late_penalty_basis: "asgari_kira", late_penalty_rate: 0.05, late_penalty_amount: null, late_penalty_grace_days: 0, late_penalty_cap: null },
  { late_penalty: "Süresinde verilmeyen beyan için o ayın ciro kirasının %10'u cezai şart", late_penalty_method: "oran", late_penalty_basis: "ciro_kirasi", late_penalty_rate: 0.1, late_penalty_amount: null, late_penalty_grace_days: 0, late_penalty_cap: null },
  { late_penalty: "Gecikilen her gün için ödenecek toplam kiranın binde biri; ilk 2 gün uygulanmaz", late_penalty_method: "gunluk_oran", late_penalty_basis: "toplam_kira", late_penalty_rate: 0.001, late_penalty_amount: null, late_penalty_grace_days: 2, late_penalty_cap: null },
  { late_penalty: "Her geç beyan için 5.000 TL; 3 güne kadar gecikmede uygulanmaz", late_penalty_method: "sabit", late_penalty_basis: "asgari_kira", late_penalty_rate: null, late_penalty_amount: 5000, late_penalty_grace_days: 3, late_penalty_cap: null },
  { late_penalty: "Gecikilen her gün için 750 TL, ay başına en fazla 15.000 TL", late_penalty_method: "gunluk_sabit", late_penalty_basis: "asgari_kira", late_penalty_rate: null, late_penalty_amount: 750, late_penalty_grace_days: 0, late_penalty_cap: 15000 },
  { late_penalty: "Aylık beyan süresinde verilmezse o ayın asgari kirasının %5'i oranında cezai şart", late_penalty_method: "oran", late_penalty_basis: "asgari_kira", late_penalty_rate: 0.05, late_penalty_amount: null, late_penalty_grace_days: 0, late_penalty_cap: null },
];

const TODAY = todayIstanbul();
const START = "2025-01-01";
const END = addDays(TODAY, -1);
const EVIDENCE_FROM = "2025-07-01";
/** Kapanmış (kilitli) dönemlerin sonu: bugünden iki ay önceki ayın sonu (16.12.2026 için 31.10.2026). */
const LOCKED_UNTIL = monthEnd(addMonths(TODAY, -2));
/** Sunum senaryosu (S15): aylık beyan süresi geçmiş en son ay (16.12.2026 için Kasım 2026). */
const STORY_MONTH = [monthStart(addMonths(TODAY, -1)), monthStart(addMonths(TODAY, -2))].find((m) => periodDueDate("aylik", m) < TODAY)!;

const rnd = seededRandom(20261216);
const normal = () => {
  let u = 0;
  let v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const logn = (sigma: number) => Math.exp(sigma * normal() - (sigma * sigma) / 2);
const uni = (a: number, b: number) => a + (b - a) * rnd();
const r2 = (x: number) => Math.round(x * 100) / 100;
const yearsSince = (d: string) => (Date.parse(`${d}T00:00:00Z`) - Date.parse(`${START}T00:00:00Z`)) / (365.25 * 86_400_000);

type Row = Record<string, unknown>;
/** Drizzle, postgres.js istemcisinin json serileştiricisini devre dışı bıraktığı için JSON metin olarak gönderilir. */
const J = (x: unknown) => JSON.stringify(x);

async function bulk(sqlc: postgres.Sql, table: string, rows: Row[], chunk = 2000) {
  // postgres.js sütunları ilk satırdan alır: farklı sütunlu satırlar ayrı gruplarda yazılır (aksi hâlde alan düşer).
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = Object.keys(r).sort().join(",");
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  for (const g of groups.values())
    for (let i = 0; i < g.length; i += chunk) {
      const part = g.slice(i, i + chunk);
      await sqlc`insert into ${sqlc(table)} ${sqlc(part as never)}`;
    }
}

async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("DATABASE_OWNER_URL tanımlı değil");
  const t0 = Date.now();
  const sqlc = postgres(url, {
    max: 4,
    onnotice: () => {},
    connection: { TimeZone: "Europe/Istanbul" },
    types: { numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) } },
  });

  // Yanlışlıkla gerçek bir veritabanına karşı çalıştırılırsa hiçbir şey silmeden durur (gece sıfırlaması da buradan geçer).
  const wipe = await demoWipeAllowed(sqlc);
  if (!wipe.ok) {
    await sqlc.end();
    throw new Error(`Demo verisi yüklenmedi: ${wipe.reason}`);
  }
  console.log("• Şema sıfırlanıyor ve göçler uygulanıyor…");
  await sqlc.unsafe(`DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA IF EXISTS app CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;`);
  await migrate(drizzle(sqlc), { migrationsFolder: "./drizzle" });
  // Demo sürüm kaydı (yalnız demo veritabanında; scripts/hazirla.ts okur).
  await sqlc`create table demo_meta (version text not null, seeded_at timestamptz not null default now())`;

  /* ---------------- Organizasyon, AVM, kategori ---------------- */
  const [org] = await sqlc`insert into organizations (name, slug) values ('Demo Gayrimenkul Yönetim A.Ş.', 'demo') returning id`;
  const mallIds: Record<string, number> = {};
  for (const m of MALLS) {
    const [row] = await sqlc`insert into malls ${sqlc({ org_id: org.id, code: m.code, name: m.name, city: m.city, district: m.district, region: m.region, gla_m2: m.gla, opening_hours: "10:00-22:00", business_day_cutoff: "06:00" })} returning id`;
    mallIds[m.code] = row.id;
  }
  const catIds: Record<string, number> = {};
  for (const c of CATEGORIES) {
    const [row] = await sqlc`insert into categories ${sqlc({ code: c.code, name: c.name, ayd_code: c.aydCode, cpi_code: c.cpiCode })} returning id`;
    catIds[c.code] = row.id;
  }
  const catByCode = new Map(CATEGORIES.map((c) => [c.code, c]));

  /* ---------------- Takvim ve hava ---------------- */
  const events: CalendarEvent[] = buildCalendar(mallIds);
  await bulk(sqlc, "calendar_events", events.map((e) => ({ mall_id: e.mallId, kind: e.kind, name: e.name, start_date: e.start, end_date: e.end })));
  const days = eachDay(START, END);
  const flagsFor = (mallId: number, d: string) => {
    const f = { holiday: false, bayramFirst: false, arefe: false, school: false, campaign: 0, payday: false };
    for (const e of events) {
      if (e.mallId && e.mallId !== mallId) continue;
      if (d < e.start || d > e.end) continue;
      if (e.kind === "resmi_tatil" || e.kind === "bayram") f.holiday = true;
      if (e.kind === "bayram" && d === e.start) f.bayramFirst = true;
      if (e.kind === "arefe") f.arefe = true;
      if (e.kind === "okul_tatili") f.school = true;
      if (e.kind === "kampanya" || e.kind === "avm_etkinligi") f.campaign = Math.max(f.campaign, e.lift ?? 1.1);
      if (e.kind === "maas_gunu") f.payday = true;
    }
    return f;
  };

  /* ---------------- AVM günlük: hava, ziyaretçi, otopark ---------------- */
  console.log("• Ziyaretçi sayaçları, otopark ve hava durumu üretiliyor…");
  const DOW_F = [0.86, 0.83, 0.86, 0.92, 1.06, 1.38, 1.3];
  const MONTH_F = [0.93, 0.88, 0.95, 0.97, 1, 0.98, 1.03, 1.05, 0.96, 0.98, 1.06, 1.15];
  const HOUR_PROFILE = [0.035, 0.05, 0.065, 0.08, 0.09, 0.095, 0.1, 0.105, 0.11, 0.105, 0.09, 0.075]; // 10:00 - 21:00
  const footfallByMall = new Map<number, Map<string, number>>();
  const weatherRows: Row[] = [];
  const mallDailyRows: Row[] = [];
  const hourlyRows: Row[] = [];
  const dayFactor = new Map<string, number>(); // mallId|tarih → mağazalara yansıyan gün etkisi
  for (const m of MALLS) {
    const mallId = mallIds[m.code];
    const fmap = new Map<string, number>();
    for (const d of days) {
      const month = Number(d.slice(5, 7));
      const seasonal = Math.cos(((month - 7.5) / 12) * 2 * Math.PI);
      const tMax = r2((m.climate.tMax + m.climate.tMin) / 2 + ((m.climate.tMax - m.climate.tMin) / 2) * seasonal + normal() * 2.5);
      const rainProb = m.climate.rainSummer + (m.climate.rainWinter - m.climate.rainSummer) * (1 - (seasonal + 1) / 2);
      const precip = rnd() < rainProb ? r2(-Math.log(rnd()) * 6) : 0;
      const snow = precip > 0 && tMax < 4;
      weatherRows.push({ mall_id: mallId, date: d, temp_max: tMax, temp_min: r2(tMax - uni(6, 10)), precipitation_mm: precip, snow });

      const f = flagsFor(mallId, d);
      let factor = DOW_F[dayOfWeek(d)] * MONTH_F[month - 1] * Math.exp(0.012 * yearsSince(d));
      if (f.holiday) factor *= f.bayramFirst ? 0.75 : 1.12;
      if (f.arefe) factor *= 1.2;
      if (f.school && dayOfWeek(d) < 5) factor *= 1.1;
      if (f.campaign) factor *= f.campaign;
      if (f.payday) factor *= 1.04;
      if (precip > 2) factor *= 1.06;
      if (snow) factor *= 0.8;
      const footfall = Math.round(m.baseFootfall * factor * logn(0.05));
      fmap.set(d, footfall);
      dayFactor.set(`${mallId}|${d}`, footfall / m.baseFootfall);

      // Kapı ve saat kırılımı; arıza senaryoları
      let counterStatus = "normal";
      let recorded = 0;
      const gateShares = m.gates.length === 3 ? [0.52, 0.3, 0.18] : [0.62, 0.38];
      m.gates.forEach((gate, gi) => {
        const zeroGate = m.code === "LAL" && gate === "Metro Bağlantısı" && d === "2026-08-12";
        const frozenGate = m.code === "DEF" && gate === "Otopark" && d >= "2026-10-05" && d <= "2026-10-07";
        if (zeroGate) counterStatus = "sifir";
        if (frozenGate) counterStatus = "donmus";
        HOUR_PROFILE.forEach((share, h) => {
          let entries = Math.round(footfall * gateShares[gi] * share * logn(0.08));
          if (zeroGate) entries = 0;
          if (frozenGate) entries = 212;
          recorded += entries;
          const hour = String(10 + h).padStart(2, "0");
          hourlyRows.push({ mall_id: mallId, gate, hour_start: `${d}T${hour}:00:00+03:00`, entries, exits: Math.round(entries * uni(0.9, 1.02)) });
        });
      });
      mallDailyRows.push({ mall_id: mallId, date: d, footfall: recorded, parking_entries: Math.round(footfall * m.parkingShare * logn(0.06)), is_open: true, counter_status: counterStatus });
    }
    footfallByMall.set(mallId, fmap);
  }
  await bulk(sqlc, "weather_daily", weatherRows);
  await bulk(sqlc, "mall_daily", mallDailyRows);
  await bulk(sqlc, "footfall_hourly", hourlyRows, 4000);

  /* ---------------- Dış seriler: TÜFE ve AYD ---------------- */
  // TÜFE her ayın 3'ünde bir önceki ay için yayımlanır.
  const months = eachMonth(START, monthStart(addMonths(TODAY, Number(TODAY.slice(8, 10)) > 3 ? -1 : -2)));
  const cpiDefs: { code: string; name: string; annual: number; seasonal?: number[] }[] = [
    { code: "tufe_genel", name: "TÜFE (genel)", annual: 0.305 },
    { code: "tufe_giyim", name: "TÜFE giyim ve ayakkabı", annual: 0.15, seasonal: [-0.03, -0.02, 0.03, 0.05, 0.03, 0, -0.03, -0.02, 0.03, 0.05, 0.02, 0] },
    { code: "tufe_gida", name: "TÜFE gıda ve alkolsüz içecekler", annual: 0.31 },
    { code: "tufe_lokanta", name: "TÜFE lokanta ve oteller", annual: 0.38 },
    { code: "tufe_eglence", name: "TÜFE eğlence ve kültür", annual: 0.35 },
    { code: "tufe_ev", name: "TÜFE ev eşyası", annual: 0.25 },
  ];
  const seriesRows: Row[] = [];
  for (const def of cpiDefs) {
    const monthly = Math.pow(1 + def.annual, 1 / 12) - 1;
    let level = 1;
    const raw: number[] = [];
    months.forEach((m, i) => {
      if (i > 0) level *= 1 + monthly + (def.seasonal?.[Number(m.slice(5, 7)) - 1] ?? 0) + normal() * 0.003;
      raw.push(level);
    });
    const base2025 = raw.slice(0, 12).reduce((a, b) => a + b, 0) / 12;
    months.forEach((m, i) =>
      seriesRows.push({ code: def.code, name: def.name, period: m, value: Math.round((raw[i] / base2025) * 10000) / 100, source: "Demo verisi (TÜFE 2025=100 yapısında)", published_at: addDays(addMonths(m, 1), 2) }),
    );
  }
  const aydAnchor = { genel: 22436, istanbul: 27015, anadolu: 19384 };
  for (const [key, anchor] of Object.entries(aydAnchor)) {
    const aydMonths = eachMonth(START, "2026-10-01");
    aydMonths.forEach((m) => {
      const monthsBack = (2026 - Number(m.slice(0, 4))) * 12 + (10 - Number(m.slice(5, 7)));
      const v = anchor / Math.pow(1.273, monthsBack / 12) * (MONTH_F[Number(m.slice(5, 7)) - 1] / MONTH_F[9]) * logn(0.015);
      seriesRows.push({
        code: `ayd_m2_ciro_${key}`,
        name: `AYD m² başına aylık ciro (${key === "genel" ? "Türkiye" : key === "istanbul" ? "İstanbul" : "Anadolu"})`,
        period: m,
        // Ekim 2026: AYD'nin yayımladığı değer (endeks24.com, AYD AVM Endeksi Ekim 2026). Önceki aylar demo verisidir.
        value: m === "2026-10-01" ? anchor : Math.round(v),
        source: m === "2026-10-01" ? "AYD AVM Endeksi, Ekim 2026 (yayımlanan değer)" : "Demo verisi (Ekim 2026 değerinden geriye ölçeklendi)",
        published_at: addDays(addMonths(m, 1), 27),
      });
    });
  }
  await bulk(sqlc, "external_series", seriesRows);

  /* ---------------- Kiracı, marka, birim, sözleşme, cihaz ---------------- */
  console.log("• Kiracılar, sözleşmeler ve cihazlar oluşturuluyor…");
  type StoreCtx = {
    tenantId: number;
    tenantKey: string;
    brand: string;
    mallId: number;
    mallCode: string;
    unitId: number;
    leaseId: number;
    cat: CategorySpec;
    m2: number;
    pf: number;
    cash: number;
    refund: number;
    discount: number;
    basket: number;
    other: number;
    growth: number;
    z: boolean;
    pos: boolean;
    sc?: Scenario;
    opened: string;
    reconciliation: "aylik" | "yillik";
    devices: { id: number; share: number; zNo: number; cumulative: number }[];
    posDeviceId?: number;
    minRent2025: number;
    tiers: { from: number; rate: number }[];
    definition: schema.TurnoverDefinition;
  };
  const stores: StoreCtx[] = [];
  const tenantIds: Record<string, number> = {};
  let taxSeq = 1000;
  let contractSeq = 1;
  const rateByCat: Record<string, number> = { giyim: 0.09, ayakkabi: 0.09, spor: 0.08, yeme_icme: 0.11, market: 0.025, elektronik: 0.035, kozmetik: 0.08, aksesuar: 0.07, ev: 0.07, cocuk: 0.08, eglence: 0.1, hizmet: 0.08, kitap: 0.06 };
  for (const t of TENANTS) {
    const [tenant] = await sqlc`insert into tenants ${sqlc({ org_id: org.id, legal_name: t.legalName, tax_no: t.type === "sahis_sirketi" ? `1${String(taxSeq++).padStart(10, "0")}` : String(4000000000 + taxSeq++ * 7919).slice(0, 10), tax_office: t.taxOffice, tenant_type: t.type, contact_email: `finans@${t.key}.example.com` })} returning id`;
    tenantIds[t.key] = tenant.id;
    const [brand] = await sqlc`insert into brands ${sqlc({ tenant_id: tenant.id, name: t.brand, category_id: catIds[t.category] })} returning id`;
    const cat = catByCode.get(t.category)!;
    for (const st of t.stores) {
      const mallId = mallIds[st.mall];
      const mall = MALLS.find((m) => m.code === st.mall)!;
      const [unit] = await sqlc`insert into units ${sqlc({ mall_id: mallId, code: st.code, floor: st.floor, net_m2: st.m2, gross_m2: Math.round(st.m2 * 1.12), location_type: st.location ?? "standart" })} returning id`;
      const pf = st.pf ?? logn(0.16) * (st.location === "ana_giris" ? 1.08 : 1);
      const opened = st.opened ?? "2023-03-01";
      const expectedMonthly = cat.m2Sales * st.m2 * pf * mall.cityFactor;
      const rate = rateByCat[t.category];
      const minRent2025 = Math.round((expectedMonthly * rate * uni(0.72, 1.1)) / 100) * 100;
      const tiered = ["giyim", "elektronik", "yeme_icme"].includes(t.category) && st.m2 > 300;
      const tiers = tiered ? [{ from: 0, rate }, { from: Math.round(expectedMonthly * 1.6 / 100000) * 100000, rate: r2(rate + 0.02) }] : [{ from: 0, rate }];
      const definition: schema.TurnoverDefinition = { kdvHaric: true, iadeDusulur: true, indirimDusulur: true, hediyeKartiDahil: false, onlineSatisDahil: t.category === "giyim", personelSatisiDahil: false };
      const reconciliation = st.reconciliation ?? "aylik";
      // Geç beyan cezası her sözleşmede farklı yazılır: demo, desteklenen tüm biçimleri gösterir.
      const penalty = PENALTY_VARIANTS[contractSeq % PENALTY_VARIANTS.length];
      const [lease] = await sqlc`insert into leases ${sqlc({
        mall_id: mallId,
        tenant_id: tenant.id,
        brand_id: brand.id,
        unit_id: unit.id,
        contract_no: `${st.mall}-${String(contractSeq++).padStart(4, "0")}`,
        start_date: opened,
        end_date: st.opened ? "2031-05-31" : "2028-02-29",
        currency: "TRY",
        reconciliation,
        turnover_definition: J(definition),
        declaration_due_day: 10,
        audit_right: true,
        document_protocol: !!(st.z || st.pos),
        ...penalty,
      })} returning id`;
      // Ocak 2026'da TÜFE ile asgari kira artışı
      await bulk(sqlc, "lease_terms", [
        { lease_id: lease.id, mall_id: mallId, tenant_id: tenant.id, valid_from: opened, valid_to: "2025-12-31", min_rent_monthly: minRent2025, tiers: J(tiers), note: "Sözleşme başlangıç koşulları" },
        { lease_id: lease.id, mall_id: mallId, tenant_id: tenant.id, valid_from: "2026-01-01", valid_to: null, min_rent_monthly: Math.round(minRent2025 * 1.3 / 100) * 100, tiers: J(tiers.map((x) => ({ ...x, from: Math.round(x.from * 1.3) }))), note: "Yıllık TÜFE artışı (%30)" },
      ].filter((x) => x.valid_from <= (x.valid_to ?? "9999")));
      const nDevices = st.m2 < 200 ? 1 : st.m2 < 800 ? 2 : 3;
      const devs: StoreCtx["devices"] = [];
      const shares = Array.from({ length: nDevices }, () => uni(0.7, 1.3));
      const totalShare = shares.reduce((a, b) => a + b, 0);
      for (let k = 0; k < nDevices; k++) {
        const [dev] = await sqlc`insert into devices ${sqlc({ mall_id: mallId, tenant_id: tenant.id, unit_id: unit.id, kind: "okc", serial_no: `YN${st.mall}${String(unit.id).padStart(3, "0")}${k + 1}${Math.floor(uni(10000, 99999))}`, model: ["Ingenico Move/5000F", "Beko 300TR", "Hugin Tiger T300", "Profilo PF-T"][Math.floor(rnd() * 4)] })} returning id`;
        devs.push({ id: dev.id, share: shares[k] / totalShare, zNo: Math.floor(uni(800, 3200)), cumulative: Math.round(uni(4e6, 6e7)) });
      }
      const bank = ["Anadolu Bankası", "Marmara Bank", "Ege Katılım", "Boğaziçi Bankası"][Math.floor(rnd() * 4)];
      const [posDev] = await sqlc`insert into devices ${sqlc({ mall_id: mallId, tenant_id: tenant.id, unit_id: unit.id, kind: "banka_pos", serial_no: `POS-${unit.id}`, bank, terminal_id: `T${Math.floor(uni(10000000, 99999999))}` })} returning id`;
      stores.push({
        tenantId: tenant.id,
        tenantKey: t.key,
        brand: t.brand,
        mallId,
        mallCode: st.mall,
        unitId: unit.id,
        leaseId: lease.id,
        cat,
        m2: st.m2,
        pf,
        cash: cat.cash * logn(0.1),
        refund: cat.refund * uni(0.8, 1.2),
        discount: cat.discount * uni(0.8, 1.2),
        basket: cat.basket * uni(0.85, 1.15) * mall.cityFactor ** 0.5,
        other: cat.other * uni(0.8, 1.2),
        growth: 0.01 + normal() * 0.03,
        z: !!st.z,
        pos: !!st.pos,
        sc: st.sc,
        opened,
        reconciliation,
        devices: devs,
        posDeviceId: posDev.id,
        minRent2025,
        tiers,
        definition,
      });
    }
  }

  /* ---------------- Ciro (gerçek ve beyan), kanıt, faaliyet ---------------- */
  // Satış gün gün simüle edilir. Kiracı bunu aylık beyan eder; Z raporu ve banka POS gün sonu günlük gelir.
  console.log("• Aylık, 3 aylık ve yıllık beyanlar, Z raporları ve banka POS kayıtları üretiliyor…");
  type Sums = { gross: number; refunds: number; discounts: number; net: number; vat: number; cash: number; card: number; other: number; receipts: number };
  const zero = (): Sums => ({ gross: 0, refunds: 0, discounts: 0, net: 0, vat: 0, cash: 0, card: 0, other: 0, receipts: 0 });
  const declMonth = new Map<string, Sums>(); // unitId|ay → beyan edilen
  const truthMonth = new Map<string, Sums>(); // unitId|ay → gerçek (belgedeki)
  const addTo = (map: Map<string, Sums>, key: string, v: Omit<Sums, "gross">) => {
    const a = map.get(key) ?? zero();
    a.net += v.net;
    a.vat += v.vat;
    a.cash += v.cash;
    a.card += v.card;
    a.other += v.other;
    a.receipts += v.receipts;
    a.discounts += v.discounts;
    a.refunds += v.refunds;
    a.gross += v.net + v.refunds + v.discounts;
    map.set(key, a);
  };
  const zRows: Row[] = [];
  const posRows: Row[] = [];
  const activityRows: Row[] = [];
  const closureRows: Row[] = [];
  for (const s of stores) {
    const mall = MALLS.find((m) => m.code === s.mallCode)!;
    const baseDaily = (s.cat.m2Sales * s.m2 * s.pf * mall.cityFactor) / 30.4;
    if (s.sc === "tadilat") closureRows.push({ mall_id: s.mallId, tenant_id: s.tenantId, unit_id: s.unitId, start_date: "2026-02-02", end_date: "2026-02-22", reason: "tadilat", note: "Mağaza yenileme çalışması (AVM onaylı)" });
    for (const d of days) {
      const month = Number(d.slice(5, 7));
      const kwhBase = s.m2 * 0.32 * (s.cat.code === "yeme_icme" ? 2.2 : 1);
      if (d < s.opened) {
        continue;
      }
      const closed = s.sc === "tadilat" && d >= "2026-02-02" && d <= "2026-02-22";
      activityRows.push({ unit_id: s.unitId, mall_id: s.mallId, date: d, electricity_kwh: r2(kwhBase * (closed ? 0.7 : 1) * logn(0.1)), shutter_open_minutes: closed ? 0 : 720 });
      if (closed) continue;

      const t = yearsSince(d);
      const traffic = Math.pow(dayFactor.get(`${s.mallId}|${d}`)!, s.cat.elasticity);
      const infl = Math.pow(1 + s.cat.inflation, t);
      const flags = flagsFor(s.mallId, d);
      let campaignLift = 1;
      if (flags.campaign && ["elektronik", "giyim", "ayakkabi", "spor", "kozmetik"].includes(s.cat.code)) campaignLift = 1.12;
      // Yeni mağaza: ilk 3 ay rampa
      const ramp = s.sc === "yeni" ? Math.min(1, 0.6 + (0.4 * (Date.parse(d) - Date.parse(s.opened))) / (90 * 86_400_000)) : 1;
      const expectedNet = baseDaily * traffic * s.cat.season[month - 1] * infl * Math.exp(s.growth * t) * campaignLift * ramp * logn(0.1);
      const basketDay = s.basket * infl * logn(0.06) * (dayOfWeek(d) >= 5 ? 1.03 : 1);
      const receipts = Math.max(1, Math.round(expectedNet / basketDay));
      const net = r2(receipts * basketDay);
      const vat = r2(net * s.cat.vat);
      const collected = net + vat;
      const other = r2(collected * s.other * logn(0.15));
      const cash = r2(collected * s.cash * logn(0.08));
      const card = r2(collected - cash - other);
      const discounts = r2(net * s.discount * (flags.campaign ? 1.5 : 1) * logn(0.15));
      const refunds = r2(net * s.refund * logn(0.2));

      // Gerçek (belgedeki) değerler
      const truth = { net, vat, cash, card, other, receipts, discounts, refunds };
      // Beyan edilen değerler (senaryoya göre)
      const decl = { ...truth };
      const scale = (k: number) => {
        decl.net = r2(truth.net * k);
        decl.vat = r2(truth.vat * k);
        decl.cash = r2(truth.cash * k);
        decl.card = r2(truth.card * k);
        decl.other = r2(truth.other * k);
        decl.receipts = Math.round(truth.receipts * k);
        decl.discounts = r2(truth.discounts * k);
        decl.refunds = r2(truth.refunds * k);
      };
      let zSkip = false;
      let zCumExtra = 0;
      let posFactor = 1;
      if (s.sc === "nakit_eksik" && d >= "2026-03-01") {
        const hiddenCash = truth.cash * 0.55;
        const hiddenNet = hiddenCash / (1 + s.cat.vat);
        decl.cash = r2(truth.cash - hiddenCash);
        decl.net = r2(truth.net - hiddenNet);
        decl.vat = r2(decl.net * s.cat.vat);
        decl.card = r2(decl.net + decl.vat - decl.cash - decl.other);
        decl.receipts = Math.round(truth.receipts * (decl.net / truth.net));
        decl.discounts = r2(truth.discounts * (decl.net / truth.net));
        decl.refunds = r2(truth.refunds * (decl.net / truth.net));
      }
      if (s.sc === "pos_alti" && d >= "2026-07-01" && d <= "2026-09-30") scale(0.8);
      if (s.sc === "z_eksik" && d >= "2026-10-01" && d <= "2026-10-31") {
        scale(0.88);
        if (["2026-10-04", "2026-10-11", "2026-10-18", "2026-10-25"].includes(d)) {
          zSkip = true;
          scale(0.4);
        }
      }
      if (s.sc === "donem_farki" && d >= "2026-05-01") scale(0.93);
      // S15: son beyan edilen ayda satışların ~%20'si beyana girmedi (Z raporları ve banka POS gerçeği gösterir)
      if (s.sc === "son_ay_eksik" && monthStart(d) === STORY_MONTH) scale(0.8);
      if (s.sc === "yillik_fark" && d <= "2025-12-31") scale(0.93);
      if (s.sc === "okc_disi_pos" && d >= "2026-08-01") posFactor = 1.1;
      if (s.sc === "iade_yuksek" && d >= "2026-06-01") {
        const fake = truth.net * 0.12;
        decl.refunds = r2(truth.refunds + fake);
        decl.net = r2(truth.net - fake);
        decl.vat = r2(decl.net * s.cat.vat);
        const k = decl.net / truth.net;
        decl.cash = r2(truth.cash * k);
        decl.other = r2(truth.other * k);
        decl.card = r2(decl.net + decl.vat - decl.cash - decl.other);
      }
      if (s.sc === "gec_beyan" && d >= "2026-11-01" && d <= "2026-11-30") {
        if (["2026-11-02", "2026-11-05", "2026-11-09", "2026-11-13", "2026-11-18", "2026-11-22", "2026-11-26"].includes(d)) decl.receipts = Math.round(truth.receipts * 0.85);
      }
      if (s.sc === "kumulatif" && ["2026-09-12", "2026-09-26"].includes(d)) zCumExtra = r2(truth.net * 0.35 * (1 + s.cat.vat));

      addTo(declMonth, `${s.unitId}|${monthStart(d)}`, decl);
      addTo(truthMonth, `${s.unitId}|${monthStart(d)}`, truth);

      // Kanıt kayıtları (Temmuz 2025'ten itibaren)
      if (d < EVIDENCE_FROM) continue;
      if (s.z && !zSkip) {
        let accNet = 0;
        let accReceipts = 0;
        s.devices.forEach((dev, i) => {
          const last = i === s.devices.length - 1;
          const share = dev.share;
          const dNet = last ? r2(truth.net - accNet) : r2(truth.net * share);
          const dReceipts = last ? truth.receipts - accReceipts : Math.round(truth.receipts * share);
          accNet = r2(accNet + dNet);
          accReceipts += dReceipts;
          const dVat = r2(dNet * s.cat.vat);
          dev.zNo += 1;
          dev.cumulative = r2(dev.cumulative + dNet + dVat + (i === 0 ? zCumExtra : 0));
          zRows.push({
            mall_id: s.mallId,
            tenant_id: s.tenantId,
            unit_id: s.unitId,
            device_id: dev.id,
            kind: "z_raporu",
            business_date: d,
            z_no: dev.zNo,
            cumulative_total: dev.cumulative,
            net_total: dNet,
            vat_total: dVat,
            card_total: r2(truth.card * (dNet / truth.net)),
            cash_total: r2(truth.cash * (dNet / truth.net)),
            other_total: r2(truth.other * (dNet / truth.net)),
            receipt_count: dReceipts,
            cancel_count: Math.floor(rnd() * 3),
            source: s.tenantKey === "bereket" ? "api" : "yukleme",
            format_version: d >= "2027-01-01" ? "GIB-2027" : "GIB-2024",
          });
        });
      } else if (s.z && zSkip) {
        // Z raporu verilmeyen günlerde cihaz numarası yine de ilerler (rapor alınmış ama paylaşılmamış)
        for (const dev of s.devices) {
          dev.zNo += 1;
          dev.cumulative = r2(dev.cumulative + truth.net * dev.share * (1 + s.cat.vat));
        }
      }
      if (s.pos) {
        const posCard = r2(truth.card * posFactor * (1 + normal() * 0.0015));
        posRows.push({
          mall_id: s.mallId,
          tenant_id: s.tenantId,
          unit_id: s.unitId,
          device_id: s.posDeviceId,
          kind: "pos_gun_sonu",
          business_date: d,
          card_total: posCard,
          txn_count: Math.round(truth.receipts * (1 - s.cash) * 0.97),
          refund_total: r2(truth.refunds * 0.6 * (1 + s.cat.vat)),
          source: s.tenantKey === "bereket" || s.tenantKey === "perde" ? "api" : "yukleme",
        });
      }
    }
  }
  /* Beyanlar: aylık (her ay), 3 aylık (çeyrek sonu), yıllık (YMM onaylı). Yalnız son günü geçmiş dönemler. */
  const salesRows: Row[] = [];
  const at = (date: string, hourFrom = 9, hourTo = 18) =>
    `${date}T${String(hourFrom + Math.floor(rnd() * (hourTo - hourFrom))).padStart(2, "0")}:${String(Math.floor(rnd() * 60)).padStart(2, "0")}:00+03:00`;
  const submittedFor = (due: string, late: boolean) => {
    const d = late ? addDays(due, 1 + Math.floor(rnd() * 6)) : addDays(due, -Math.floor(rnd() * 9));
    return at(d < TODAY ? d : addDays(TODAY, -1));
  };
  const lateMonths = new Set(["2026-06-01", "2026-08-01", "2026-09-01", "2026-11-01"]);
  const sumOf = (list: (Sums | undefined)[]) => {
    const a = zero();
    for (const x of list) if (x) for (const k of Object.keys(a) as (keyof Sums)[]) a[k] += x[k];
    return a;
  };
  const toRow = (st: StoreCtx, type: "aylik" | "uc_aylik" | "yillik", start: string, v: Sums, late: boolean, source: string, note: string | null = null) => {
    const net = r2(v.net);
    const refunds = r2(v.refunds);
    const discounts = r2(v.discounts);
    const vat = r2(v.vat);
    const cash = r2(v.cash);
    const other = r2(v.other);
    return {
      mall_id: st.mallId,
      tenant_id: st.tenantId,
      unit_id: st.unitId,
      lease_id: st.leaseId,
      period_type: type,
      period_start: start,
      period_end: periodEnd(type, start),
      gross: r2(net + refunds + discounts),
      refunds,
      discounts,
      net,
      vat,
      cash,
      card: r2(net + vat - cash - other),
      other,
      receipt_count: Math.round(v.receipts),
      source,
      status: periodEnd(type, start) <= LOCKED_UNTIL ? "kilitli" : "gonderildi",
      version: 1,
      is_current: true,
      is_late: late,
      submitted_at: submittedFor(periodDueDate(type, start), late),
      note,
    };
  };
  for (const s of stores) {
    const src = () => (s.tenantKey === "bereket" || s.tenantKey === "perde" ? "api" : rnd() < 0.3 ? "excel" : "portal");
    const months = eachMonth(START, END).filter((m) => periodDueDate("aylik", m) < TODAY && declMonth.has(`${s.unitId}|${m}`));
    for (const m of months) {
      // S6: faal mağaza Kasım 2026 beyanını vermedi
      if (s.sc === "sifir_gun" && m === "2026-11-01") continue;
      const late = s.sc === "gec_beyan" ? lateMonths.has(m) : rnd() < 0.03;
      salesRows.push(toRow(s, "aylik", m, declMonth.get(`${s.unitId}|${m}`)!, late, src()));
    }
    for (const q of eachMonth(START, END).filter((m) => ["01", "04", "07", "10"].includes(m.slice(5, 7)))) {
      if (periodDueDate("uc_aylik", q) >= TODAY) continue;
      const ms = periodMonths("uc_aylik", q);
      if (!ms.some((m) => declMonth.has(`${s.unitId}|${m}`))) continue;
      // S4: aylık beyanlar düşük, 3 aylık beyan muhasebe kayıtlarındaki gerçeği gösteriyor
      const honest = s.sc === "donem_farki" && q >= "2026-04-01";
      const v = sumOf(ms.map((m) => (honest ? truthMonth : declMonth).get(`${s.unitId}|${m}`)));
      salesRows.push(toRow(s, "uc_aylik", q, v, rnd() < 0.05, src() === "api" ? "api" : "portal"));
    }
    const ms2025 = periodMonths("yillik", "2025-01-01");
    if (ms2025.some((m) => declMonth.has(`${s.unitId}|${m}`)) && periodDueDate("yillik", "2025-01-01") < TODAY) {
      // S14: YMM onaylı yıllık beyan aylıkların toplamından yüksek
      const v = sumOf(ms2025.map((m) => (s.sc === "yillik_fark" ? truthMonth : declMonth).get(`${s.unitId}|${m}`)));
      salesRows.push(toRow(s, "yillik", "2025-01-01", v, rnd() < 0.05, "portal", "YMM tasdik raporu ekli"));
    }
  }
  await bulk(sqlc, "declarations", salesRows);
  await bulk(sqlc, "evidence", zRows);
  await bulk(sqlc, "evidence", posRows);
  await bulk(sqlc, "unit_activity_daily", activityRows, 4000);
  await bulk(sqlc, "unit_closures", closureRows);
  console.log(`  ${salesRows.length.toLocaleString("tr-TR")} dönem beyanı, ${zRows.length.toLocaleString("tr-TR")} Z raporu, ${posRows.length.toLocaleString("tr-TR")} POS gün sonu`);

  /* ---------------- Kurallar ---------------- */
  await bulk(
    sqlc,
    "rules",
    RULE_CATALOG.map((r) => ({
      code: r.code,
      name: r.name,
      description: r.description,
      data_sources: r.dataSources,
      certainty: r.certainty,
      action: r.action,
      phase: r.phase,
      enabled: r.phase === "MVP",
      weight: r.weight,
      // Pilot kalibrasyonu: R25 ima edilen açık eşiği %5 → %10 (doğal nakit payı farkları yanlış alarm üretiyordu)
      params: J(r.params),
      param_labels: J(r.paramLabels),
      version: r.code === "R09" || r.code === "R25" ? 2 : 1,
    })),
  );

  /* ---------------- Kullanıcılar ---------------- */
  console.log("• Kullanıcılar ve demo kayıtları oluşturuluyor…");
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const mk = (u: Partial<Row> & { email: string; name: string; role: string }) => ({
    org_id: org.id,
    tenant_id: null,
    unit_ids: null,
    mall_ids: null,
    title: null,
    password_hash: hash,
    is_active: true,
    mfa_enabled: false,
    ...u,
  });
  const moda = stores.filter((s) => s.tenantKey === "modakuzey");
  const vadiLal = stores.find((s) => s.tenantKey === "vadi" && s.mallCode === "LAL")!;
  const userRows = [
    mk({ email: "admin@avm.example.com", name: "Selin Aksoy", title: "Sistem yöneticisi", role: "sistem_yoneticisi", mfa_enabled: true }),
    mk({ email: "yonetim@avm.example.com", name: "Murat Erden", title: "Genel müdür", role: "avm_yonetimi", mfa_enabled: true }),
    mk({ email: "finans@avm.example.com", name: "Deniz Uslu", title: "Kiralama ve finans müdürü", role: "finans", mfa_enabled: true }),
    mk({ email: "denetci@avm.example.com", name: "Ece Tunalı", title: "Ciro kontrol uzmanı", role: "denetci", mfa_enabled: true }),
    mk({ email: "analist@avm.example.com", name: "Kerem Ateş", title: "Veri analisti", role: "analist", mfa_enabled: true }),
    mk({ email: "lalezar@avm.example.com", name: "Burcu Kılınç", title: "Lalezar AVM müdürü", role: "avm_yonetimi", mall_ids: [mallIds.LAL] }),
    mk({ email: "magaza@modakuzey.example.com", name: "Onur Demirtaş", title: "Mağaza müdürü (Lalezar)", role: "kiraci_magaza", tenant_id: tenantIds.modakuzey, unit_ids: [moda.find((s) => s.mallCode === "LAL")!.unitId], mall_ids: [mallIds.LAL] }),
    mk({ email: "merkez@modakuzey.example.com", name: "Zeynep Arslan", title: "Finans uzmanı (merkez)", role: "kiraci_merkez", tenant_id: tenantIds.modakuzey }),
    // Sunum senaryosu: denetçinin belge talebini kiracı tarafında yanıtlayan kullanıcı
    mk({ email: "magaza@vadi.example.com", name: "Cem Aydın", title: "Mağaza müdürü (Lalezar)", role: "kiraci_magaza", tenant_id: tenantIds.vadi, unit_ids: [vadiLal.unitId], mall_ids: [mallIds.LAL] }),
    mk({ email: "merkez@bereket.example.com", name: "Hakan Özdemir", title: "Muhasebe şefi (merkez)", role: "kiraci_merkez", tenant_id: tenantIds.bereket }),
    mk({ email: "ymm@denetim.example.com", name: "Levent Karaca", title: "Yeminli mali müşavir", role: "dis_denetci", tenant_id: tenantIds.modakuzey }),
  ];
  const insertedUsers = await sqlc`insert into users ${sqlc(userRows as never)} returning id, email`;
  const uid = (email: string) => insertedUsers.find((u) => u.email === email)!.id as number;

  /* ---------------- Düzeltme talepleri ---------------- */
  const burger = stores.find((s) => s.tenantKey === "burger")!;
  const burgerDecl = await sqlc`select id, period_start, net, receipt_count from declarations where unit_id = ${burger.unitId} and period_type = 'aylik' and period_start in ('2026-10-01', '2026-11-01') order by period_start`;
  await bulk(sqlc, "correction_requests", [
    { mall_id: burger.mallId, tenant_id: burger.tenantId, unit_id: burger.unitId, declaration_id: burgerDecl[1].id, period_start: burgerDecl[1].period_start, requested: J({ net: r2(burgerDecl[1].net * 1.02), receiptCount: burgerDecl[1].receipt_count + 140 }), reason: "Akşam vardiyasının ikinci kasası üç gün ay sonu toplamına eklenmemiş.", status: "beklemede", requested_at: "2026-12-14T10:12:00+03:00" },
    { mall_id: burger.mallId, tenant_id: burger.tenantId, unit_id: burger.unitId, declaration_id: burgerDecl[0].id, period_start: burgerDecl[0].period_start, requested: J({ net: r2(burgerDecl[0].net * 0.99) }), reason: "İptal edilen toplu sipariş düşülmemiş.", status: "beklemede", requested_at: "2026-11-24T16:40:00+03:00" },
  ]);
  // Onaylanmış geçmiş düzeltme: sürüm 2
  const vadi = stores.find((s) => s.tenantKey === "vadi" && s.mallCode === "LAL")!;
  const [v1] = await sqlc`select * from declarations where unit_id = ${vadi.unitId} and period_type = 'aylik' and period_start = '2026-09-01'`;
  if (v1) {
    await sqlc`update declarations set is_current = false where id = ${v1.id}`;
    const { id: _id, ...rest } = v1;
    void _id;
    await sqlc`insert into declarations ${sqlc({ ...rest, version: 2, is_current: true, source: "duzeltme", net: r2(v1.net + 42000), gross: r2(v1.gross + 42000), vat: r2(v1.vat + 4200), card: r2(v1.card + 46200), submitted_at: "2026-10-16T11:05:00+03:00", note: "Onaylı düzeltme: mağazadan teslim e-ticaret satışları eklendi" } as never)}`;
    await bulk(sqlc, "correction_requests", [
      { mall_id: vadi.mallId, tenant_id: vadi.tenantId, unit_id: vadi.unitId, declaration_id: v1.id, period_start: "2026-09-01", requested: J({ net: r2(v1.net + 42000) }), reason: "Mağazadan teslim online siparişler eklenmemişti.", attachment_name: "eylul_2026_siparis_dokumu.pdf", status: "onaylandi", requested_by: null, requested_at: "2026-10-14T09:30:00+03:00", decided_by: uid("finans@avm.example.com"), decided_at: "2026-10-16T11:05:00+03:00", decision_note: "Z raporları ve sipariş dökümüyle teyit edildi." },
    ]);
  }

  /* ---------------- Analiz ---------------- */
  console.log("• Saha testleri ve belge mutabakatı örnekleri oluşturuluyor…");
  const auditTests = await seedAuditTests(sqlc, TODAY);
  if (auditTests) console.log(`  ${auditTests.ziyaret} gizli müşteri ziyareti, ${auditTests.gorusme} görüşme, ${auditTests.belge} belge, ${auditTests.banka} banka satırı`);

  // Omnikanal dökümü analizden önce girilir: R50 (beyan dışında kalan kanal satışı) denetim masasına ve risk skoruna girsin.
  const channelRows = await seedChannelSales(sqlc, TODAY);
  if (channelRows) console.log(`  ${channelRows.toLocaleString("tr-TR")} omnikanal satış satırı`);

  console.log("• Tahmin, kural ve risk analizi çalıştırılıyor…");
  const db = drizzle(sqlc, { schema, casing: "snake_case" }) as unknown as AnyDb;
  const analysisOpts = { fromMonth: "2025-07-01", toMonth: STORY_MONTH, lastDataDate: END, triggeredBy: uid("analist@avm.example.com") };
  let result = await runAndStoreAnalysis(db, org.id, analysisOpts);
  // Tam gün gözlemi regresyonun mevsim etkilerini kullanır: ilk analizden sonra girilir, analiz yeniden çalışır
  // ve ilk çalıştırma silinir (demo veritabanında tek analiz sürümü kalır).
  const observations = await seedObservations(sqlc, TODAY);
  if (observations) {
    const first = result.runId;
    result = await runAndStoreAnalysis(db, org.id, analysisOpts);
    for (const t of ["test_results", "findings", "risk_scores", "forecasts_monthly"]) await sqlc`delete from ${sqlc(t)} where run_id = ${first}`;
    await sqlc`delete from analysis_runs where id = ${first}`;
    console.log(`  ${observations} tam gün satış gözlemi`);
  }
  const { regresyon, ...stats } = result.stats as Record<string, unknown> & { regresyon?: { dogrulama?: unknown } };
  console.log(`  Çalıştırma #${result.runId}: ${result.findings} bulgu, ${result.risks} risk skoru`, { ...stats, regresyon: regresyon?.dogrulama });

  /* ---------------- Tahakkuklar ---------------- */
  console.log("• Ciro kirası tahakkukları hesaplanıyor…");
  const monthlyAgg = await sqlc`
    select lease_id, period_type::text as type, period_start::text as month, net::float8 as net, refunds::float8 as refunds, discounts::float8 as discounts
    from declarations where is_current and period_type in ('aylik', 'yillik')`;
  const aggMap = new Map(monthlyAgg.filter((r) => r.type === "aylik").map((r) => [`${r.lease_id}|${r.month}`, r]));
  const yearlyMap = new Map(monthlyAgg.filter((r) => r.type === "yillik").map((r) => [`${r.lease_id}|${r.month.slice(0, 4)}`, r]));
  const accrualRows: Row[] = [];
  const lastClosed = monthStart(addMonths(TODAY, -1));
  for (const s of stores) {
    const annual = new Map<string, { turnover: number; minRent: number; invoiced: number }>();
    for (const m of eachMonth(START, lastClosed)) {
      const a = aggMap.get(`${s.leaseId}|${m}`);
      const minRent = m >= "2026-01-01" ? Math.round(s.minRent2025 * 1.3 / 100) * 100 : s.minRent2025;
      if (!a) {
        // Beyan gelmedi: sözleşme yürürlükteyse asgari kira yine tahakkuk eder; ciro kirası beyanı bekler.
        if (monthEnd(m) < s.opened) continue;
        accrualRows.push({
          mall_id: s.mallId, tenant_id: s.tenantId, lease_id: s.leaseId, unit_id: s.unitId, kind: "aylik",
          period_start: m, period_end: monthEnd(m), turnover: 0, min_rent: minRent, turnover_rent: 0, payable_rent: minRent,
          additional_rent: 0, declaration_missing: true, status: "taslak",
        });
        continue;
      }
      const tiers = m >= "2026-01-01" ? s.tiers.map((x) => ({ ...x, from: Math.round(x.from * 1.3) })) : s.tiers;
      const turnover = contractTurnover({ net: a.net, refunds: a.refunds, discounts: a.discounts }, s.definition);
      const calc = calculateRent(turnover, minRent, tiers);
      const yearly = s.reconciliation === "yillik";
      const payable = yearly ? minRent : calc.payableRent;
      const status = m < "2026-11-01" ? "aktarildi" : "taslak";
      accrualRows.push({
        mall_id: s.mallId,
        tenant_id: s.tenantId,
        lease_id: s.leaseId,
        unit_id: s.unitId,
        kind: "aylik",
        period_start: m,
        period_end: monthEnd(m),
        turnover: calc.turnover,
        min_rent: minRent,
        turnover_rent: calc.turnoverRent,
        payable_rent: payable,
        additional_rent: yearly ? 0 : calc.additionalRent,
        status,
        erp_ref: status === "aktarildi" ? `ERP-${m.slice(0, 7).replace("-", "")}-${s.mallCode}` : null,
        approved_by: status === "aktarildi" ? uid("finans@avm.example.com") : null,
        approved_at: status === "aktarildi" ? `${addDays(monthEnd(m), 5)}T10:00:00+03:00` : null,
        exported_at: status === "aktarildi" ? `${addDays(monthEnd(m), 6)}T09:00:00+03:00` : null,
      });
      const y = m.slice(0, 4);
      const acc = annual.get(y) ?? { turnover: 0, minRent: 0, invoiced: 0 };
      acc.turnover += turnover;
      acc.minRent += minRent;
      acc.invoiced += payable;
      annual.set(y, acc);
    }
    const y2025 = annual.get("2025");
    if (s.reconciliation === "yillik" && y2025) {
      // Yıl sonu mutabakatı YMM onaylı yıllık beyana göre yapılır (yoksa aylıkların toplamı).
      const yd = yearlyMap.get(`${s.leaseId}|2025`);
      const yTurnover = yd ? contractTurnover({ net: yd.net, refunds: yd.refunds, discounts: yd.discounts }, s.definition) : y2025.turnover;
      const calc = calculateRent(yTurnover, y2025.minRent, s.tiers, 12);
      accrualRows.push({
        mall_id: s.mallId,
        tenant_id: s.tenantId,
        lease_id: s.leaseId,
        unit_id: s.unitId,
        kind: "yil_sonu",
        period_start: "2025-01-01",
        period_end: "2025-12-31",
        turnover: calc.turnover,
        min_rent: calc.minRent,
        turnover_rent: calc.turnoverRent,
        payable_rent: calc.payableRent,
        additional_rent: r2(Math.max(0, calc.payableRent - y2025.invoiced)),
        already_invoiced: r2(y2025.invoiced),
        status: "aktarildi",
        erp_ref: `ERP-2025-YS-${s.mallCode}`,
        approved_by: uid("finans@avm.example.com"),
        approved_at: "2026-01-20T10:00:00+03:00",
        exported_at: "2026-01-21T09:00:00+03:00",
      });
    }
  }
  await bulk(sqlc, "accruals", accrualRows);

  /* ---------------- Vakalar ---------------- */
  console.log("• Örnek denetim vakaları oluşturuluyor…");
  const denetci = uid("denetci@avm.example.com");
  const risk = async (unitId: number, month: string) => {
    const [r] = await sqlc`select probability, est_rent_loss, est_turnover_gap from risk_scores where run_id = ${result.runId} and unit_id = ${unitId} and month = ${month}`;
    return r ?? { probability: null, est_rent_loss: null, est_turnover_gap: 0 };
  };
  const by = (key: string, mall?: string) => stores.find((s) => s.tenantKey === key && (!mall || s.mallCode === mall))!;
  const createCase = async (args: {
    store: StoreCtx;
    month: string;
    monthTo?: string;
    title: string;
    status: string;
    origin: string;
    openedAt: string;
    events: { kind: string; body: string; at: string; by?: number | null; data?: Row }[];
    decision?: string;
    decisionNote?: string;
    additionalTurnover?: number;
    additionalRent?: number;
    closedAt?: string;
  }) => {
    const rk = await risk(args.store.unitId, args.month);
    const [c] = await sqlc`insert into cases ${sqlc({
      mall_id: args.store.mallId,
      tenant_id: args.store.tenantId,
      unit_id: args.store.unitId,
      lease_id: args.store.leaseId,
      month: args.month,
      month_to: args.monthTo ?? null,
      title: args.title,
      status: args.status,
      origin: args.origin,
      risk_probability: rk.probability,
      est_rent_loss: rk.est_rent_loss,
      assigned_to: denetci,
      opened_by: denetci,
      opened_at: args.openedAt,
      closed_at: args.closedAt ?? null,
      decision: args.decision ?? null,
      decision_note: args.decisionNote ?? null,
      additional_turnover: args.additionalTurnover ?? null,
      additional_rent: args.additionalRent ?? null,
    })} returning id`;
    await bulk(sqlc, "case_events", args.events.map((e) => ({ case_id: c.id, mall_id: args.store.mallId, tenant_id: args.store.tenantId, kind: e.kind, body: e.body, data: J(e.data ?? {}), created_by: e.by === undefined ? denetci : e.by, created_at: e.at })));
    return c.id as number;
  };

  // TeknoNokta: doğrulanan ek ciro modelden değil belgeden gelir. Banka POS gün sonu kart tahsilatının beyandaki
  // kart tahsilatını aştığı kısım (KDV hariç) ay ay hesaplanır; ek kira her ayın kademeli oranıyla bulunur.
  const tekno = by("teknonokta");
  const teknoPos = await sqlc`select to_char(business_date, 'YYYY-MM-01') as m, sum(card_total)::float8 as pos from evidence
    where unit_id = ${tekno.unitId} and kind = 'pos_gun_sonu' and business_date between '2026-07-01' and '2026-09-30' group by 1`;
  const teknoDecl = await sqlc`select period_start::text as m, net::float8 as net, vat::float8 as vat, card::float8 as card from declarations
    where unit_id = ${tekno.unitId} and period_type = 'aylik' and is_current and period_start between '2026-07-01' and '2026-09-01'`;
  let teknoAddTurnover = 0;
  let teknoAddRent = 0;
  for (const d of teknoDecl) {
    const pos = Number(teknoPos.find((p) => p.m === d.m)?.pos ?? 0);
    const excess = Math.max(0, pos - d.card) / (1 + (d.net > 0 ? d.vat / d.net : 0.2));
    const tiers = tekno.tiers.map((x) => ({ ...x, from: Math.round(x.from * 1.3) }));
    const minRent = Math.round(tekno.minRent2025 * 1.3 / 100) * 100;
    teknoAddTurnover += excess;
    teknoAddRent += calculateRent(d.net + excess, minRent, tiers).payableRent - calculateRent(d.net, minRent, tiers).payableRent;
  }
  teknoAddTurnover = r2(teknoAddTurnover);
  teknoAddRent = r2(teknoAddRent);
  const teknoBasis = "Banka POS gün sonu raporları (Temmuz–Eylül 2026) ve kiracının ikinci kasa satış dökümü";
  const c1 = await createCase({
    store: tekno,
    month: "2026-07-01",
    monthTo: "2026-09-01",
    title: "Banka POS kart tahsilatı beyanı aşıyor (Temmuz–Eylül 2026)",
    status: "kapandi",
    origin: "risk_skoru",
    openedAt: "2026-10-03T09:20:00+03:00",
    closedAt: "2026-11-18T16:45:00+03:00",
    decision: "dogrulandi",
    decisionNote: `Kiracı, kampanya döneminde ikinci kasadaki satışların beyana eklenmediğini kabul etti. Doğrulanan tutar, banka POS kart tahsilatının beyandaki kart tahsilatını aşan kısmıdır (KDV hariç). Dayanak: ${teknoBasis}.`,
    additionalTurnover: teknoAddTurnover,
    additionalRent: teknoAddRent,
    events: [
      { kind: "olusturuldu", body: "Vaka risk puanından açıldı (R01, kesin bulgu; Temmuz, Ağustos ve Eylül 2026).", at: "2026-10-03T09:20:00+03:00" },
      { kind: "belge_talebi", body: "Temmuz–Eylül 2026 banka POS gün sonu raporları ve aynı döneme ait satış dökümü istendi.", at: "2026-10-03T09:35:00+03:00", data: { items: ["pos_ekstresi", "z_raporlari"], dueDate: "2026-10-17" } },
      { kind: "kiraci_yaniti", body: "Kiracı banka POS ekstrelerini ve ikinci kasaya ait satış dökümünü yükledi.", at: "2026-10-14T15:10:00+03:00", by: null },
      { kind: "karar", body: `Bulgu doğrulandı. Ek ciro ${teknoAddTurnover.toLocaleString("tr-TR")}\u00a0₺ (KDV hariç), ek ciro kirası ${teknoAddRent.toLocaleString("tr-TR")}\u00a0₺.\nDayanak: ${teknoBasis}`, at: "2026-11-18T16:45:00+03:00", data: { decision: "dogrulandi", additionalTurnover: teknoAddTurnover, additionalRent: teknoAddRent, basis: teknoBasis } },
    ],
  });
  await bulk(sqlc, "accruals", [
    { mall_id: tekno.mallId, tenant_id: tekno.tenantId, lease_id: tekno.leaseId, unit_id: tekno.unitId, kind: "denetim_farki", period_start: "2026-07-01", period_end: "2026-09-30", turnover: teknoAddTurnover, min_rent: 0, turnover_rent: teknoAddRent, payable_rent: teknoAddRent, additional_rent: teknoAddRent, status: "aktarildi", case_id: c1, approved_by: uid("finans@avm.example.com"), approved_at: "2026-11-20T11:00:00+03:00", erp_ref: `ERP-VAKA-${c1}`, exported_at: "2026-11-20T15:30:00+03:00", origin: "vaka" },
  ]);

  const lezzet = by("lezzet");
  const c2 = await createCase({
    store: lezzet,
    month: "2026-10-01",
    title: "Z raporu numaralarında boşluk ve Z toplamının altında beyan (Ekim 2026)",
    status: "belge_istendi",
    origin: "risk_skoru",
    openedAt: "2026-11-06T10:05:00+03:00",
    events: [
      { kind: "olusturuldu", body: "Vaka risk puanından açıldı (R04 ve R02, kesin bulgu).", at: "2026-11-06T10:05:00+03:00" },
      { kind: "belge_talebi", body: "Eksik günlerin Z raporları ve 01.10.2026–31.10.2026 mali hafıza raporu istendi.", at: "2026-11-06T10:20:00+03:00" },
    ],
  });
  await bulk(sqlc, "document_requests", [
    { case_id: c2, mall_id: lezzet.mallId, tenant_id: lezzet.tenantId, unit_id: lezzet.unitId, items: J(["4, 11, 18 ve 25 Ekim 2026 Z raporları", "01.10.2026–31.10.2026 mali hafıza raporu"]), message: "Ekim 2026 beyanlarınızın belgelerle eşleştirilmesi için aşağıdaki raporları paylaşmanızı rica ederiz.", due_date: "2026-12-20", status: "beklemede" },
  ]);

  const modaLal = by("modakuzey", "LAL");
  await createCase({
    store: modaLal,
    month: "2026-11-01",
    title: "Nakit payı emsallerin çok altında (Mart 2026'dan beri)",
    status: "yerinde_denetim",
    origin: "risk_skoru",
    openedAt: "2026-12-02T09:00:00+03:00",
    events: [
      { kind: "olusturuldu", body: "Vaka risk puanından açıldı (R08, 9 ay üst üste).", at: "2026-12-02T09:00:00+03:00" },
      { kind: "not", body: "Mart 2026'dan beri nakit payı %14'ten %7'ye düşmüş; kart tahsilatı banka POS ile uyumlu. Yerinde denetim planlandı.", at: "2026-12-02T09:30:00+03:00" },
      { kind: "yerinde_denetim", body: "Test alışverişi: 10.12.2026 14:32, 1.850,00 ₺, nakit ödeme. Fiş kesilmedi.", at: "2026-12-10T15:05:00+03:00", data: { tur: "test_alisverisi", tarihSaat: "2026-12-10T14:32", tutar: 1850, odeme: "nakit", fisNo: null, fisKesildi: false } },
      { kind: "yerinde_denetim", body: "X raporu alındı: 10.12.2026 15:00 itibarıyla 58.420,00 ₺; mağazanın son 3 aylık beyan ortalamasına göre aynı saatte beklenen kasa ~71.000 ₺.", at: "2026-12-10T15:20:00+03:00", data: { tur: "x_raporu", tutar: 58420 } },
    ],
  });

  const evsanat = by("evsanat");
  await createCase({
    store: evsanat,
    month: "2026-09-01",
    title: "m² verimliliği emsallerin çok altında",
    status: "kapandi",
    origin: "risk_skoru",
    openedAt: "2026-10-08T11:00:00+03:00",
    closedAt: "2026-10-29T17:20:00+03:00",
    decision: "dogrulanmadi",
    decisionNote: "Z raporları, banka POS ve mağaza trafiği beyanla uyumlu. Mağaza düşük verimli; kiralama ekibine konsept değişikliği önerisi iletildi.",
    events: [
      { kind: "olusturuldu", body: "Vaka risk puanından açıldı (R17, zayıf işaret, 3 ay üst üste).", at: "2026-10-08T11:00:00+03:00" },
      { kind: "not", body: "Belgeler (Z, POS) beyanla birebir eşleşiyor.", at: "2026-10-15T10:00:00+03:00" },
      { kind: "karar", body: "Bulgu doğrulanmadı; kural isabet istatistiğine yanlış alarm olarak işlendi.", at: "2026-10-29T17:20:00+03:00" },
    ],
  });

  const atlasDef = by("atlas", "DEF");
  await createCase({
    store: atlasDef,
    month: "2026-11-01",
    title: "Banka POS kart tutarı Z raporundaki kart kırılımından yüksek",
    status: "acik",
    origin: "risk_skoru",
    openedAt: "2026-12-08T14:10:00+03:00",
    events: [{ kind: "olusturuldu", body: "Vaka risk puanından açıldı (R03). ÖKC dışı POS kullanımı şüphesi.", at: "2026-12-08T14:10:00+03:00" }],
  });

  const [sampled] = await sqlc`select unit_id from risk_scores where run_id = ${result.runId} and month = '2026-11-01' and in_random_sample order by unit_id limit 1`;
  if (sampled) {
    const st = stores.find((s) => s.unitId === sampled.unit_id)!;
    await createCase({
      store: st,
      month: "2026-11-01",
      title: "Rastgele örneklem denetimi (Kasım 2026)",
      status: "acik",
      origin: "rastgele_orneklem",
      openedAt: "2026-12-05T09:00:00+03:00",
      events: [{ kind: "olusturuldu", body: "Kategoriye göre tabakalı rastgele örneklemden seçildi. Skor kalibrasyonu için yerinde kontrol yapılacak.", at: "2026-12-05T09:00:00+03:00" }],
    });
  }

  /* ---------------- Alım kayıtları ve API anahtarı ---------------- */
  const apiKey = process.env.DEMO_API_KEY || `avm_demo_${randomBytes(18).toString("base64url")}`;
  await bulk(sqlc, "api_keys", [
    { org_id: org.id, mall_id: mallIds.LAL, tenant_id: tenantIds.bereket, name: "Bereket Market ERP entegrasyonu", key_prefix: apiKey.slice(0, 13), key_hash: createHash("sha256").update(apiKey).digest("hex"), scopes: ["okc:z_raporu", "pos:gun_sonu", "beyan:donem"], created_by: uid("merkez@bereket.example.com"), created_at: "2025-06-20T10:00:00+03:00", last_used_at: `${END}T23:58:00+03:00` },
  ]);
  const batches = [
    { mall_id: mallIds.LAL, tenant_id: tenantIds.modakuzey, source: "excel", file_name: "modakuzey_kasim_2026.xlsx", status: "islendi", row_count: 2, valid_count: 2, error_count: 0, errors: J([]), created_by: uid("merkez@modakuzey.example.com"), created_at: "2026-12-01T10:15:00+03:00", decided_at: "2026-12-01T10:17:00+03:00" },
    { mall_id: mallIds.DEF, tenant_id: tenantIds.vadi, source: "excel", file_name: "vadi_ekim_2026.xlsx", status: "reddedildi", row_count: 3, valid_count: 1, error_count: 2, errors: J([{ row: 2, field: "Net Satış", message: "Brüt − iade − indirim net satışa eşit değil" }, { row: 3, field: "Mağaza Kodu", message: "Bu mağaza kodu kiracıya ait değil" }]), created_by: null, created_at: "2026-11-05T09:40:00+03:00", decided_at: "2026-11-05T09:41:00+03:00" },
  ];
  const insertedBatches = await sqlc`insert into ingest_batches ${sqlc(batches as never)} returning id, file_name`;
  const modaBatch = insertedBatches.find((b) => b.file_name === "modakuzey_kasim_2026.xlsx")!.id as number;

  // Alım günlüğü beyanla tutarlı: Moda Kuzey'in Kasım 2026 beyanları onaylanan Excel'den gelir, ham satırlar saklanır.
  const modaNov = await sqlc`select d.id, d.mall_id, d.tenant_id, u.code, d.gross::float8, d.refunds::float8, d.discounts::float8, d.net::float8, d.vat::float8, d.cash::float8, d.card::float8, d.other::float8, d.receipt_count
    from declarations d join units u on u.id = d.unit_id where d.tenant_id = ${tenantIds.modakuzey} and d.mall_id = ${mallIds.LAL} and d.period_type = 'aylik' and d.period_start = '2026-11-01' and d.is_current order by u.code`;
  for (const [i, d] of modaNov.entries()) {
    const payload = { row: i + 2, birimKodu: d.code, donemTuru: "aylik", donem: "2026-11-01", brut: d.gross, iade: d.refunds, indirim: d.discounts, net: d.net, kdv: d.vat, nakit: d.cash, kart: d.card, diger: d.other, fisAdedi: d.receipt_count };
    await sqlc`insert into raw_records ${sqlc({ batch_id: modaBatch, mall_id: d.mall_id, tenant_id: d.tenant_id, source: "excel", payload: J(payload), payload_hash: createHash("sha256").update(JSON.stringify(payload)).digest("hex"), received_at: "2026-12-01T10:15:00+03:00" } as never)}`;
    await sqlc`update declarations set source = 'excel', batch_id = ${modaBatch}, submitted_at = '2026-12-01T10:17:00+03:00', submitted_by = ${uid("merkez@modakuzey.example.com")} where id = ${d.id}`;
  }
  // API ile gelen son belgelerin ham kaydı (Bereket Market ERP entegrasyonu)
  const apiEvidence = await sqlc`select e.id, e.mall_id, e.tenant_id, e.kind::text, e.business_date::text as day, e.z_no, e.net_total::float8, e.card_total::float8, u.code
    from evidence e join units u on u.id = e.unit_id where e.tenant_id = ${tenantIds.bereket} and e.source = 'api' and e.business_date >= ${addDays(TODAY, -3)} order by e.id`;
  for (const e of apiEvidence) {
    const payload = e.kind === "z_raporu" ? { birimKodu: e.code, isGunu: e.day, zNo: e.z_no, kdvHaricToplam: e.net_total } : { birimKodu: e.code, isGunu: e.day, kartToplam: e.card_total };
    const [raw] = await sqlc`insert into raw_records ${sqlc({ batch_id: null, mall_id: e.mall_id, tenant_id: e.tenant_id, source: e.kind === "z_raporu" ? "api_okc" : "api_pos", payload: J(payload), payload_hash: createHash("sha256").update(JSON.stringify(payload)).digest("hex"), received_at: `${addDays(e.day, 1)}T00:05:00+03:00` } as never)} returning id`;
    await sqlc`update evidence set raw_record_id = ${raw.id} where id = ${e.id}`;
  }

  /* ---------------- Denetim izi ---------------- */
  // Analiz çalıştırması tek kaynaktan: gece işi (sistem), bugün 06:00. Demo 06:00'dan önce kurulduysa (gece 03.00
  // sıfırlaması, yayın) ekranda gelecek saat görünmesin: kurulumdan birkaç dakika önce.
  const sixAm = new Date(`${TODAY}T06:00:00+03:00`);
  const runStart = new Date(Math.min(sixAm.getTime(), Date.now() - 5 * 60_000));
  const runEnd = new Date(runStart.getTime() + 42_000).toISOString();
  await sqlc`update analysis_runs set triggered_by = null, started_at = ${runStart.toISOString()}, finished_at = ${runEnd} where id = ${result.runId}`;
  const audit = (a: Row) => sqlc`insert into audit_log ${sqlc({ org_id: org.id, ip: "10.20.1.15", before: null, after: null, reason: null, entity_id: null, mall_id: null, ...a } as never)}`;
  const finans = { user_id: uid("finans@avm.example.com"), user_email: "finans@avm.example.com", role: "finans" };
  const denetciA = { user_id: denetci, user_email: "denetci@avm.example.com", role: "denetci" };
  await audit({ at: "2026-09-02T10:00:00+03:00", user_id: uid("analist@avm.example.com"), user_email: "analist@avm.example.com", role: "analist", action: "kural.guncelle", entity: "rules", entity_id: "R09", before: J({ params: { kapaliGunBastirma: 3 }, version: 1 }), after: J({ params: { kapaliGunBastirma: 5 }, version: 2 }), reason: "Tadilat dönemlerinde yanlış alarm oranı yüksekti (pilot kalibrasyonu)." });
  await audit({ at: "2026-09-02T10:05:00+03:00", user_id: uid("analist@avm.example.com"), user_email: "analist@avm.example.com", role: "analist", action: "kural.guncelle", entity: "rules", entity_id: "R25", before: J({ params: { imaEdilenAcik: 0.05 }, version: 1 }), after: J({ params: { imaEdilenAcik: 0.1 }, version: 2 }), reason: "Kategori içi doğal nakit payı farkları %5 eşiğinde yanlış alarm üretiyordu; açık eşiği %10'a çekildi." });
  // Vakalar: her açılış, kapanış kararı ve vaka tahakkuku onayı
  const caseRows = await sqlc`select id, mall_id, unit_id, month::text, month_to::text, origin::text, status::text, decision::text, additional_turnover::float8, additional_rent::float8, opened_at, closed_at, decision_note from cases order by id`;
  for (const c of caseRows) {
    await audit({ at: c.opened_at, ...denetciA, action: "vaka.ac", entity: "cases", entity_id: String(c.id), mall_id: c.mall_id, after: J({ unitId: c.unit_id, month: c.month, monthTo: c.month_to, origin: c.origin }) });
    if (c.status === "kapandi")
      await audit({ at: c.closed_at, ...denetciA, action: "vaka.karar", entity: "cases", entity_id: String(c.id), mall_id: c.mall_id, before: J({ status: "karar" }), after: J({ decision: c.decision, additionalTurnover: c.additional_turnover, additionalRent: c.additional_rent }), reason: c.decision_note });
  }
  await audit({ at: "2026-11-20T11:00:00+03:00", ...finans, action: "tahakkuk.onayla", entity: "accruals", entity_id: `vaka-${c1}`, mall_id: tekno.mallId, after: J({ tur: "denetim_farki", ekCiroKirasi: teknoAddRent }), reason: "Vaka kararı ve dayanak belgeler kontrol edildi." });
  // Onaylanmış düzeltme talebi
  const [vadiCr] = await sqlc`select id, mall_id, requested from correction_requests where status = 'onaylandi' order by id limit 1`;
  if (vadiCr) await audit({ at: "2026-10-16T11:05:00+03:00", ...finans, action: "duzeltme.onayla", entity: "correction_requests", entity_id: String(vadiCr.id), mall_id: vadiCr.mall_id, after: J({ requested: vadiCr.requested }), reason: "Z raporları ve sipariş dökümüyle teyit edildi." });
  // Aylık ve yıl sonu tahakkuk onayları ile ERP aktarımları (parti başına)
  const exportsList = await sqlc`select erp_ref, kind::text, mall_id, min(period_start)::text as period, count(*)::int as n, sum(payable_rent)::float8 as total, min(approved_at) as approved_at, min(exported_at) as exported_at
    from accruals where erp_ref is not null group by erp_ref, kind, mall_id order by min(exported_at)`;
  for (const e of exportsList) {
    await audit({ at: e.approved_at, ...finans, action: "tahakkuk.onayla", entity: "accruals", entity_id: e.erp_ref, mall_id: e.mall_id, after: J({ tur: e.kind, donem: e.period, satir: e.n, toplam: r2(e.total) }), reason: "Toplu onay: kapsam ve tutarlar kontrol edildi." });
    await audit({ at: e.exported_at, ...finans, action: "tahakkuk.erp_aktar", entity: "accruals", entity_id: e.erp_ref, mall_id: e.mall_id, after: J({ aktarimNo: e.erp_ref, satir: e.n, toplam: r2(e.total) }), reason: "Dosya ERP'ye yüklendi ve kabul edildi." });
  }
  await audit({ at: "2026-12-01T10:15:00+03:00", user_id: uid("merkez@modakuzey.example.com"), user_email: "merkez@modakuzey.example.com", role: "kiraci_merkez", action: "excel.yukle", entity: "ingest_batches", entity_id: String(modaBatch), mall_id: mallIds.LAL, after: J({ dosya: "modakuzey_kasim_2026.xlsx", gecerli: 2, hata: 0 }) });
  await audit({ at: "2026-12-01T10:17:00+03:00", user_id: uid("merkez@modakuzey.example.com"), user_email: "merkez@modakuzey.example.com", role: "kiraci_merkez", action: "excel.onayla", entity: "ingest_batches", entity_id: String(modaBatch), mall_id: mallIds.LAL, after: J({ islenen: modaNov.length, reddedilen: 0 }) });
  await audit({ at: runEnd, user_id: null, user_email: "sistem", role: "sistem", action: "analiz.calistir", entity: "analysis_runs", entity_id: String(result.runId), after: J(result.stats) });

  /* ---------------- Ek modüller: kiracı karnesi, omnikanal, hukuki takip … ---------------- */
  await seedExtras(sqlc, TODAY);

  await sqlc`insert into demo_meta ${sqlc({ version: DEMO_DATA_VERSION } as never)}`;

  await sqlc.end();
  console.log(`\n✓ Demo verisi hazır (${((Date.now() - t0) / 1000).toFixed(1)} sn).`);
  console.log(`  Demo şifresi (tüm hesaplar): ${DEMO_PASSWORD}`);
  console.log(`  Bereket Market API anahtarı (yalnız bir kez gösterilir): ${apiKey}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
