/**
 * Saha testleri ve belge mutabakatı demo verisi. Analizden önce çalışır: gizli müşteri, tam gün gözlemi
 * ve belge/banka mutabakatı bulguları (R31–R34) risk skoruna girer.
 *
 * Demo hikâyeleri mevcut senaryoları farklı bir kanıtla doğrular:
 * - Moda Kuzey L-112 (nakit beyan dışı): gizli müşteriye fiş verilmedi; e-Defter 600 hesabı beyandan yüksek; görüşmede nakit düzensiz yatırılıyor.
 * - TeknoNokta L-005 (beyan POS'un altında, Temmuz–Eylül): KDV beyannamesi matrahı beyandan yüksek.
 * - Lezzet Sofrası F-03 (Ekim'de Z eksik): gizli müşteriye bilgi fişi verildi; banka POS ve nakit yatırma Z'yi aşıyor; tam gün gözlemi Ekim'i düşük gösteriyor.
 * - Görüş Optik L-118: tam gün gözlemi beyanlarla uyumlu (karşılaştırma örneği).
 * - Kahve Durağı DF-02 (franchise; aylık beyan düşük): royalty ve reklam fonundan geri hesaplanan ciro beyandan yüksek.
 * - Minik Adımlar L-215 (hayali iade): 600 − 610 muhasebe cirosu beyandan yüksek; görüşmede iadeyi kasiyer onaylıyor.
 * - Urban Hat L-130: POS slibi grup şirketinin (online) vergi numarasına kayıtlı (ciro kaydırma).
 * Bu dosyadaki demo verisi değişince scripts/seed/version.ts içindeki DEMO_DATA_VERSION artırılır.
 */
import type postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "../../src/db/schema";
import { addDays, monthEnd } from "../../src/lib/dates";
import { evaluateMysteryVisit, type MysteryVisitInput } from "../../src/domain/field/mystery-shopper";
import { evaluateInterview, type InterviewAnswers } from "../../src/domain/field/interview";
import { saveObservation } from "../../src/server/services/field";
import type { AnyDb } from "../../src/server/services/analysis";

type Sql = postgres.Sql;
const r2 = (x: number) => Math.round(x * 100) / 100;
const J = (v: unknown) => JSON.stringify(v);

type UnitCtx = {
  unit_id: number;
  mall_id: number;
  tenant_id: number;
  lease_id: number;
  legal_name: string;
  tax_no: string;
  okc: number;
  pos: number;
  is_franchise: boolean;
};

async function unitByCode(sql: Sql, code: string): Promise<UnitCtx> {
  const [u] = await sql<UnitCtx[]>`
    select u.id as unit_id, u.mall_id, l.tenant_id, l.id as lease_id, t.legal_name, t.tax_no, l.is_franchise,
           (select count(*)::int from devices d where d.unit_id = u.id and d.active and d.kind = 'okc') as okc,
           (select count(*)::int from devices d where d.unit_id = u.id and d.active and d.kind = 'banka_pos') as pos
    from units u join leases l on l.unit_id = u.id join tenants t on t.id = l.tenant_id
    where u.code = ${code} order by l.start_date desc limit 1`;
  if (!u) throw new Error(`Demo mağazası bulunamadı: ${code}`);
  return u;
}

type DeclRow = { month: string; net: number; vat: number; cash: number; refunds: number; discounts: number };
async function declarations(sql: Sql, unitId: number, from: string, to: string) {
  return sql<DeclRow[]>`
    select period_start::text as month, net::float8 as net, vat::float8 as vat, cash::float8 as cash, refunds::float8 as refunds, discounts::float8 as discounts
    from declarations where unit_id = ${unitId} and is_current and period_type = 'aylik' and period_start between ${from} and ${to} order by period_start`;
}

const VISIT_BASE: Omit<MysteryVisitInput, "visitDate" | "visitTime" | "purchaseAmount" | "paymentMethod" | "receiptGiven" | "receiptType"> = {
  receiptAmount: null,
  receiptTitleMatches: true,
  receiptTitle: null,
  posSlipTaxNo: null,
  posSlipTitle: null,
  registersObserved: null,
  posObserved: null,
  unregisteredDevice: false,
  stockTracking: "barkod",
  staffCount: null,
  customersInStore: null,
  notes: "",
};

