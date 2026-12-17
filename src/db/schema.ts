/**
 * Veri modeli.
 *
 * Kiracı cirosunu dönem dönem beyan eder (declarations): aylık beyan esastır, 3 aylık ve yıllık
 * beyanlar dönem özetidir ve aylık beyanların toplamıyla karşılaştırılır. Günlük veri yalnız
 * otomatik kaynaklardan (ÖKC Z raporu, banka POS gün sonu) gelir ve kanıt tablosunda durur.
 * Kiracıya ait her tabloda mall_id ve tenant_id sütunları bulunur; satır düzeyi güvenlik (RLS)
 * politikaları bu iki sütunu kullanır (bkz. drizzle/0001_rls_ve_denetim_izi.sql).
 *
 * Tutarlar numeric(18,2) TL, tarihler Europe/Istanbul iş günüdür.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  check,
  customType,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 18, scale: 2, mode: "number" });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const day = (name: string) => date(name, { mode: "string" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/* ------------------------------------------------------------------ */
/* Sabit listeler                                                      */
/* ------------------------------------------------------------------ */

export const roleEnum = pgEnum("rol", [
  "sistem_yoneticisi",
  "avm_yonetimi",
  "finans",
  "denetci",
  "analist",
  "kiraci_magaza",
  "kiraci_merkez",
  "dis_denetci",
]);

export const tenantTypeEnum = pgEnum("kiraci_turu", ["tuzel_kisi", "sahis_sirketi"]);
export const salesSourceEnum = pgEnum("beyan_kaynagi", ["portal", "excel", "api", "duzeltme"]);
export const salesStatusEnum = pgEnum("beyan_durumu", ["taslak", "gonderildi", "kilitli"]);
export const periodTypeEnum = pgEnum("beyan_donemi", ["aylik", "uc_aylik", "yillik"]);
export const evidenceKindEnum = pgEnum("kanit_turu", [
  "z_raporu",
  "pos_gun_sonu",
  "e_arsiv_ozet",
  "mali_hafiza",
  "kdv_beyannamesi",
  "yerinde_denetim",
]);
export const evidenceSourceEnum = pgEnum("kanit_kaynagi", ["yukleme", "api", "ocr", "denetci"]);
export const deviceKindEnum = pgEnum("cihaz_turu", ["okc", "banka_pos"]);
export const certaintyEnum = pgEnum("kesinlik", ["kesin", "guclu", "zayif"]);
export const caseStatusEnum = pgEnum("vaka_durumu", [
  "acik",
  "belge_istendi",
  "yerinde_denetim",
  "karar",
  "kapandi",
]);
export const caseDecisionEnum = pgEnum("vaka_karari", ["dogrulandi", "kismen_dogrulandi", "dogrulanmadi"]);
export const caseOriginEnum = pgEnum("vaka_kaynagi", ["risk_skoru", "rastgele_orneklem", "manuel"]);
export const accrualKindEnum = pgEnum("tahakkuk_turu", ["aylik", "yil_sonu", "denetim_farki", "duzeltme"]);
export const accrualStatusEnum = pgEnum("tahakkuk_durumu", ["taslak", "onaylandi", "aktarildi", "iptal"]);
export const ingestSourceEnum = pgEnum("alim_kaynagi", ["excel", "api_okc", "api_pos", "belge_yukleme"]);
export const ingestStatusEnum = pgEnum("alim_durumu", ["onizleme", "onaylandi", "reddedildi", "hatali", "islendi"]);
export const correctionStatusEnum = pgEnum("duzeltme_durumu", ["beklemede", "onaylandi", "reddedildi"]);
export const calendarKindEnum = pgEnum("takvim_turu", [
  "resmi_tatil",
  "bayram",
  "arefe",
  "okul_tatili",
  "kampanya",
  "maas_gunu",
  "avm_etkinligi",
]);
export const closureReasonEnum = pgEnum("bastirma_nedeni", [
  "tadilat",
  "kapali_gun",
  "sayac_arizasi",
  "onayli_kampanya",
]);

/* ------------------------------------------------------------------ */
/* Organizasyon ve ana veri                                            */
/* ------------------------------------------------------------------ */

/** AVM yönetim şirketi (SaaS müşterisi). */
export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const malls = pgTable("malls", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => organizations.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  district: text("district").notNull(),
  region: text("region").notNull(), // AYD kıyası için: "istanbul" | "anadolu"
  glaM2: integer("gla_m2").notNull(),
  openingHours: text("opening_hours").notNull().default("10:00-22:00"),
  businessDayCutoff: text("business_day_cutoff").notNull().default("06:00"),
  /** Saha kanıtında konum kontrolü için AVM'nin koordinatı (göç 0014). */
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Kategori ağacı: sektör endeksleriyle (AYD, TÜFE alt kalemi) eşleşecek biçimde kurulur. */
export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  parentId: integer("parent_id"),
  aydCode: text("ayd_code"),
  cpiCode: text("cpi_code"),
});

export const units = pgTable(
  "units",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull().references(() => malls.id),
    code: text("code").notNull(),
    floor: smallint("floor").notNull(),
    netM2: integer("net_m2").notNull(),
    grossM2: integer("gross_m2").notNull(),
    locationType: text("location_type").notNull().default("standart"), // ana_giris | food_court | capa | standart
  },
  (t) => [uniqueIndex("units_mall_code_uq").on(t.mallId, t.code)],
);

export const tenants = pgTable("tenants", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => organizations.id),
  legalName: text("legal_name").notNull(),
  taxNo: text("tax_no").notNull(),
  taxOffice: text("tax_office").notNull(),
  tenantType: tenantTypeEnum("tenant_type").notNull().default("tuzel_kisi"),
  contactEmail: text("contact_email"),
  /** Ortaklık grubu: aynı sahipli şirketlerin risk geçmişini birlikte izlemek için. */
  ownerGroup: text("owner_group"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const brands = pgTable("brands", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id").notNull().references(() => tenants.id),
  name: text("name").notNull(),
  categoryId: integer("category_id").notNull().references(() => categories.id),
});

/* ------------------------------------------------------------------ */
/* Sözleşme                                                            */
/* ------------------------------------------------------------------ */

export type TurnoverDefinition = {
  kdvHaric: boolean;
  iadeDusulur: boolean;
  indirimDusulur: boolean;
  hediyeKartiDahil: boolean;
  onlineSatisDahil: boolean;
  personelSatisiDahil: boolean;
};

