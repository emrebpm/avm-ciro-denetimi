/**
 * Sihirbazın "bilgi föyü": veritabanından toplanan, adımların, metin üreticisinin (demo ya da Claude),
 * raporun ve sunumun ortak kullandığı yapılandırılmış veri. Rakamlar yalnız buradan gelir;
 * metin üreticisi rakam uydurmaz, föydeki rakamı yazar.
 */
import type { Grade, SignalGroup } from "@/domain/scorecard";
import type { SignalSource } from "@/domain/signals/types";
import { possessive } from "@/lib/tr";

export type SignalLite = Pick<SignalGroup, "source" | "code" | "title" | "certainty" | "severity" | "months" | "rentEffect" | "turnoverEffect" | "action" | "message" | "href" | "lastPeriod">;

/** Portföydeki bir mağaza (sözleşme) satırı: karne, kontrol işaretleri, öneri. */
export type StoreLine = {
  leaseId: number;
  unitId: number;
  mallId: number;
  tenantId: number;
  brand: string;
  tenant: string;
  unit: string;
  mall: string;
  category: string;
  categoryName: string;
  netM2: number;
  score: number;
  grade: Grade;
  /** Beyan uyum riski 0–100. */
  risk: number;
  certain: boolean;
  rentEffect: number;
  turnoverEffect: number;
  churn: number;
  turnover12: number;
  yoy12: number | null;
  yoy3: number | null;
  ocr: number | null;
  m2Sales: number;
  overdue: number;
  overdue30: number;
  oldestOverdueDays: number;
  late: number;
  missing: number;
  monthsToExpiry: number;
  /** Karar önerisi (karnenin ilk önerisi). */
  action: string;
  actionKey: string;
  reason: string;
  signals: SignalLite[];
  warnings: string[];
};

export type MonthCompare = { key: "cur" | "prev" | "ly"; month: string; net: number; declared: number; expected: number; onTime: number; flagged: number | null; certain: number | null; loss: number | null };

export type PortfolioFacts = {
  today: string;
  /** Son kapanmış ay (karne penceresinin sonu). */
  month: string;
  /** Son analizin ayı (denetim masası). */
  riskMonth: string | null;
  mallNames: string[];
  hasData: boolean;
  kpi: {
    monthNet: number;
    monthYoy: number | null;
    declared: number;
    expected: number;
    late: number;
    onTimeShare: number | null;
    evidenceShare: number | null;
    zShare: number | null;
    noneUnits: number;
    openCases: number;
    flagged: number;
    certain: number;
    flaggedRentLoss: number;
    scoredUnits: number;
  };
  grades: Record<Grade, number>;
  stores: StoreLine[];
  totals: {
    leases: number;
    /** Uyum riski ≥ 30 ya da kesin işaretli mağazaların tahmini kira etkisi (karne, 12 ay). */
    rentEffect: number;
    turnoverEffect: number;
    overdue: number;
    overdue30: number;
    churnHigh: number;
    missingDecl: number;
    lateDecl: number;
  };
  bySource: { source: SignalSource; label: string; stores: number; rentEffect: number }[];
  byCategory: { category: string; stores: number; turnover12: number; avgScore: number; flagged: number; rentEffect: number }[];
  zMissing: { unit_id: number; code: string; brand: string; mall: string; has_pos: boolean; declared: boolean }[];
  certainQueue: { unit_id: number; brand: string; unit_code: string; mall: string; month: string; rule_codes: string[]; message: string; rent_loss: number }[];
  monthCompare: MonthCompare[];
  actions: { key: string; label: string; count: number; rentEffect: number }[];
  pending: { corrections: number; drafts: number; missingAccruals: number };
  contracts: { total: number; noPenalty: number; noProtocol: number; noRecordsAccess: number; expiring6: number };
  external: { lastFootfall: string | null; lastIndex: string | null };
  docRequests: { open: number; overdue: number };
  legalOpen: number;
};