export async function seedAuditTests(sql: Sql, today: string) {
  const [{ empty }] = await sql`select not exists (select 1 from field_visits) and not exists (select 1 from audit_documents) as empty`;
  if (!empty) return null;
  const db = drizzle(sql, { schema, casing: "snake_case" }) as unknown as AnyDb;
  const [auditor] = await sql`select id from users where email = 'denetci@avm.example.com'`;
  const by = (auditor?.id as number | undefined) ?? null;
  const lastDataDate = addDays(today, -1);
  const counts = { ziyaret: 0, gorusme: 0, belge: 0, banka: 0 };

  const moda = await unitByCode(sql, "L-112");
  const tekno = await unitByCode(sql, "L-005");
  const lezzet = await unitByCode(sql, "F-03");
  const kahve = await unitByCode(sql, "DF-02");
  const minik = await unitByCode(sql, "L-215");
  const urban = await unitByCode(sql, "L-130");
  const adimlar = await unitByCode(sql, "D-110");
  const atlas = await unitByCode(sql, "D-120");

  /* ---------- Sözleşme ve kiracı ayarları ---------- */
  // Kayıtlara erişim hakkı: denetim maddesi olan sözleşmeler (mutabakat ekranında belge istemenin dayanağı).
  await sql`update leases set records_access = true where id in ${sql([moda.lease_id, tekno.lease_id, lezzet.lease_id, kahve.lease_id, minik.lease_id, urban.lease_id])}`;
  await sql`update leases set is_franchise = true, franchisor = 'Demlik Kahve Franchising A.Ş.', royalty_rate = 0.06, ad_fund_rate = 0.02 where id = ${kahve.lease_id}`;
  // Ortak sahipli şirketler: Moda Kuzey ve Atlas Spor aynı grupta (Atlas Spor'da ÖKC dışı POS bulgusu var).
  await sql`update tenants set owner_group = 'Kuzey Holding' where id in ${sql([moda.tenant_id, atlas.tenant_id])}`;
  await sql`update tenants set owner_group = 'Urban Grup' where id = ${urban.tenant_id}`;

  /* ---------- Gizli müşteri ---------- */
  const visits: { u: UnitCtx; v: MysteryVisitInput }[] = [
    {
      u: moda,
      v: { ...VISIT_BASE, visitDate: "2026-11-21", visitTime: "15:40", purchaseAmount: 1249.9, paymentMethod: "nakit", receiptGiven: "verilmedi", receiptType: "yok", registersObserved: 2, posObserved: 1, staffCount: 6, customersInStore: 14, notes: "Kasada iki kasiyer vardı. Nakit ödemede fiş verilmedi, poşete etiketli ürün konuldu. Kartla ödeyen önceki müşteriye fiş verildi." },
    },
    {
      u: lezzet,
      v: { ...VISIT_BASE, visitDate: "2026-10-18", visitTime: "13:10", purchaseAmount: 486, paymentMethod: "kart", receiptGiven: "istenince", receiptType: "bilgi_fisi", receiptAmount: 486, registersObserved: 1, posObserved: 1, stockTracking: "manuel", staffCount: 5, customersInStore: 22, notes: "Pazar öğle saati, yoğun. Fiş istenince sipariş fişi (bilgi fişi) verildi; ÖKC fişi verilmedi. POS slibi kiracı adına." },
    },
    {
      u: urban,
      v: { ...VISIT_BASE, visitDate: "2026-11-29", visitTime: "18:25", purchaseAmount: 2340, paymentMethod: "kart", receiptGiven: "verildi", receiptType: "e_arsiv", receiptAmount: 2340, receiptTitleMatches: false, receiptTitle: "Urban Online Mağazacılık Ltd. Şti.", posSlipTaxNo: "4008099017", posSlipTitle: "Urban Online Mağazacılık Ltd. Şti.", registersObserved: 2, posObserved: 2, staffCount: 4, customersInStore: 9, notes: "Mağazada satın alınan ürün için e-Arşiv fatura online şirket adına kesildi; POS slibi de aynı şirketin vergi numarasını gösteriyor. Kasada ikinci bir POS cihazı vardı." },
    },
    {
      u: tekno,
      v: { ...VISIT_BASE, visitDate: "2026-11-08", visitTime: "11:55", purchaseAmount: 3499, paymentMethod: "kart", receiptGiven: "verildi", receiptType: "okc_fisi", receiptAmount: 3499, posSlipTaxNo: tekno.tax_no, registersObserved: 3, posObserved: 1, staffCount: 7, customersInStore: 11, notes: "ÖKC fişi kendiliğinden verildi, tutar doğru." },
    },
    {
      u: adimlar,
      v: { ...VISIT_BASE, visitDate: "2026-12-05", visitTime: "16:20", purchaseAmount: 1899.9, paymentMethod: "nakit", receiptGiven: "verildi", receiptType: "okc_fisi", receiptAmount: 1899.9, registersObserved: 2, posObserved: 1, staffCount: 5, customersInStore: 17, notes: "Fiş kendiliğinden verildi." },
    },
    {
      u: kahve,
      v: { ...VISIT_BASE, visitDate: "2026-12-10", visitTime: "09:35", purchaseAmount: 165, paymentMethod: "nakit", receiptGiven: "verildi", receiptType: "okc_fisi", receiptAmount: 165, registersObserved: 1, posObserved: 1, stockTracking: "manuel", staffCount: 3, customersInStore: 8, notes: "Fiş verildi. Stok sayımı defterle yapılıyor." },
    },
  ];
  for (const { u, v } of visits) {
    const ev = evaluateMysteryVisit(v, { registeredRegisters: u.okc, registeredPos: u.pos, tenantTaxNo: u.tax_no, tenantName: u.legal_name });
    await sql`insert into field_visits ${sql({
      mall_id: u.mall_id, tenant_id: u.tenant_id, unit_id: u.unit_id, lease_id: u.lease_id, visit_date: v.visitDate, visit_time: v.visitTime,
      data: J(v), findings: J(ev.findings), score: ev.score, created_by: by, created_at: `${v.visitDate}T${v.visitTime}:00+03:00`,
    } as never)}`;
    counts.ziyaret++;
  }

  /* ---------- Kiracı görüşmeleri ---------- */
  const A = (answer: string, note?: string) => ({ answer, ...(note ? { note } : {}) });
  const interviews: { u: UnitCtx; date: string; who: string; title: string; answers: InterviewAnswers }[] = [
    {
      u: moda, date: "2026-12-03", who: "Serkan Aydın", title: "Mağaza müdürü",
      answers: { G01: A("evet"), G02: A("2"), G03: A("kiraci"), G04: A("magaza"), G05: A("yok"), G06: A("yok"), G07: A("evet"), G08: A("evet"), G09: A("evet"), G10: A("yonetici"), G11: A("evet"), G12: A("pos", "Ay sonunda POS toplamı ile kasadaki nakit sayımı toplanıyor."), G13: A("evet", "Excel'de günlük ciro listesi tutuluyor; istendi."), G14: A("hayir"), G15: A("degil"), G16: A("barkod"), G17: A("duzensiz", "Nakit merkez kasaya gönderiliyor, bankaya haftada bir ya da iki kez yatırılıyor."), G18: A("Müdür nakit satışların merkezde ayrıca raporlandığını söyledi.") },
    },
    {
      u: minik, date: "2026-12-08", who: "Derya Koç", title: "Mağaza sorumlusu",
      answers: { G01: A("evet"), G02: A("2"), G03: A("kiraci"), G04: A("yok"), G05: A("yok"), G06: A("yok"), G07: A("evet"), G08: A("evet"), G09: A("hayir", "İade için fatura aslı istenmiyor."), G10: A("kasiyer"), G11: A("hayir"), G12: A("z"), G13: A("hayir"), G14: A("kismen"), G15: A("degil"), G16: A("barkod"), G17: A("gunluk"), G18: A("Haziran'dan beri iade sayısının arttığı soruldu; sezon değişikliği gösterildi.") },
    },
    {
      u: kahve, date: "2026-12-09", who: "Murat Şen", title: "İşletme sahibi",
      answers: { G01: A("evet"), G02: A("1"), G03: A("kiraci"), G04: A("yok"), G05: A("okc"), G06: A("okc"), G07: A("evet"), G08: A("evet"), G09: A("evet"), G10: A("yonetici"), G11: A("evet"), G12: A("muhasebe"), G13: A("hayir"), G14: A("evet"), G15: A("farkli", "Franchise veren şirkete KDV dahil brüt ciro raporlanıyor."), G16: A("manuel"), G17: A("gunluk"), G18: A("") },
    },
  ];
  for (const it of interviews) {
    const ev = evaluateInterview(it.answers, { registeredRegisters: it.u.okc, registeredPos: it.u.pos, franchise: it.u.is_franchise || it.u.lease_id === kahve.lease_id });
    await sql`insert into tenant_interviews ${sql({
      mall_id: it.u.mall_id, tenant_id: it.u.tenant_id, unit_id: it.u.unit_id, lease_id: it.u.lease_id, interview_date: it.date,
      interviewee: it.who, interviewee_title: it.title, answers: J(it.answers), findings: J(ev.findings), score: ev.score, created_by: by,
      created_at: `${it.date}T14:00:00+03:00`,
    } as never)}`;
    counts.gorusme++;
  }

  /* ---------- Belgeler ---------- */
  type Doc = { u: UnitCtx; kind: string; month: string; amount: number; rate?: number | null; vatIncluded?: boolean; outsideOkc?: boolean; counterparty?: string | null; note?: string; fileName?: string };
  const docs: Doc[] = [];
  const vatOf = (d: DeclRow) => (d.net > 0 ? d.vat / d.net : 0.2);

  // Moda Kuzey: nakdin %55'i Mart 2026'dan beri beyan dışı. Muhasebe Z'ye dayandığı için 600 gerçek satışı gösterir.
  for (const d of await declarations(sql, moda.unit_id, "2026-06-01", "2026-11-01")) {
    const truthNet = d.net + ((0.55 / 0.45) * d.cash) / (1 + vatOf(d));
    const truthRefunds = d.refunds * (truthNet / d.net);
    docs.push({ u: moda, kind: "muhasebe_600", month: d.month, amount: r2(truthNet + truthRefunds), fileName: `moda_kuzey_mizan_${d.month.slice(0, 7)}.xlsx`, note: "Mağaza masraf merkezi kırılımlı mizan" });
    docs.push({ u: moda, kind: "muhasebe_610", month: d.month, amount: r2(truthRefunds), fileName: `moda_kuzey_mizan_${d.month.slice(0, 7)}.xlsx` });
  }
  // TeknoNokta: Temmuz–Eylül beyanı gerçeğin %80'i; KDV beyannamesinde mağazanın matrah payı gerçek satışı gösterir.
  for (const d of await declarations(sql, tekno.unit_id, "2026-07-01", "2026-10-01")) {
    const truth = d.month <= "2026-09-01" ? d.net / 0.8 : d.net;
    docs.push({ u: tekno, kind: "kdv_beyannamesi", month: d.month, amount: r2(truth * 2.1), rate: r2(1 / 2.1), fileName: `kdv1_${d.month.slice(0, 7)}.pdf`, note: "Şirketin tüm mağazaları; bu mağazanın payı şube satış raporuna göre %47,6" });
  }
  // Kahve Durağı (franchise): Mayıs 2026'dan beri aylık beyan gerçeğin %93'ü; royalty ve reklam fonu gerçek ciro üzerinden ödeniyor.
  for (const d of await declarations(sql, kahve.unit_id, "2026-06-01", "2026-11-01")) {
    const truth = d.net / 0.93;
    docs.push({ u: kahve, kind: "royalty", month: d.month, amount: r2(truth * 0.06), rate: 0.06, counterparty: "Demlik Kahve Franchising A.Ş.", fileName: `royalty_faturasi_${d.month.slice(0, 7)}.pdf` });
    docs.push({ u: kahve, kind: "reklam_fonu", month: d.month, amount: r2(truth * 0.02), rate: 0.02, counterparty: "Demlik Kahve Franchising A.Ş.", fileName: `reklam_fonu_${d.month.slice(0, 7)}.pdf` });
  }
  // Minik Adımlar: Haziran 2026'dan beri gerçek cironun %12'si kadar hayali iade. Muhasebede bu iadeler yok.
  for (const d of await declarations(sql, minik.unit_id, "2026-06-01", "2026-11-01")) {
    const truthNet = d.net / 0.88;
    const truthRefunds = Math.max(0, d.refunds - truthNet * 0.12);
    docs.push({ u: minik, kind: "muhasebe_600", month: d.month, amount: r2(truthNet + truthRefunds), fileName: `minik_adimlar_edefter_${d.month.slice(0, 7)}.xml` });
    docs.push({ u: minik, kind: "muhasebe_610", month: d.month, amount: r2(truthRefunds), fileName: `minik_adimlar_edefter_${d.month.slice(0, 7)}.xml` });
  }
  // Operasyonel göstergeler için SGK çalışan bildirimi (son ay).
  const staff = await sql<{ unit_id: number; mall_id: number; tenant_id: number; lease_id: number; net_m2: number; code: string }[]>`
    select u.id as unit_id, u.mall_id, l.tenant_id, l.id as lease_id, u.net_m2::float8 as net_m2, u.code
    from units u join leases l on l.unit_id = u.id where l.end_date >= ${today} order by u.code`;
  for (const s of staff) {
    const n = Math.max(2, Math.round(s.net_m2 / 55) + 2) + (s.code === "L-112" ? 6 : 0);
    docs.push({ u: { ...s, legal_name: "", tax_no: "", okc: 0, pos: 0, is_franchise: false }, kind: "sgk_personel", month: "2026-11-01", amount: n, note: "SGK aylık prim ve hizmet belgesi: çalışan sayısı" });
  }
  for (const d of docs) {
    await sql`insert into audit_documents ${sql({
      mall_id: d.u.mall_id, tenant_id: d.u.tenant_id, unit_id: d.u.unit_id, lease_id: d.u.lease_id, kind: d.kind,
      period_start: d.month, period_end: monthEnd(d.month),
      amount: d.amount, rate: d.rate ?? null, vat_included: d.vatIncluded ?? false, outside_okc: d.outsideOkc ?? false, counterparty: d.counterparty ?? null,
      note: d.note ?? null, file_name: d.fileName ?? null, created_by: by,
    } as never)}`;
    counts.belge++;
  }

  /* ---------- Banka ekstresi: Lezzet Sofrası, Ekim 2026 ---------- */
  // POS gün sonu kayıtlarından banka hesabına geçen tutarlar (komisyon %1,6, valör ertesi gün) ve günlük nakit yatırma.
  const posDays = await sql<{ d: string; card: number }[]>`
    select business_date::text as d, sum(card_total)::float8 as card from evidence
    where unit_id = ${lezzet.unit_id} and kind = 'pos_gun_sonu' and business_date between '2026-10-01' and '2026-10-31' group by 1 order by 1`;
  const zDays = await sql<{ d: string; cash: number; card: number }[]>`
    select business_date::text as d, sum(cash_total)::float8 as cash, sum(card_total)::float8 as card from evidence
    where unit_id = ${lezzet.unit_id} and kind = 'z_raporu' and business_date between '2026-10-01' and '2026-10-31' group by 1 order by 1`;
  const zByDay = new Map(zDays.map((z) => [z.d, z]));
  const cashRatio = zDays.length ? zDays.reduce((a, z) => a + z.cash, 0) / Math.max(1, zDays.reduce((a, z) => a + z.card, 0)) : 0.25;
  const [stmt] = await sql`insert into audit_documents ${sql({
    mall_id: lezzet.mall_id, tenant_id: lezzet.tenant_id, unit_id: lezzet.unit_id, lease_id: lezzet.lease_id, kind: "banka_ekstresi",
    period_start: "2026-10-01", period_end: "2026-10-31", amount: 0, note: "Kiracının mağaza hesabı (MT940)", file_name: "lezzet_sofrasi_hesap_ekstresi_2026_10.sta",
    details: J({ banka: "Örnek Bankası", format: "MT940" }), created_by: by,
  } as never)} returning id`;
  const lines: Record<string, unknown>[] = [];
  for (const p of posDays) {
    const commission = r2(p.card * 0.016);
    lines.push({ mall_id: lezzet.mall_id, tenant_id: lezzet.tenant_id, unit_id: lezzet.unit_id, document_id: stmt.id, bank: "Örnek Bankası", txn_date: p.d, value_date: addDays(p.d, 1), kind: "pos", amount: r2(p.card - commission), commission, terminal_id: "LZ0301", merchant_tax_no: lezzet.tax_no, description: `POS BLOKE COZUM ${p.d.split("-").reverse().join(".")} UYE ISYERI 1203345` });
    const z = zByDay.get(p.d);
    const cash = z ? z.cash : r2(p.card * cashRatio);
    lines.push({ mall_id: lezzet.mall_id, tenant_id: lezzet.tenant_id, unit_id: lezzet.unit_id, document_id: stmt.id, bank: "Örnek Bankası", txn_date: addDays(p.d, 1), value_date: addDays(p.d, 1), kind: "nakit", amount: r2(cash), commission: 0, terminal_id: null, merchant_tax_no: null, description: "ATM PARA YATIRMA MAGAZA HASILATI" });
  }
  if (lines.length) await sql`insert into bank_lines ${sql(lines as never[])}`;
  await sql`update audit_documents set amount = ${r2(lines.reduce((a, l) => a + Number(l.amount), 0))}, details = details || ${J({ satir: lines.length })}::jsonb where id = ${stmt.id}`;
  counts.banka = lines.length;

  return counts;
}