export const leases = pgTable(
  "leases",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull().references(() => malls.id),
    tenantId: integer("tenant_id").notNull().references(() => tenants.id),
    brandId: integer("brand_id").notNull().references(() => brands.id),
    unitId: integer("unit_id").notNull().references(() => units.id),
    contractNo: text("contract_no").notNull(),
    startDate: day("start_date").notNull(),
    endDate: day("end_date").notNull(),
    currency: text("currency").notNull().default("TRY"),
    reconciliation: text("reconciliation").notNull().default("aylik"), // aylik | yillik
    turnoverDefinition: jsonb("turnover_definition").$type<TurnoverDefinition>().notNull(),
    /** Beyan süresi: dönemi izleyen ayın bu gününe kadar (10 → Kasım beyanı 10 Aralık'a kadar). */
    declarationDueDay: smallint("declaration_due_day").notNull().default(10),
    auditRight: boolean("audit_right").notNull().default(true),
    documentProtocol: boolean("document_protocol").notNull().default(false), // Z/POS belge ek protokolü
    /** Sözleşmedeki ceza maddesinin metni (bilgi). Hesap aşağıdaki yapılandırılmış alanlardan yapılır. */
    latePenalty: text("late_penalty"),
    /** Geç beyan cezası: yok | oran | gunluk_oran | sabit | gunluk_sabit; matrah ve hesap src/domain/penalty.ts. */
    latePenaltyMethod: text("late_penalty_method").notNull().default("yok"),
    latePenaltyBasis: text("late_penalty_basis").notNull().default("asgari_kira"),
    latePenaltyRate: numeric("late_penalty_rate", { precision: 9, scale: 6, mode: "number" }),
    latePenaltyAmount: numeric("late_penalty_amount", { precision: 14, scale: 2, mode: "number" }),
    latePenaltyGraceDays: smallint("late_penalty_grace_days").notNull().default(0),
    latePenaltyCap: numeric("late_penalty_cap", { precision: 14, scale: 2, mode: "number" }),
    /** Muhasebe (e-Defter, mizan, KDV beyannamesi) ve banka kayıtlarına denetim erişimi maddesi. */
    recordsAccess: boolean("records_access").notNull().default(false),
    /** Franchise mağazası: franchise veren, royalty ve reklam fonu oranları (royalty faturasını isteme hakkı). */
    isFranchise: boolean("is_franchise").notNull().default(false),
    franchisor: text("franchisor"),
    royaltyRate: doublePrecision("royalty_rate"),
    adFundRate: doublePrecision("ad_fund_rate"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("leases_unit_idx").on(t.unitId), index("leases_tenant_idx").on(t.tenantId)],
);

export type RentTier = { from: number; rate: number };

/** Sözleşme koşulları: asgari kira ve ciro kirası kademeleri, geçerlilik tarihleriyle. */
export const leaseTerms = pgTable(
  "lease_terms",
  {
    id: serial("id").primaryKey(),
    leaseId: integer("lease_id").notNull().references(() => leases.id),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    validFrom: day("valid_from").notNull(),
    validTo: day("valid_to"),
    minRentMonthly: money("min_rent_monthly").notNull(),
    tiers: jsonb("tiers").$type<RentTier[]>().notNull(),
    note: text("note"),
  },
  (t) => [index("lease_terms_lease_idx").on(t.leaseId, t.validFrom)],
);

export const devices = pgTable("devices", {
  id: serial("id").primaryKey(),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  unitId: integer("unit_id").notNull().references(() => units.id),
  kind: deviceKindEnum("kind").notNull(),
  serialNo: text("serial_no").notNull(),
  model: text("model"),
  bank: text("bank"),
  terminalId: text("terminal_id"),
  active: boolean("active").notNull().default(true),
});

/* ------------------------------------------------------------------ */
/* Ham katman ve alım                                                  */
/* ------------------------------------------------------------------ */

export const ingestBatches = pgTable("ingest_batches", {
  id: serial("id").primaryKey(),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  source: ingestSourceEnum("source").notNull(),
  fileName: text("file_name"),
  status: ingestStatusEnum("status").notNull(),
  rowCount: integer("row_count").notNull().default(0),
  validCount: integer("valid_count").notNull().default(0),
  errorCount: integer("error_count").notNull().default(0),
  errors: jsonb("errors").$type<{ row: number; field?: string; message: string }[]>().notNull().default([]),
  createdBy: integer("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  decidedAt: ts("decided_at"),
});

/** Değiştirilemez ham kayıt: her kaynaktan gelen veri önce olduğu gibi burada saklanır. */
export const rawRecords = pgTable(
  "raw_records",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    batchId: integer("batch_id").references(() => ingestBatches.id),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    source: ingestSourceEnum("source").notNull(),
    payload: jsonb("payload").notNull(),
    payloadHash: text("payload_hash").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [index("raw_records_batch_idx").on(t.batchId)],
);

/* ------------------------------------------------------------------ */
/* Dönem ciro beyanı ve kanıt                                          */
/* ------------------------------------------------------------------ */

export const declarations = pgTable(
  "declarations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull().references(() => units.id),
    leaseId: integer("lease_id").notNull().references(() => leases.id),
    periodType: periodTypeEnum("period_type").notNull().default("aylik"),
    periodStart: day("period_start").notNull(),
    periodEnd: day("period_end").notNull(),
    gross: money("gross").notNull(),
    refunds: money("refunds").notNull().default(0),
    discounts: money("discounts").notNull().default(0),
    net: money("net").notNull(), // KDV hariç
    vat: money("vat").notNull().default(0),
    cash: money("cash").notNull().default(0), // tahsilatlar KDV dahil
    card: money("card").notNull().default(0),
    other: money("other").notNull().default(0),
    receiptCount: integer("receipt_count").notNull().default(0),
    source: salesSourceEnum("source").notNull(),
    status: salesStatusEnum("status").notNull().default("gonderildi"),
    version: smallint("version").notNull().default(1),
    isCurrent: boolean("is_current").notNull().default(true),
    isLate: boolean("is_late").notNull().default(false),
    submittedAt: ts("submitted_at").notNull().defaultNow(),
    /** İlk gönderim anı: düzeltme sürümlerinde de değişmez (zamanında beyan göstergesi, göç 0015). */
    firstSubmittedAt: ts("first_submitted_at"),
    submittedBy: integer("submitted_by"),
    batchId: integer("batch_id"),
    note: text("note"),
  },
  (t) => [
    // Beyan sözleşmeye bağlıdır (B10, göç 0022): devir ayında eski ve yeni kiracı aynı birim-dönem için ayrı beyan verir.
    uniqueIndex("declarations_lease_period_ver_uq").on(t.leaseId, t.periodType, t.periodStart, t.version),
    index("declarations_current_idx").on(t.mallId, t.periodType, t.periodStart).where(sql`${t.isCurrent}`),
    index("declarations_unit_current_idx").on(t.unitId, t.periodType, t.periodStart).where(sql`${t.isCurrent}`),
    index("declarations_tenant_unit_current_idx").on(t.tenantId, t.unitId, t.periodType, t.periodStart).where(sql`${t.isCurrent}`),
    check("declarations_period_chk", sql`${t.periodEnd} >= ${t.periodStart}`),
  ],
);

