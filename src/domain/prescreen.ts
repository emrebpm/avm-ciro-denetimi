/*
 * 48 saatte ön tarama (17.12.2026, parti 4, öneri 4). AVM'nin gönderdiği yalnız iki dosyayla (sözleşmeler ve son 24 ayın
 * aylık beyanları) çalışan analiz: Z raporu, POS, banka, ziyaretçi sayacı, saha ve belge verisi kullanılmaz. Sonuç
 * "şu mağazalarda sapma var, tahmini kira etkisi şu kadar" raporudur; bulgu değil, denetime nereden başlanacağıdır.
 */
import type { AnalysisInput, AnalysisOutput, UnitInfo } from "@/domain/analytics/types";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { riskLevel, type RiskLevel } from "@/domain/risk";
import { leaseForMonth } from "@/domain/leases";
import { addMonths } from "@/lib/dates";

/**
 * Yalnız sözleşme ve beyandan çalışan kurallar: emsal tahmin aralığı (R09), ciro kirası eşiğinde yığılma (R11), iade
 * oranı (R14), brüt − iade − indirim tutarlılığı (R16), m² verimliliği (R17), dönem beyanı ile aylıklar (R24), nakit
 * payı (R08, beyanda ödeme kırılımı varsa).
 */
export const PRESCREEN_RULES = ["R09", "R11", "R14", "R16", "R17", "R24", "R08"] as const;
export const PRESCREEN_MONTHS = 24;
/** Bu olasılıktan itibaren ay "sapmalı" sayılır (Genel bakıştaki şüpheli eşiğiyle aynı). */
export const FLAG_PROBABILITY = 30;

const RULES = new Map(RULE_CATALOG.map((r) => [r.code, r]));
const CERTAINTY_RANK = { kesin: 0, guclu: 1, zayif: 2 } as const;

/** Analiz girdisinden sözleşme ve beyan dışındaki her kaynağı çıkarır; yalnız ön tarama kuralları açık kalır. */
export function prescreenInput(input: AnalysisInput): AnalysisInput {
  const allowed = new Set<string>(PRESCREEN_RULES);
  return {
    ...input,
    z: new Map(),
    pos: new Map(),
    mallDays: new Map(),
    activity: new Map(),
    closures: new Map(),
    calendar: new Map(),
    rain: new Map(),
    lateAndCorrections: new Map(),
    regression: undefined,
    external: undefined,
    rules: input.rules.map((r) => ({ ...r, enabled: r.enabled && allowed.has(r.code) })),
  };
}

export type PrescreenStore = {
  unitId: number;
  leaseId: number;
  mallId: number;
  tenantId: number;
  unitCode: string;
  brandName: string;
  categoryCode: string;
  /** Olasılığı eşiği geçen ay sayısı (24 ay içinde). */
  flaggedMonths: number;
  maxProbability: number;
  level: RiskLevel;
  /** En çok ayda görülen kural; eşitlikte belgeye dayalı ve ağırlığı büyük olan. */
  topRule: string;
  rules: string[];
  /** Son 12 ayın beyanı ve emsal modelinin beklediği ciro (sözleşme ciro tanımıyla, KDV hariç). */
  declared12: number;
  expected12: number;
  /** Beyanın beklenene göre farkı (−0,18 = %18 düşük); beklenen yoksa null. */
  deviation12: number | null;
  /** Sapmalı aylardaki tahmini ek ciro kirası toplamı (24 ay). */
  impact: number;
};

export type PrescreenSummary = {
  from: string;
  to: string;
  months: number;
  stores: number;
  tenants: number;
  /** Beklenen aylık beyanların kaçı dosyada var (0–1). */
  coverage: number;
  declarations: number;
  flaggedStores: number;
  highStores: number;
  impact: number;
  impactAnnual: number;
};