/** Mağaza dosyası: derin denetim adımının ve mağaza bazlı yazışmanın verisi. */
export type BridgeMonth = { month: string; declared: number | null; zNet: number | null; zCoverage: number | null; recalculated: number | null; gap: number | null };

export type StoreDossier = {
  line: StoreLine;
  contractNo: string;
  startDate: string;
  endDate: string;
  dueDay: number;
  minRent: number;
  tiers: { from: number; rate: number }[];
  penaltyText: string;
  documentProtocol: boolean;
  recordsAccess: boolean;
  isFranchise: boolean;
  benchmark: { m2Sales: number | null; ocr: number | null; yoy: number | null; cashShare: number | null; refundRate: number | null; basket: number | null };
  rank: number;
  peers: number;
  monthly: { month: string; net: number; rent: number | null; min_rent: number | null }[];
  bridge: { months: BridgeMonth[]; declared: number; audited: number; gap: number; additionalRent: number; findings: number } | null;
  lateDetail: { month: string; days: number; penalty: number }[];
  openCase: { id: number; status: string; title: string } | null;
  openRequests: number;
  legalFiles: number;
  contacts: { name: string; email: string; role: string }[];
};

/* ------------------------------------------------------------------ */
/* Veri kalitesi                                                       */
/* ------------------------------------------------------------------ */

export type QualityPart = { key: string; label: string; score: number; detail: string; weight: number };

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

function contractGaps(c: PortfolioFacts["contracts"]): string {
  const parts = [c.noPenalty ? `${c.noPenalty} sözleşmede geç beyan cezası` : "", c.noProtocol ? `${c.noProtocol} sözleşmede belge protokolü` : "", c.noRecordsAccess ? `${c.noRecordsAccess} sözleşmede kayıt inceleme hakkı` : ""].filter(Boolean);
  return parts.length ? `${parts.join(", ")} maddesi yok` : "Tüm sözleşmelerde ceza, belge protokolü ve kayıt inceleme maddesi var";
}

/**
 * Denetime hazırlık (veri kalitesi) puanı, 0–100. Ağırlıklar: beyan alımı %30, zamanında beyan %15,
 * belge (Z/POS) kapsamı %30, sözleşme maddeleri %15, dış veri tazeliği %10.
 */
export function dataQuality(f: Pick<PortfolioFacts, "kpi" | "contracts" | "external" | "today">): { score: number; parts: QualityPart[] } {
  const k = f.kpi;
  const received = k.expected ? clamp01(k.declared / k.expected) : 0;
  const onTime = k.onTimeShare ?? 0;
  const evidence = k.evidenceShare ?? 0;
  const c = f.contracts;
  const contract = c.total ? clamp01(1 - (c.noPenalty * 0.4 + c.noProtocol * 0.4 + c.noRecordsAccess * 0.2) / c.total) : 0;
  const ageDays = (d: string | null) => (d ? Math.max(0, (Date.parse(`${f.today}T00:00:00Z`) - Date.parse(`${d.slice(0, 10)}T00:00:00Z`)) / 86_400_000) : 999);
  const footAge = ageDays(f.external.lastFootfall);
  const ext = footAge <= 3 ? 1 : footAge <= 14 ? 0.6 : footAge <= 45 ? 0.3 : 0;
  const pct = (v: number) => `%${Math.round(v * 100)}`;
  const parts: QualityPart[] = [
    { key: "beyan", label: "Beyan alımı", score: received, weight: 0.3, detail: `${k.declared} / ${k.expected} aylık beyan geldi (${pct(received)})` },
    { key: "zaman", label: "Zamanında beyan", score: onTime, weight: 0.15, detail: `Süresinde gelen beyan oranı ${pct(onTime)}` },
    { key: "belge", label: "Belge kapsamı (Z / POS)", score: evidence, weight: 0.3, detail: `Beyan edilen cironun ${possessive(pct(evidence))} Z raporu ya da banka POS kaydıyla destekleniyor` },
    { key: "sozlesme", label: "Sözleşme maddeleri", score: contract, weight: 0.15, detail: contractGaps(c) },
    { key: "dis", label: "Dış veri tazeliği", score: ext, weight: 0.1, detail: f.external.lastFootfall ? `Ziyaretçi sayacı son veri ${f.external.lastFootfall.slice(0, 10)}` : "Ziyaretçi sayacı verisi yok" },
  ];
  const score = Math.round(parts.reduce((a, p) => a + p.score * p.weight, 0) * 100);
  return { score, parts };
}