export const correctionRequests = pgTable("correction_requests", {
  id: serial("id").primaryKey(),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  unitId: integer("unit_id").notNull(),
  declarationId: integer("declaration_id").notNull(),
  periodStart: day("period_start").notNull(),
  requested: jsonb("requested").$type<Record<string, number>>().notNull(),
  reason: text("reason").notNull(),
  attachmentName: text("attachment_name"),
  attachmentFileId: bigint("attachment_file_id", { mode: "number" }),
  status: correctionStatusEnum("status").notNull().default("beklemede"),
  requestedBy: integer("requested_by"),
  requestedAt: ts("requested_at").notNull().defaultNow(),
  decidedBy: integer("decided_by"),
  decidedAt: ts("decided_at"),
  decisionNote: text("decision_note"),
});

/** Belgeye dayalı kanıt: Z raporu, banka POS gün sonu, e-Arşiv özeti vb. */
export const evidence = pgTable(
  "evidence",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull().references(() => units.id),
    deviceId: integer("device_id"),
    kind: evidenceKindEnum("kind").notNull(),
    businessDate: day("business_date"),
    periodStart: day("period_start"),
    periodEnd: day("period_end"),
    zNo: integer("z_no"),
    cumulativeTotal: money("cumulative_total"),
    netTotal: money("net_total"), // KDV hariç
    vatTotal: money("vat_total"),
    cardTotal: money("card_total"), // KDV dahil
    cashTotal: money("cash_total"),
    otherTotal: money("other_total"),
    receiptCount: integer("receipt_count"),
    cancelCount: integer("cancel_count"),
    refundTotal: money("refund_total"),
    txnCount: integer("txn_count"),
    formatVersion: text("format_version"),
    source: evidenceSourceEnum("source").notNull(),
    fileName: text("file_name"),
    fileId: bigint("file_id", { mode: "number" }),
    rawRecordId: integer("raw_record_id"),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("evidence_unit_date_idx").on(t.unitId, t.businessDate),
    index("evidence_mall_kind_idx").on(t.mallId, t.kind, t.businessDate),
  ],
);

/* ------------------------------------------------------------------ */
/* Dış ve davranışsal veriler                                          */
/* ------------------------------------------------------------------ */

/** AVM giriş sayacı, kapı ve saat bazında anonim toplam. */
export const footfallHourly = pgTable(
  "footfall_hourly",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    mallId: integer("mall_id").notNull(),
    gate: text("gate").notNull(),
    hourStart: ts("hour_start").notNull(),
    entries: integer("entries").notNull(),
    exits: integer("exits").notNull(),
  },
  (t) => [index("footfall_mall_hour_idx").on(t.mallId, t.hourStart)],
);

/** AVM günlük özeti: sayaçtan türetilen ziyaretçi, otopark toplamı, açık/kapalı ve sayaç durumu. */
export const mallDaily = pgTable(
  "mall_daily",
  {
    mallId: integer("mall_id").notNull(),
    date: day("date").notNull(),
    footfall: integer("footfall").notNull(),
    parkingEntries: integer("parking_entries").notNull().default(0),
    isOpen: boolean("is_open").notNull().default(true),
    counterStatus: text("counter_status").notNull().default("normal"), // normal | sifir | donmus
  },
  (t) => [uniqueIndex("mall_daily_uq").on(t.mallId, t.date)],
);

/** Mağaza işletme verisi (BMS): elektrik alt sayacı ve kepenk açık kalma süresi. */
export const unitActivityDaily = pgTable(
  "unit_activity_daily",
  {
    unitId: integer("unit_id").notNull(),
    mallId: integer("mall_id").notNull(),
    date: day("date").notNull(),
    electricityKwh: doublePrecision("electricity_kwh").notNull(),
    shutterOpenMinutes: integer("shutter_open_minutes").notNull(),
  },
  (t) => [uniqueIndex("unit_activity_uq").on(t.unitId, t.date)],
);

export const externalSeries = pgTable(
  "external_series",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(), // tufe_genel, tufe_giyim, ayd_m2_ciro_istanbul, ...
    name: text("name").notNull(),
    period: day("period").notNull(), // ayın ilk günü
    value: doublePrecision("value").notNull(),
    source: text("source").notNull(),
    publishedAt: day("published_at"),
    enteredBy: integer("entered_by"),
  },
  (t) => [uniqueIndex("external_series_uq").on(t.code, t.period)],
);

export const weatherDaily = pgTable(
  "weather_daily",
  {
    mallId: integer("mall_id").notNull(),
    date: day("date").notNull(),
    tempMax: doublePrecision("temp_max").notNull(),
    tempMin: doublePrecision("temp_min").notNull(),
    precipitationMm: doublePrecision("precipitation_mm").notNull(),
    snow: boolean("snow").notNull().default(false),
  },
  (t) => [uniqueIndex("weather_uq").on(t.mallId, t.date)],
);

export const calendarEvents = pgTable("calendar_events", {
  id: serial("id").primaryKey(),
  mallId: integer("mall_id"), // boşsa ulusal
  kind: calendarKindEnum("kind").notNull(),
  name: text("name").notNull(),
  startDate: day("start_date").notNull(),
  endDate: day("end_date").notNull(),
  createdBy: integer("created_by"),
});

/** Bilinen nedenler: tadilat, kapalı gün, sayaç arızası, onaylı kampanya. İlgili bulguları bastırır. */
export const unitClosures = pgTable("unit_closures", {
  id: serial("id").primaryKey(),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  unitId: integer("unit_id").notNull(),
  startDate: day("start_date").notNull(),
  endDate: day("end_date").notNull(),
  reason: closureReasonEnum("reason").notNull(),
  note: text("note"),
});

/* ------------------------------------------------------------------ */
/* Tahmin, kural, bulgu, risk                                          */
/* ------------------------------------------------------------------ */

export const analysisRuns = pgTable("analysis_runs", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull(),
  modelVersion: text("model_version").notNull(),
  status: text("status").notNull(), // calisiyor | tamamlandi | hatali
  fromMonth: day("from_month").notNull(),
  toMonth: day("to_month").notNull(),
  stats: jsonb("stats").$type<Record<string, unknown>>().notNull().default({}),
  triggeredBy: integer("triggered_by"),
  startedAt: ts("started_at").notNull().defaultNow(),
  finishedAt: ts("finished_at"),
});

export const forecastsMonthly = pgTable(
  "forecasts_monthly",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    runId: integer("run_id").notNull().references(() => analysisRuns.id),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull(),
    month: day("month").notNull(),
    declared: money("declared").notNull(),
    peer: money("peer"),
    traffic: money("traffic"),
    regression: money("regression"),
    /** Regresyon modelinin %95 tahmin (güven) aralığı. */
    regressionLower: money("regression_lower"),
    regressionUpper: money("regression_upper"),
    weights: jsonb("weights").$type<{ peer: number; traffic: number; regression: number }>().notNull(),
    expected: money("expected").notNull(),
    lower: money("lower").notNull(),
    upper: money("upper").notNull(),
    coldStart: boolean("cold_start").notNull().default(false),
  },
  (t) => [uniqueIndex("forecasts_monthly_uq").on(t.runId, t.unitId, t.month)],
);