/**
 * Tam gün satış gözlemi. Projeksiyon regresyon modelinin mevsim etkilerini kullandığı için ilk analizden
 * sonra çalışır; ardından analiz yeniden çalıştırılır (R32 risk skoruna girer).
 */
export async function seedObservations(sql: Sql, today: string) {
  const [{ empty }] = await sql`select not exists (select 1 from sales_observations) as empty`;
  if (!empty) return 0;
  const db = drizzle(sql, { schema, casing: "snake_case" }) as unknown as AnyDb;
  const [auditor] = await sql`select id from users where email = 'denetci@avm.example.com'`;
  const by = (auditor?.id as number | undefined) ?? null;
  const lastDataDate = addDays(today, -1);
  const lezzet = await unitByCode(sql, "F-03");
  const clean = await unitByCode(sql, "L-118");
  let n = 0;
  const obs: { u: UnitCtx; date: string; factor: number; start: string; end: string; note: string }[] = [
    { u: lezzet, date: "2026-12-09", factor: 1.005, start: "10:00", end: "22:00", note: "İki denetçi vardiyalı olarak açılıştan kapanışa kadar kasadaki tüm satışları saydı." },
    { u: clean, date: "2026-12-14", factor: 0.99, start: "10:00", end: "22:00", note: "Tam gün gözlem; sayılan satış Z raporuyla uyumlu." },
  ];
  for (const o of obs) {
    const [z] = await sql<{ net: number; receipts: number }[]>`
      select sum(net_total)::float8 as net, sum(receipt_count)::int as receipts from evidence
      where unit_id = ${o.u.unit_id} and kind = 'z_raporu' and business_date = ${o.date}`;
    const [v] = await sql<{ vat: number }[]>`select coalesce(sum(vat)::float8 / nullif(sum(net)::float8, 0), 0.1) as vat from declarations where unit_id = ${o.u.unit_id} and is_current and period_type = 'aylik' and period_start >= '2026-06-01'`;
    if (!z?.net) continue;
    const observedNet = r2(z.net * o.factor);
    await saveObservation(db, {
      unitId: o.u.unit_id, date: o.date, observedNet, fullDay: true, coverage: 1, lastDataDate,
      startTime: o.start, endTime: o.end, observedGross: r2(observedNet * (1 + v.vat)), vatRate: Math.round(v.vat * 1000) / 1000,
      receiptCount: Math.round((z.receipts ?? 0) * o.factor), customerCount: Math.round((z.receipts ?? 0) * o.factor * 1.15), note: o.note, createdBy: by,
    });
    n++;
  }
  return n;
}