/* ------------------------------------------------------------------ */
/* Denetim planı önerisi                                               */
/* ------------------------------------------------------------------ */

/** Eylem türüne göre tahmini iş yükü (adam-gün) ve tipik geri kazanım oranı. Başlangıç değerleri; pilotta kalibre edilir. */
export const ACTION_EFFORT: Record<string, { days: number; label: string; recovery: number; order: number }> = {
  tam_denetim: { days: 3, label: "Tam denetim (kayıt + saha)", recovery: 0.7, order: 1 },
  ihtar: { days: 0.5, label: "Hukuki takip / ihtar", recovery: 0.6, order: 2 },
  yerinde_denetim: { days: 1, label: "Yerinde denetim (gözlem, kasa)", recovery: 0.5, order: 3 },
  belge_iste: { days: 0.5, label: "Belge talebi ve masa başı inceleme", recovery: 0.4, order: 4 },
  ceza: { days: 0.25, label: "Geç beyan cezası tahakkuku", recovery: 0.8, order: 5 },
  gorusme: { days: 0.25, label: "Kiracı görüşmesi", recovery: 0.2, order: 6 },
  odeme_takibi: { days: 0.25, label: "Tahsilat hatırlatması", recovery: 0.5, order: 7 },
  kiralama: { days: 0.25, label: "Kiralama ekibine iletim", recovery: 0, order: 8 },
  yenileme: { days: 0.25, label: "Yenileme hazırlığı", recovery: 0, order: 9 },
  izle: { days: 0, label: "İzleme", recovery: 0, order: 10 },
};

export type PlanLine = { store: StoreLine; action: string; label: string; days: number; expected: number; ratio: number; quarter: 1 | 2 | 3 | 4 };

/**
 * Risk bazlı denetim planı: her mağaza için en ağır önerilen eylem; beklenen geri kazanım = kira etkisi × eylemin
 * tipik geri kazanım oranı (ödeme ihtarında vadesi geçen tutar). Sıra: kesin işaret önce, sonra geri kazanım / adam-gün.
 * Çeyrek ataması kapasiteye göre (adam-gün / çeyrek).
 */
export function buildPlan(stores: StoreLine[], capacityPerQuarter = 20): { lines: PlanLine[]; totalDays: number; expected: number } {
  const lines: PlanLine[] = [];
  for (const s of stores) {
    const key = s.actionKey in ACTION_EFFORT ? s.actionKey : "izle";
    if (key === "izle" || key === "yenileme" || key === "kiralama") continue;
    const e = ACTION_EFFORT[key];
    const base = key === "ihtar" || key === "odeme_takibi" ? Math.max(s.overdue, s.rentEffect) : s.rentEffect;
    const expected = Math.round(base * e.recovery);
    lines.push({ store: s, action: key, label: e.label, days: e.days, expected, ratio: e.days ? expected / e.days : expected, quarter: 1 });
  }
  lines.sort((a, b) => Number(b.store.certain) - Number(a.store.certain) || ACTION_EFFORT[a.action].order - ACTION_EFFORT[b.action].order || b.ratio - a.ratio);
  let used = 0;
  for (const l of lines) {
    used += l.days;
    l.quarter = Math.min(4, Math.floor((used - 0.0001) / capacityPerQuarter) + 1) as PlanLine["quarter"];
  }
  return { lines, totalDays: Math.round(lines.reduce((a, l) => a + l.days, 0) * 4) / 4, expected: lines.reduce((a, l) => a + l.expected, 0) };
}