export type RuleParams = Record<string, number>;

/** Kural kataloğu: eşikler ekrandan değişir, her değişiklik denetim izine girer. */
export const rules = pgTable("rules", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  dataSources: text("data_sources").notNull(),
  certainty: certaintyEnum("certainty").notNull(),
  action: text("action").notNull(),
  phase: text("phase").notNull(), // MVP | Faz 2
  enabled: boolean("enabled").notNull().default(true),
  weight: doublePrecision("weight").notNull(),
  params: jsonb("params").$type<RuleParams>().notNull(),
  paramLabels: jsonb("param_labels").$type<Record<string, string>>().notNull().default({}),
  version: integer("version").notNull().default(1),
  updatedBy: integer("updated_by"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const findings = pgTable(
  "findings",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    runId: integer("run_id").notNull().references(() => analysisRuns.id),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull(),
    month: day("month").notNull(),
    ruleCode: text("rule_code").notNull(),
    certainty: certaintyEnum("certainty").notNull(),
    severity: doublePrecision("severity").notNull(),
    metric: doublePrecision("metric"),
    threshold: doublePrecision("threshold"),
    gapAmount: money("gap_amount"),
    message: text("message").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    suppressed: boolean("suppressed").notNull().default(false),
    suppressionReason: text("suppression_reason"),
  },
  (t) => [index("findings_run_unit_idx").on(t.runId, t.unitId, t.month)],
);

export type RiskExplanation = {
  ruleCode: string;
  certainty: "kesin" | "guclu" | "zayif";
  weight: number;
  severity: number;
  contribution: number;
  message: string;
}[];

export const riskScores = pgTable(
  "risk_scores",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    runId: integer("run_id").notNull().references(() => analysisRuns.id),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull(),
    month: day("month").notNull(),
    probability: doublePrecision("probability").notNull(),
    declared: money("declared").notNull(),
    estTurnoverGap: money("est_turnover_gap").notNull(),
    estRentLoss: money("est_rent_loss").notNull(),
    priority: doublePrecision("priority").notNull(),
    hasCertain: boolean("has_certain").notNull().default(false),
    inRandomSample: boolean("in_random_sample").notNull().default(false),
    explanation: jsonb("explanation").$type<RiskExplanation>().notNull(),
  },
  (t) => [uniqueIndex("risk_scores_uq").on(t.runId, t.unitId, t.month)],
);

/* ------------------------------------------------------------------ */
/* Vaka yönetimi                                                        */
/* ------------------------------------------------------------------ */

export const cases = pgTable("cases", {
  id: serial("id").primaryKey(),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  unitId: integer("unit_id").notNull(),
  leaseId: integer("lease_id").notNull(),
  month: day("month").notNull(),
  /** Vaka birden çok ayı kapsıyorsa son ay (dahil). */
  monthTo: day("month_to"),
  title: text("title").notNull(),
  status: caseStatusEnum("status").notNull().default("acik"),
  origin: caseOriginEnum("origin").notNull(),
  riskProbability: doublePrecision("risk_probability"),
  estRentLoss: money("est_rent_loss"),
  assignedTo: integer("assigned_to"),
  openedBy: integer("opened_by"),
  openedAt: ts("opened_at").notNull().defaultNow(),
  closedAt: ts("closed_at"),
  decision: caseDecisionEnum("decision"),
  decisionNote: text("decision_note"),
  additionalTurnover: money("additional_turnover"),
  additionalRent: money("additional_rent"),
});