/** Analiz çıktısını mağaza (sözleşme) başına toplar; sapmalı mağazalar tahmini kira etkisine göre sıralı. */
export function summarizePrescreen(input: AnalysisInput, out: AnalysisOutput, mallIds: number[]): { summary: PrescreenSummary; stores: PrescreenStore[] } {
  const malls = new Set(mallIds);
  const months = input.months;
  const last12 = new Set(months.slice(-12));
  const byUnit = new Map<number, UnitInfo[]>();
  for (const u of input.units) byUnit.set(u.unitId, input.leasesByUnit?.get(u.unitId) ?? [u]);
  const leaseOf = (unitId: number, month: string) => leaseForMonth(byUnit.get(unitId) ?? [], month, input.sales.get(unitId)?.get(month)?.leaseId, input.lastDataDate);

  const forecast = new Map(out.monthly.map((m) => [`${m.unitId}|${m.month}`, m]));
  const findingsBy = new Map<string, string[]>();
  for (const f of out.findings) {
    if (f.suppressed) continue;
    const k = `${f.unitId}|${f.month}`;
    findingsBy.set(k, [...(findingsBy.get(k) ?? []), f.ruleCode]);
  }

  type Acc = PrescreenStore & { ruleMonths: Map<string, number> };
  const acc = new Map<number, Acc>();
  let expectedDecl = 0;
  let declarations = 0;
  const tenants = new Set<number>();
  const units = new Set<number>();
  for (const [unitId, leases] of byUnit) {
    for (const month of months) {
      const l = leaseOf(unitId, month);
      if (!l || !malls.has(l.mallId)) continue;
      expectedDecl++;
      units.add(unitId);
      tenants.add(l.tenantId);
      if (input.sales.get(unitId)?.has(month)) declarations++;
      void leases;
    }
  }

  for (const r of out.risks) {
    const l = leaseOf(r.unitId, r.month);
    if (!l || !malls.has(l.mallId)) continue;
    let a = acc.get(l.leaseId);
    if (!a) {
      a = {
        unitId: r.unitId, leaseId: l.leaseId, mallId: l.mallId, tenantId: l.tenantId, unitCode: l.unitCode, brandName: l.brandName, categoryCode: l.categoryCode,
        flaggedMonths: 0, maxProbability: 0, level: "dusuk", topRule: "", rules: [], declared12: 0, expected12: 0, deviation12: null, impact: 0, ruleMonths: new Map(),
      };
      acc.set(l.leaseId, a);
    }
    if (last12.has(r.month)) {
      const fc = forecast.get(`${r.unitId}|${r.month}`);
      a.declared12 += r.declared;
      if (fc && fc.expected > 0) a.expected12 += fc.expected;
    }
    if (r.probability < FLAG_PROBABILITY) continue;
    a.flaggedMonths++;
    a.maxProbability = Math.max(a.maxProbability, r.probability);
    a.impact += r.estRentLoss;
    for (const code of new Set(findingsBy.get(`${r.unitId}|${r.month}`) ?? [])) a.ruleMonths.set(code, (a.ruleMonths.get(code) ?? 0) + 1);
  }

  const rank = (c: string) => CERTAINTY_RANK[RULES.get(c)?.certainty ?? "zayif"];
  const stores: PrescreenStore[] = [];
  for (const a of acc.values()) {
    if (!a.flaggedMonths) continue;
    const rules = [...a.ruleMonths.keys()].sort(
      (x, y) => a.ruleMonths.get(y)! - a.ruleMonths.get(x)! || rank(x) - rank(y) || (RULES.get(y)?.weight ?? 0) - (RULES.get(x)?.weight ?? 0) || x.localeCompare(y),
    );
    const { ruleMonths, ...rest } = a;
    void ruleMonths;
    stores.push({
      ...rest,
      rules,
      topRule: rules[0] ?? "",
      level: riskLevel(a.maxProbability),
      impact: Math.round(a.impact * 100) / 100,
      deviation12: a.expected12 > 0 ? a.declared12 / a.expected12 - 1 : null,
    });
  }
  stores.sort((x, y) => y.impact - x.impact || y.maxProbability - x.maxProbability || x.unitCode.localeCompare(y.unitCode));
  const impact = stores.reduce((s, x) => s + x.impact, 0);
  return {
    summary: {
      from: months[0],
      to: months[months.length - 1],
      months: months.length,
      stores: units.size,
      tenants: tenants.size,
      coverage: expectedDecl ? declarations / expectedDecl : 0,
      declarations,
      flaggedStores: stores.length,
      highStores: stores.filter((s) => s.level === "kritik" || s.level === "yuksek").length,
      impact: Math.round(impact * 100) / 100,
      impactAnnual: months.length ? Math.round(((impact * 12) / months.length) * 100) / 100 : 0,
    },
    stores,
  };
}

/** Ön taramanın ay aralığı: son tamamlanan aydan geriye 24 ay. */
export function prescreenRange(toMonth: string) {
  return { fromMonth: addMonths(toMonth, -(PRESCREEN_MONTHS - 1)), toMonth };
}
