import type { RentTier, RuleParams, TurnoverDefinition } from "@/db/schema";

export type Certainty = "kesin" | "guclu" | "zayif";

export type UnitInfo = {
  unitId: number;
  leaseId: number;
  mallId: number;
  tenantId: number;
  unitCode: string;
  brandName: string;
  categoryCode: string;
  netM2: number;
  leaseStart: string;
  leaseEnd: string;
  definition: TurnoverDefinition;
  /** Beyan süresi: dönemi izleyen ayın bu günü. */
  dueDay: number;
  /** Ayın ilk günü için geçerli asgari kira ve kademeler. */
  termsFor: (month: string) => { minRent: number; tiers: RentTier[] };
};

/** Aylık beyan (güncel sürüm). */
export type DeclRow = {
  leaseId?: number;
  month: string; // ayın ilk günü
  gross: number;
  refunds: number;
  discounts: number;
  net: number;
  vat: number;
  cash: number;
  card: number;
  other: number;
  receipts: number;
  isLate: boolean;
  version: number;
};

/** 3 aylık veya yıllık dönem beyanı. */
export type PeriodDecl = {
  leaseId?: number;
  type: "uc_aylik" | "yillik";
  start: string;
  end: string;
  net: number;
  gross: number;
  refunds: number;
  discounts: number;
  isLate: boolean;
};

export type ZRow = {
  tenantId?: number;
  date: string;
  deviceId: number;
  zNo: number;
  cumulative: number;
  net: number;
  vat: number;
  card: number;
  cash: number;
  receipts: number;
};

export type PosRow = { date: string; deviceId: number; card: number; txn: number; tenantId?: number };

export type MallDayRow = { date: string; footfall: number; isOpen: boolean; counterStatus: string };

export type ActivityRow = { date: string; kwh: number };

export type Closure = { start: string; end: string; reason: string };

export type CalendarFlags = {
  holiday: boolean;
  arefe: boolean;
  school: boolean;
  campaign: boolean;
  payday: boolean;
};

export type RuleConfig = { code: string; certainty: Certainty; weight: number; enabled: boolean; params: RuleParams };

export type AnalysisInput = {
  months: string[]; // analiz edilecek tam aylar (ayın ilk günü)
  lastDataDate: string; // verinin son günü (dün)
  units: UnitInfo[];
  leasesByUnit?: Map<number, UnitInfo[]>;
  sales: Map<number, Map<string, DeclRow>>; // unitId → ay → güncel aylık beyan
  periods: Map<number, PeriodDecl[]>; // unitId → 3 aylık ve yıllık beyanlar
  z: Map<number, ZRow[]>; // unitId → Z raporları (tarih sıralı)
  pos: Map<number, PosRow[]>;
  mallDays: Map<number, Map<string, MallDayRow>>;
  activity: Map<number, Map<string, ActivityRow>>;
  closures: Map<number, Closure[]>;
  calendar: Map<number, Map<string, CalendarFlags>>; // mallId → tarih → bayraklar
  rain: Map<number, Map<string, number>>; // mallId → tarih → yağış (mm)
  cpi: Map<string, Map<string, number>>; // kategori TÜFE kodu → ay → endeks
  categoryCpiCode: Map<string, string>;
  lateAndCorrections: Map<number, Map<string, { late: number; corrections: number }>>; // unitId → beyan ayı → sayılar
  rules: RuleConfig[];
  /** Regresyon modelinin kayan başlangıçlı tahminleri: unitId → ay → beklenen ve %95 aralık. */
  regression?: Map<number, Map<string, { expected: number; lower: number; upper: number }>>;
  /** Saha testleri ve belge mutabakatından gelen bulgular: unitId → ay → bulgular (R31–R34). */
  external?: Map<number, Map<string, ExternalFinding[]>>;
  auditCapacity: number; // aylık yerinde denetim kapasitesi
  randomShare: number; // kapasitenin rastgele örneklem payı (0,2)
};

export type ExternalFinding = {
  ruleCode: string;
  severity: number;
  gapAmount: number | null;
  message: string;
  details: Record<string, unknown>;
};

export type FindingOut = {
  unitId: number;
  month: string;
  ruleCode: string;
  certainty: Certainty;
  severity: number;
  metric: number | null;
  threshold: number | null;
  gapAmount: number | null;
  message: string;
  details: Record<string, unknown>;
  suppressed: boolean;
  suppressionReason: string | null;
  /** Dönem farkı gibi birden çok aya yayılan bulgularda, ay ay hesaplanmış kira etkisi (varsa skor bunu kullanır). */
  rentImpact?: number | null;
};

export type MonthlyForecastOut = {
  unitId: number;
  month: string;
  declared: number;
  peer: number | null;
  traffic: number | null;
  regression: number | null;
  regressionLower: number | null;
  regressionUpper: number | null;
  weights: { peer: number; traffic: number; regression: number };
  expected: number;
  lower: number;
  upper: number;
  coldStart: boolean;
};

export type RiskOut = {
  unitId: number;
  month: string;
  probability: number;
  declared: number;
  estTurnoverGap: number;
  estRentLoss: number;
  priority: number;
  hasCertain: boolean;
  inRandomSample: boolean;
  explanation: {
    ruleCode: string;
    certainty: Certainty;
    weight: number;
    severity: number;
    contribution: number;
    message: string;
  }[];
};

export type AnalysisOutput = {
  monthly: MonthlyForecastOut[];
  findings: FindingOut[];
  risks: RiskOut[];
  stats: Record<string, unknown>;
};