export const caseEvents = pgTable("case_events", {
  id: serial("id").primaryKey(),
  caseId: integer("case_id").notNull().references(() => cases.id),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  kind: text("kind").notNull(), // olusturuldu | not | belge_talebi | kiraci_yaniti | yerinde_denetim | karar | durum
  body: text("body").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  createdBy: integer("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Kiracıya giden belge/açıklama talebi. Kiracı yalnız bu talebi görür, vakanın iç ayrıntısını görmez. */
export const documentRequests = pgTable("document_requests", {
  id: serial("id").primaryKey(),
  caseId: integer("case_id").notNull().references(() => cases.id),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  unitId: integer("unit_id").notNull(),
  items: jsonb("items").$type<string[]>().notNull(),
  message: text("message").notNull(),
  dueDate: day("due_date").notNull(),
  status: text("status").notNull().default("beklemede"), // beklemede | kismen | yanitlandi | kapandi
  responseText: text("response_text"),
  /** Kalem → yüklenen dosya kimlikleri (göç 0015). */
  itemFiles: jsonb("item_files").$type<Record<string, number[]>>(),
  closedAt: ts("closed_at"),
  respondedAt: ts("responded_at"),
  respondedBy: integer("responded_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Kiracının yüklediği belge dosyası: değiştirilemez (avm_app UPDATE/DELETE yetkisi yok), SHA-256 özetli. */
export const storedFiles = pgTable(
  "stored_files",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id"),
    sha256: text("sha256").notNull(),
    fileName: text("file_name").notNull(),
    mime: text("mime").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    content: bytea("content").notNull(),
    uploadedBy: integer("uploaded_by"),
    uploadedAt: ts("uploaded_at").notNull().defaultNow(),
    /** AVM tarafının iç dosyası (denetim belgesi, gizli müşteri fotoğrafı): RLS kiracıya göstermez (göç 0020). */
    internal: boolean("internal").notNull().default(false),
  },
  (t) => [index("stored_files_tenant_idx").on(t.tenantId, t.uploadedAt)],
);

/* ------------------------------------------------------------------ */
/* Ciro kirası tahakkuku                                               */
/* ------------------------------------------------------------------ */

export const accruals = pgTable(
  "accruals",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    leaseId: integer("lease_id").notNull(),
    unitId: integer("unit_id").notNull(),
    kind: accrualKindEnum("kind").notNull(),
    periodStart: day("period_start").notNull(),
    periodEnd: day("period_end").notNull(),
    turnover: money("turnover").notNull(),
    minRent: money("min_rent").notNull(),
    turnoverRent: money("turnover_rent").notNull(),
    payableRent: money("payable_rent").notNull(),
    additionalRent: money("additional_rent").notNull(), // asgari kiranın üzerindeki ciro kirası farkı
    alreadyInvoiced: money("already_invoiced").notNull().default(0),
    status: accrualStatusEnum("status").notNull().default("taslak"),
    /** Beyan gelmedi: yalnız asgari kira tahakkuk eder, ciro kirası beyan bekler. */
    declarationMissing: boolean("declaration_missing").notNull().default(false),
    auditCalculationVersion: smallint("audit_calculation_version"),
    caseId: integer("case_id"),
    /** Onayda dondurulan geç beyan cezası (taslakta boş; ekranda sözleşmeden hesaplanır). */
    lateDays: smallint("late_days"),
    latePenalty: numeric("late_penalty", { precision: 14, scale: 2, mode: "number" }),
    erpRef: text("erp_ref"),
    approvedBy: integer("approved_by"),
    approvedAt: ts("approved_at"),
    exportedAt: ts("exported_at"),
    // Tahakkuk defteri (göç 0015)
    /** beyan | duzeltme | vaka | mutabakat | ters_kayit | yil_sonu | yeniden_hesap (boş: eski kayıt). */
    origin: text("origin"),
    /** Ters kayıt ve beyan düzeltmesi farkının bağlı olduğu özgün tahakkuk. */
    refAccrualId: integer("ref_accrual_id"),
    note: text("note"),
    createdAt: ts("created_at").defaultNow(),
    cancelledBy: integer("cancelled_by"),
    cancelledAt: ts("cancelled_at"),
    erpBatchId: integer("erp_batch_id"),
  },
  (t) => [
    uniqueIndex("accruals_donem_uq").on(t.leaseId, t.kind, t.periodStart).where(sql`${t.kind} in ('aylik', 'yil_sonu')`),
    index("accruals_lease_period_idx").on(t.leaseId, t.periodStart),
  ],
);

/* ------------------------------------------------------------------ */
/* Kullanıcı, oturum, denetim izi                                      */
/* ------------------------------------------------------------------ */

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => organizations.id),
  tenantId: integer("tenant_id"),
  unitIds: integer("unit_ids").array(), // kiracı mağaza kullanıcısı için yetkili birimler
  mallIds: integer("mall_ids").array(), // boşsa organizasyonun tüm AVM'leri
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  title: text("title"),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  mfaEnabled: boolean("mfa_enabled").notNull().default(false),
  kvkkAcknowledgedAt: ts("kvkk_acknowledged_at"),
  lastLoginAt: ts("last_login_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
  // Bildirim tercihleri (göç 0013)
  weeklyDigest: boolean("weekly_digest").notNull().default(true),
  phone: text("phone"),
  reminderChannel: text("reminder_channel").notNull().default("yok"), // yok | whatsapp | sms
  reminderConsentAt: ts("reminder_consent_at"),
  // Yönetici geçici şifre verdiyse kullanıcı ilk girişte kendi şifresini belirler (göç 0024).
  mustChangePassword: boolean("must_change_password").notNull().default(false),
});

/** Davet ve şifre sıfırlama bağlantıları (göç 0024): yalnız özet saklanır, tek kullanımlık ve süreli. */
export const userTokens = pgTable("user_tokens", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull().references(() => organizations.id),
  userId: integer("user_id").notNull().references(() => users.id),
  kind: text("kind").notNull(), // davet | sifirlama
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: integer("created_by").references(() => users.id),
  createdAt: ts("created_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  revokedAt: ts("revoked_at"),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // token'ın SHA-256 özeti
  userId: integer("user_id").notNull().references(() => users.id),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
});

/** Yalnız eklemeye açık, hash zinciriyle bağlı denetim izi. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: ts("at").notNull().defaultNow(),
    orgId: integer("org_id"),
    userId: integer("user_id"),
    userEmail: text("user_email"),
    role: text("role"),
    mallId: integer("mall_id"),
    ip: text("ip"),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    before: jsonb("before"),
    after: jsonb("after"),
    reason: text("reason"),
    prevHash: text("prev_hash"),
    hash: text("hash"),
  },
  (t) => [index("audit_log_org_at_idx").on(t.orgId, t.at)],
);

export const apiKeys = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  orgId: integer("org_id").notNull(),
  mallId: integer("mall_id").notNull(),
  tenantId: integer("tenant_id").notNull(),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopes: text("scopes").array().notNull(),
  createdBy: integer("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  lastUsedAt: ts("last_used_at"),
  revokedAt: ts("revoked_at"),
});

/* ------------------------------------------------------------------ */
/* Kiracı karnesi: kira faturası ve tahsilat (ERP)                     */
/* ------------------------------------------------------------------ */

/** Aylık kira faturası ve tahsilatı. Ödeme gecikmesi karnedeki disiplin dayanağını ve hukuki takibi besler. */
export const rentPayments = pgTable(
  "rent_payments",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull().references(() => leases.id),
    accrualId: integer("accrual_id"),
    periodStart: day("period_start").notNull(),
    invoiceNo: text("invoice_no"),
    dueDate: day("due_date").notNull(),
    amount: money("amount").notNull(),
    paidAmount: money("paid_amount").notNull().default(0),
    paidAt: day("paid_at"),
    source: text("source").notNull().default("erp"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("rent_payments_lease_idx").on(t.leaseId, t.dueDate), index("rent_payments_mall_idx").on(t.mallId, t.dueDate)],
);

/* ------------------------------------------------------------------ */
/* İstatistiksel testler, saha testleri ve belge mutabakatı            */
/* Bu tablolar yalnız AVM tarafına açıktır (RLS: app.tenant_ids = '*'). */
/* ------------------------------------------------------------------ */

/** Analiz çalıştırmasıyla üretilen istatistik test sonuçları (korelasyon, Benford, eğilim …). */
export const testResults = pgTable(
  "test_results",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    runId: integer("run_id").notNull().references(() => analysisRuns.id),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull(),
    testCode: text("test_code").notNull(),
    periodStart: day("period_start").notNull(),
    periodEnd: day("period_end").notNull(),
    status: text("status").notNull(), // normal | izle | supheli | yetersiz_veri
    score: doublePrecision("score").notNull().default(0),
    metric: doublePrecision("metric"),
    metrics: jsonb("metrics").$type<Record<string, unknown>>().notNull().default({}),
    message: text("message").notNull(),
  },
  (t) => [index("test_results_run_unit_idx").on(t.runId, t.unitId), index("test_results_run_code_idx").on(t.runId, t.testCode, t.status)],
);

export type FieldFindingJson = { code: string; certainty: "kesin" | "guclu" | "zayif"; severity: number; title: string; message: string; gap?: number }[];

/** Gizli müşteri ziyareti. */
export const fieldVisits = pgTable(
  "field_visits",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull().references(() => units.id),
    leaseId: integer("lease_id").notNull(),
    caseId: integer("case_id"),
    visitDate: day("visit_date").notNull(),
    visitTime: text("visit_time").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    findings: jsonb("findings").$type<FieldFindingJson>().notNull().default([]),
    score: doublePrecision("score").notNull().default(0),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("field_visits_unit_idx").on(t.unitId, t.visitDate)],
);

/** Kiracı görüşmesi (hazır soru listesi). */
export const tenantInterviews = pgTable(
  "tenant_interviews",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull().references(() => units.id),
    leaseId: integer("lease_id").notNull(),
    caseId: integer("case_id"),
    interviewDate: day("interview_date").notNull(),
    interviewee: text("interviewee").notNull(),
    intervieweeTitle: text("interviewee_title"),
    answers: jsonb("answers").$type<Record<string, { answer: string; note?: string }>>().notNull(),
    findings: jsonb("findings").$type<FieldFindingJson>().notNull().default([]),
    score: doublePrecision("score").notNull().default(0),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("tenant_interviews_unit_idx").on(t.unitId, t.interviewDate)],
);

/** Tam gün satış gözlemi ve geçmiş beyanların yeniden tahmini. */
export const salesObservations = pgTable(
  "sales_observations",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull().references(() => units.id),
    leaseId: integer("lease_id").notNull(),
    caseId: integer("case_id"),
    observationDate: day("observation_date").notNull(),
    startTime: text("start_time").notNull(),
    endTime: text("end_time").notNull(),
    fullDay: boolean("full_day").notNull().default(true),
    coverage: doublePrecision("coverage").notNull().default(1),
    observedGross: money("observed_gross").notNull(), // KDV dahil
    vatRate: doublePrecision("vat_rate").notNull(),
    observedNet: money("observed_net").notNull(),
    receiptCount: integer("receipt_count"),
    customerCount: integer("customer_count"),
    note: text("note"),
    result: jsonb("result").$type<Record<string, unknown>>().notNull().default({}),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("sales_observations_unit_idx").on(t.unitId, t.observationDate)],
);

/** Belge mutabakatı kayıtları: muhasebe, vergi, franchise, alış, satış kanalı ve operasyon belgeleri. */
export const auditDocuments = pgTable(
  "audit_documents",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull().references(() => units.id),
    leaseId: integer("lease_id").notNull(),
    caseId: integer("case_id"),
    kind: text("kind").notNull(),
    periodStart: day("period_start").notNull(),
    periodEnd: day("period_end").notNull(),
    amount: money("amount").notNull(),
    rate: doublePrecision("rate"),
    vatIncluded: boolean("vat_included").notNull().default(false),
    outsideOkc: boolean("outside_okc").notNull().default(false),
    counterparty: text("counterparty"),
    note: text("note"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    fileName: text("file_name"),
    fileId: integer("file_id"),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("audit_documents_unit_idx").on(t.unitId, t.periodStart)],
);

/** Banka ekstresi satırları (POS tahsilatı, nakit yatırma, komisyon). */
export const bankLines = pgTable(
  "bank_lines",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    documentId: integer("document_id").notNull().references(() => auditDocuments.id),
    transactionRef: text("transaction_ref"),
    /** Hesap izi (son 4 hane + özet, açık numara tutulmaz); bkz. domain/reconciliation/bank accountRefOf. */
    accountRef: text("account_ref"),
    bank: text("bank"),
    txnDate: day("txn_date").notNull(),
    valueDate: day("value_date").notNull(),
    kind: text("kind").notNull(), // pos | nakit | komisyon | diger
    amount: money("amount").notNull(),
    commission: money("commission").notNull().default(0),
    terminalId: text("terminal_id"),
    merchantTaxNo: text("merchant_tax_no"),
    description: text("description").notNull().default(""),
  },
  (t) => [index("bank_lines_unit_date_idx").on(t.unitId, t.txnDate)],
);

/* ------------------------------------------------------------------ */
/* Omnikanal satış                                                     */
/* ------------------------------------------------------------------ */

export const omniChannelEnum = pgEnum("omni_kanal", ["tikla_al", "magazadan_gonderim", "magazada_siparis", "qr_siparis", "paket_servis", "online_iade_magazada", "online_genel"]);

/**
 * Kanal bazında aylık satış dökümü (e-ticaret altyapısı, platform raporu ya da kiracı dökümü).
 * `inDeclaration`: tutar kiracının aylık beyanına dahil mi (iade kanalında: beyandan düşülmüş mü).
 */
export const channelSales = pgTable(
  "channel_sales",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull().references(() => leases.id),
    month: day("month").notNull(),
    channel: omniChannelEnum("channel").notNull(),
    orderCount: integer("order_count").notNull().default(0),
    gross: money("gross").notNull().default(0),
    refunds: money("refunds").notNull().default(0),
    net: money("net").notNull(),
    inDeclaration: boolean("in_declaration").notNull(),
    source: text("source").notNull(), // eticaret_api | platform_raporu | kiraci_dokumu | denetci
    note: text("note"),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("channel_sales_uq").on(t.unitId, t.month, t.channel, t.source), index("channel_sales_mall_month_idx").on(t.mallId, t.month)],
);

/* ------------------------------------------------------------------ */
/* Risk bazlı yıllık denetim planı (göç 0009)                           */
/* ------------------------------------------------------------------ */

export const planStatusEnum = pgEnum("plan_durumu", ["taslak", "onayli"]);
export const planTestEnum = pgEnum("plan_testi", ["masa_basi", "belge_mutabakat", "yerinde_gozlem", "tam_denetim"]);
export const planItemStatusEnum = pgEnum("plan_kalem_durumu", ["planlandi", "devam", "tamamlandi", "iptal"]);

export const auditPlans = pgTable(
  "audit_plans",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    year: integer("year").notNull(),
    status: planStatusEnum("status").notNull().default("taslak"),
    capacityDays: numeric("capacity_days", { precision: 8, scale: 1, mode: "number" }).notNull(),
    dayRate: money("day_rate").notNull(),
    sampleRate: numeric("sample_rate", { precision: 5, scale: 4, mode: "number" }).notNull(),
    note: text("note"),
    createdBy: integer("created_by"),
    approvedBy: integer("approved_by"),
    approvedAt: ts("approved_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("audit_plans_uq").on(t.mallId, t.year)],
);

export const auditPlanItems = pgTable(
  "audit_plan_items",
  {
    id: serial("id").primaryKey(),
    planId: integer("plan_id")
      .notNull()
      .references(() => auditPlans.id, { onDelete: "cascade" }),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull().references(() => leases.id),
    month: day("month").notNull(),
    test: planTestEnum("test").notNull(),
    reason: text("reason").notNull(), // kesin | not | risk | orneklem
    reasonText: text("reason_text").notNull(),
    grade: text("grade"),
    risk: doublePrecision("risk"),
    expectedBenefit: money("expected_benefit").notNull(),
    cost: money("cost").notNull(),
    days: numeric("days", { precision: 6, scale: 1, mode: "number" }).notNull(),
    status: planItemStatusEnum("status").notNull().default("planlandi"),
    caseId: integer("case_id").references(() => cases.id),
    resultNote: text("result_note"),
    completedAt: ts("completed_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("audit_plan_items_uq").on(t.planId, t.leaseId), index("audit_plan_items_mall_month_idx").on(t.mallId, t.month)],
);

/* ------------------------------------------------------------------ */
/* Hukuki takip: ihtarname, cezai şart, tahsilat (göç 0011)             */
/* ------------------------------------------------------------------ */

export const legalKindEnum = pgEnum("hukuk_turu", ["odeme_ihtari", "beyan_ihtari", "eksik_beyan"]);
export const legalStatusEnum = pgEnum("hukuk_durumu", ["taslak", "gonderildi", "teblig_edildi", "odendi", "dava", "icra", "kapandi"]);

export type LegalItem = { label: string; period?: string | null; due?: string | null; amount: number; kind: "kira" | "ceza" | "fark" };

export const legalFiles = pgTable(
  "legal_files",
  {
    id: serial("id").primaryKey(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull().references(() => leases.id),
    caseId: integer("case_id").references(() => cases.id),
    kind: legalKindEnum("kind").notNull(),
    status: legalStatusEnum("status").notNull().default("taslak"),
    title: text("title").notNull(),
    items: jsonb("items").$type<LegalItem[]>().notNull().default([]),
    principal: money("principal").notNull(),
    penalty: money("penalty").notNull().default(0),
    interestRate: numeric("interest_rate", { precision: 6, scale: 4, mode: "number" }).notNull().default(0),
    noticeDays: integer("notice_days").notNull().default(30),
    noticeText: text("notice_text").notNull(),
    notary: text("notary"),
    sentAt: day("sent_at"),
    servedAt: day("served_at"),
    deadline: day("deadline"),
    closedAt: ts("closed_at"),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("legal_files_lease_idx").on(t.leaseId, t.createdAt), index("legal_files_mall_idx").on(t.mallId, t.status)],
);

export const legalEvents = pgTable(
  "legal_events",
  {
    id: serial("id").primaryKey(),
    fileId: integer("file_id")
      .notNull()
      .references(() => legalFiles.id, { onDelete: "cascade" }),
    mallId: integer("mall_id").notNull(),
    kind: text("kind").notNull(), // olusturuldu | gonderildi | teblig | tahsilat | not | durum
    body: text("body").notNull(),
    amount: money("amount"),
    eventDate: day("event_date").notNull(),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("legal_events_file_idx").on(t.fileId, t.eventDate)],
);

/* ------------------------------------------------------------------ */
/* Bildirimler (göç 0013)                                              */
/* ------------------------------------------------------------------ */

/** Gönderilen (ya da demo modunda gönderilecek olan) her e-posta, WhatsApp ve SMS. dedupe_key aynı bildirimin iki kez gitmesini önler. */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id").notNull(),
    mallId: integer("mall_id"),
    tenantId: integer("tenant_id"),
    userId: integer("user_id").references(() => users.id),
    kind: text("kind").notNull(), // haftalik_ozet | beyan_hatirlatma | belge_hatirlatma | deneme | destek_talebi | destek_yaniti | sihirbaz_eposta
    channel: text("channel").notNull(), // eposta | whatsapp | sms
    recipient: text("recipient").notNull(),
    subject: text("subject"),
    body: text("body").notNull(),
    status: text("status").notNull().default("bekliyor"), // bekliyor | gonderildi | demo | atlandi | hata
    providerId: text("provider_id"),
    error: text("error"),
    dedupeKey: text("dedupe_key").notNull(),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    sentAt: ts("sent_at"),
  },
  (t) => [uniqueIndex("notifications_dedupe_idx").on(t.dedupeKey), index("notifications_org_created_idx").on(t.orgId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Saha kanıtları: çevrimdışı denetçi formu (göç 0014)                  */
/* ------------------------------------------------------------------ */

export const fieldEvidence = pgTable(
  "field_evidence",
  {
    id: serial("id").primaryKey(),
    clientId: text("client_id").notNull(),
    mallId: integer("mall_id").notNull(),
    tenantId: integer("tenant_id").notNull(),
    unitId: integer("unit_id").notNull(),
    leaseId: integer("lease_id").notNull(),
    caseId: integer("case_id"),
    planItemId: integer("plan_item_id"),
    kind: text("kind").notNull(), // gozlem | kasa_kontrolu | gizli_musteri | diger
    startedAt: ts("started_at").notNull(),
    capturedAt: ts("captured_at").notNull(),
    sentAt: ts("sent_at").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    clockSkewSec: integer("clock_skew_sec").notNull().default(0),
    lat: doublePrecision("lat"),
    lon: doublePrecision("lon"),
    accuracyM: doublePrecision("accuracy_m"),
    distanceM: doublePrecision("distance_m"),
    checklist: jsonb("checklist").$type<Record<string, string>>().notNull().default({}),
    counts: jsonb("counts").$type<Record<string, number | null>>().notNull().default({}),
    note: text("note"),
    photoCount: integer("photo_count").notNull().default(0),
    device: text("device"),
    createdBy: integer("created_by").notNull(),
  },
  (t) => [uniqueIndex("field_evidence_client_uq").on(t.clientId), index("field_evidence_unit_idx").on(t.unitId, t.capturedAt)],
);

export const fieldEvidencePhotos = pgTable(
  "field_evidence_photos",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    evidenceId: integer("evidence_id").notNull(),
    mallId: integer("mall_id").notNull(),
    sha256: text("sha256").notNull(),
    mime: text("mime").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    takenAt: ts("taken_at").notNull(),
    content: bytea("content").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("field_evidence_photos_uq").on(t.evidenceId, t.sha256)],
);

/* ------------------------------------------------------------------ */
/* ERP partisi (göç 0015)                                              */
/* ------------------------------------------------------------------ */

/** İndirme anında sabitlenen ERP dosyası: satırlar, tutar ve SHA-256 özeti; durum adımları ve alıcı işlem numarası. */
export const erpBatches = pgTable(
  "erp_batches",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id").notNull(),
    mallId: integer("mall_id").notNull(),
    ref: text("ref").notNull(),
    kind: text("kind").notNull(),
    period: text("period"),
    accrualIds: integer("accrual_ids").array().notNull(),
    rowCount: integer("row_count").notNull(),
    total: numeric("total", { precision: 16, scale: 2, mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    content: text("content").notNull(),
    /** hazir | iletildi | kabul | kismi | ret | iptal */
    status: text("status").notNull().default("hazir"),
    receiverRef: text("receiver_ref"),
    rejectedIds: integer("rejected_ids").array(),
    note: text("note"),
    createdBy: integer("created_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    sentBy: integer("sent_by"),
    sentAt: ts("sent_at"),
    decidedBy: integer("decided_by"),
    decidedAt: ts("decided_at"),
  },
  (t) => [uniqueIndex("erp_batches_ref_idx").on(t.ref)],
);

/* ------------------------------------------------------------------ */
/* AI denetim sihirbazı: e-posta taslakları ve onay akışı (göç 0017)   */
/* ------------------------------------------------------------------ */

export type AiDraftSendLog = { to: string; cc?: string[]; status: string; error?: string; providerId?: string; at: string; attachments?: { file: string; sha256: string; bytes: number }[] }[];

/**
 * Sihirbazın hazırladığı e-posta. Kendiliğinden gönderilmez: taslak → (onay bekliyor) → kullanıcı onayıyla gönderildi.
 * Onaylanan konu + metin + alıcıların SHA-256 özeti approved_sha256'da saklanır.
 */
export const aiDrafts = pgTable(
  "ai_drafts",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id").notNull(),
    mallIds: integer("mall_ids").array().notNull(),
    leaseId: integer("lease_id"),
    /** bulgu_bildirimi | yonetim_ozeti | belge_talebi | ihtar_on_yazisi | toplanti | serbest */
    kind: text("kind").notNull(),
    /** yonetim | kiraci | hukuk | ic */
    audience: text("audience").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    recipients: text("recipients").array().notNull(),
    cc: text("cc").array().notNull().default(sql`'{}'`),
    /** rapor_docx | sunum_pptx | calisma_xlsx | magaza_docx */
    attachments: text("attachments").array().notNull().default(sql`'{}'`),
    scope: jsonb("scope").$type<{ mallIds?: number[]; leaseId?: number | null; month?: string }>().notNull().default({}),
    /** taslak | onay_bekliyor | gonderildi | hata | reddedildi | iptal */
    status: text("status").notNull().default("taslak"),
    generator: text("generator").notNull(),
    createdBy: integer("created_by").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedBy: integer("updated_by"),
    updatedAt: ts("updated_at"),
    submittedBy: integer("submitted_by"),
    submittedAt: ts("submitted_at"),
    approvedBy: integer("approved_by"),
    approvedAt: ts("approved_at"),
    approvedSha256: text("approved_sha256"),
    sentAt: ts("sent_at"),
    sendLog: jsonb("send_log").$type<AiDraftSendLog>(),
    rejectNote: text("reject_note"),
    rejectedBy: integer("rejected_by"),
    rejectedAt: ts("rejected_at"),
  },
  (t) => [index("ai_drafts_org_status_idx").on(t.orgId, t.status, t.createdAt)],
);

/** Koşu adımının bir satırı: çeviri anahtarı (Türkçe metin) ve yer tutucu değerleri. */
export type AiRunLine = { t: string; v?: Record<string, string | number> };
export type AiRunStep = {
  key: string;
  status: "tamam" | "uyari" | "atlandi" | "hata";
  title: string;
  lines: AiRunLine[];
  count?: number | null;
  href?: string | null;
  ms: number;
  at: string;
};

/** "AI ile yap" koşusu: sihirbazın tüm adımları sırayla çalıştırdığı kayıt (göç 0018). */
export const aiRuns = pgTable(
  "ai_runs",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id").notNull(),
    mallIds: integer("mall_ids").array().notNull(),
    month: day("month").notNull(),
    /** calisiyor | tamamlandi | hata | iptal */
    status: text("status").notNull().default("calisiyor"),
    steps: jsonb("steps").$type<AiRunStep[]>().notNull().default([]),
    summary: jsonb("summary").$type<{ headline: string; paragraphs: string[]; bullets: string[] }>(),
    analysisRunId: integer("analysis_run_id"),
    draftId: integer("draft_id"),
    generator: text("generator").notNull(),
    startedBy: integer("started_by").notNull(),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
  },
  (t) => [index("ai_runs_org_idx").on(t.orgId, t.startedAt)],
);

/* ------------------------------------------------------------------ */
/* Destek ve yazışma (göç 0016)                                        */
/* ------------------------------------------------------------------ */

/**
 * Kullanıcının denetim ekibiyle yazıştığı talep: bulgu ve vaka değerlendirmesi, beyan sorusu, sistem sorunu, öneri.
 * Kiracı boşsa talep yalnız AVM tarafında görünür; kiracı doluysa o kiracının kullanıcıları da görür (RLS).
 */
export const supportTickets = pgTable(
  "support_tickets",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id").notNull(),
    mallId: integer("mall_id"),
    tenantId: integer("tenant_id"),
    unitId: integer("unit_id"),
    caseId: integer("case_id"),
    requestId: integer("request_id"),
    periodMonth: day("period_month"),
    /** bulgu | beyan | sistem | oneri | genel */
    category: text("category").notNull(),
    /** dusuk | normal | yuksek | acil */
    priority: text("priority").notNull().default("normal"),
    /** yeni | inceleniyor | bilgi_bekleniyor | cozuldu | kapandi */
    status: text("status").notNull().default("yeni"),
    subject: text("subject").notNull(),
    requesterId: integer("requester_id")
      .notNull()
      .references(() => users.id),
    /** kullanici: kullanıcı açtı; denetci: denetim ekibi kiracıyla yazışma başlattı. */
    origin: text("origin").notNull().default("kullanici"),
    assignedTo: integer("assigned_to").references(() => users.id),
    outcome: text("outcome"),
    resolutionNote: text("resolution_note"),
    rating: smallint("rating"),
    ratingNote: text("rating_note"),
    context: jsonb("context").$type<{ page?: string | null; version?: string | null; userAgent?: string | null; error?: string | null }>(),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    dueAt: ts("due_at"),
    firstResponseAt: ts("first_response_at"),
    lastPartyAt: ts("last_party_at"),
    lastSupportAt: ts("last_support_at"),
    resolvedAt: ts("resolved_at"),
    closedAt: ts("closed_at"),
  },
  (t) => [
    index("support_tickets_org_status_idx").on(t.orgId, t.status, t.updatedAt),
    index("support_tickets_tenant_idx").on(t.tenantId, t.updatedAt),
    index("support_tickets_case_idx").on(t.caseId),
    index("support_tickets_requester_idx").on(t.requesterId),
  ],
);

/** Yazışma satırı. Değiştirilemez ve silinemez; iç not kiracı oturumunda RLS ile gizlidir. */
export const supportMessages = pgTable(
  "support_messages",
  {
    id: serial("id").primaryKey(),
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => supportTickets.id),
    orgId: integer("org_id").notNull(),
    mallId: integer("mall_id"),
    tenantId: integer("tenant_id"),
    unitId: integer("unit_id"),
    authorId: integer("author_id").references(() => users.id),
    /** taraf | destek | sistem */
    side: text("side").notNull(),
    /** mesaj | ic_not | olay */
    kind: text("kind").notNull().default("mesaj"),
    body: text("body").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("support_messages_ticket_idx").on(t.ticketId, t.createdAt)],
);

export const supportAttachments = pgTable(
  "support_attachments",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => supportTickets.id),
    messageId: integer("message_id")
      .notNull()
      .references(() => supportMessages.id),
    orgId: integer("org_id").notNull(),
    mallId: integer("mall_id"),
    tenantId: integer("tenant_id"),
    unitId: integer("unit_id"),
    internal: boolean("internal").notNull().default(false),
    sha256: text("sha256").notNull(),
    fileName: text("file_name").notNull(),
    mime: text("mime").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    content: bytea("content").notNull(),
    uploadedBy: integer("uploaded_by"),
    uploadedAt: ts("uploaded_at").notNull().defaultNow(),
  },
  (t) => [index("support_attachments_ticket_idx").on(t.ticketId)],
);

/** Kullanıcının talebi en son okuduğu an (okunmamış yanıt işareti). */
export const supportReads = pgTable(
  "support_reads",
  {
    ticketId: integer("ticket_id")
      .notNull()
      .references(() => supportTickets.id),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    readAt: ts("read_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.userId] })],
);
