/**
 * Risk bazlı yıllık denetim planı.
 *
 * Her kiracı için dört denetim testinden biri seçilir (ya da plana alınmaz). Seçim, testin beklenen
 * faydası (eksik beyan olasılığı × testin yakalama gücü × kira etkisi) ile maliyeti (denetçi günü)
 * karşılaştırılarak yapılır. Kesin işaret ve E notu gibi durumlar en az bir test zorunlu kılar.
 * Kapasite (yıllık denetçi günü) aşılırsa fayda/maliyet oranı düşük kalemler ucuz teste iner ya da
 * plandan çıkar. Plan dışında kalanlardan küçük bir rastgele örneklem alınır: düşük riskli kiracı da
 * denetlenebileceğini bilmeli (caydırıcılık), skor modeli de kendi kör noktasına karşı sınanmalı.
 */
import type { Grade } from "./scorecard";

export const PLAN_TESTS = ["masa_basi", "belge_mutabakat", "yerinde_gozlem", "tam_denetim"] as const;
export type PlanTest = (typeof PLAN_TESTS)[number];

export const PLAN_TEST_INFO: Record<PlanTest, { label: string; short: string; days: number; power: number; detail: string; months: number[] }> = {
  masa_basi: {
    label: "Masa başı inceleme",
    short: "Masa başı",
    days: 0.5,
    power: 0.3,
    detail: "Beyan, POS ve emsal kıyası; kiracıdan yazılı açıklama",
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  },
  belge_mutabakat: {
    label: "Belge talebi ve mutabakat",
    short: "Belge",
    days: 1,
    power: 0.55,
    detail: "Z raporu, POS ve banka ekstresi, e-Defter 600 hesabı, KDV beyannamesi ile mutabakat",
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  },
  yerinde_gozlem: {
    label: "Yerinde gözlem",
    short: "Yerinde",
    days: 2,
    power: 0.7,
    detail: "Tam gün sayım ve gözlem, gizli müşteri, kasa ve ÖKC kontrolü",
    months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  },
  tam_denetim: {
    label: "Tam ciro denetimi",
    short: "Tam denetim",
    days: 5,
    power: 0.9,
    detail: "Bağımsız denetçi ya da YMM ile defter ve belge incelemesi; acil değilse yıllık beyandan (30 Nisan) sonra",
    months: [5, 6, 7, 8, 9, 10, 11],
  },
};

export type PlanReason = "kesin" | "not" | "risk" | "orneklem";
export const PLAN_REASON_LABELS: Record<PlanReason, string> = {
  kesin: "Kesin işaret",
  not: "Karne notu",
  risk: "Risk ve fayda",
  orneklem: "Rastgele örneklem",
};

export type PlanSettings = {
  /** Yıllık denetçi kapasitesi (gün). */
  capacityDays: number;
  /** Denetçi günü maliyeti (TL, iç kaynak + dış denetçi ortalaması). */
  dayRate: number;
  /** Plan dışı kiracılardan rastgele seçilecek pay (0–1). */
  sampleRate: number;
};

export const DEFAULT_PLAN_SETTINGS: PlanSettings = { capacityDays: 60, dayRate: 9_000, sampleRate: 0.15 };

/** Eksik beyan senaryosu: kiracı cirosunun bu kadarını beyan dışında bırakırsa kira etkisi (maruziyet). */
export const HIDDEN_SHARE = 0.05;
/** Bulunan farkın kaç yıllık kira etkisi sayılacağı (düzeltilen beyan sonraki dönemleri de etkiler). */
const BENEFIT_YEARS = 1.5;
/** Kiracı hiç işaret vermese de eksik beyan olasılığı tabanı. */
const BASE_PROBABILITY = 0.02;

export type PlanCandidate = {
  leaseId: number;
  label: string;
  grade: Grade;
  score: number;
  /** Karne uyum riski (0–100). */
  risk: number;
  /** Kapanmamış kesin işaret var mı (açık vaka ile izlenmeyen). */
  hasCertain: boolean;
  /** Kontrol işaretlerinden bilinen yıllık kira etkisi (TL). */
  knownRentGap: number;
  /** Cironun HIDDEN_SHARE kadarı beyan dışı kalsaydı 12 aylık kira etkisi (asgari kira ve kademeyle). */
  exposure: number;
  /** Son tamamlanan denetim (ay, YYYY-MM-01) ya da hiç. */
  lastAudit: string | null;
  /** Kiracı için açık vaka var: yeni test yerine vaka sürer. */
  openCase: boolean;
};

export type PlanItemDraft = {
  leaseId: number;
  test: PlanTest;
  month: number;
  reason: PlanReason;
  reasonText: string;
  probability: number;
  benefit: number;
  cost: number;
  days: number;
};

export type PlanSkip = { leaseId: number; reason: string };

export type PlanDraft = {
  items: PlanItemDraft[];
  skipped: PlanSkip[];
  totals: { days: number; cost: number; benefit: number; capacityDays: number; leases: number; candidates: number; exposureCovered: number; exposureTotal: number };
  /** Ay başına planlanan denetçi günü (0: Ocak). */
  monthDays: number[];
};

const testRank = (t: PlanTest) => PLAN_TESTS.indexOf(t);
const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const REASON_ORDER: Record<PlanReason, number> = { kesin: 0, not: 1, risk: 2, orneklem: 3 };

/** Testin beklenen faydası (TL): olasılık × yakalama gücü × kira etkisi × yıl. */
export function expectedBenefit(c: Pick<PlanCandidate, "risk" | "knownRentGap" | "exposure">, test: PlanTest) {
  const p = Math.max(BASE_PROBABILITY, Math.min(1, c.risk / 100));
  const stake = Math.max(c.knownRentGap, c.exposure);
  return p * PLAN_TEST_INFO[test].power * stake * BENEFIT_YEARS;
}

/** Deterministik sözde rastgele sayı [0,1): aynı yıl ve AVM için aynı örneklem, yıldan yıla farklı. */
export function planRandom(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function minimumTest(c: PlanCandidate): { test: PlanTest; reason: PlanReason; text: string } | null {
  if (c.grade === "E") return { test: "yerinde_gozlem", reason: "not", text: `Karne notu E (puan ${Math.round(c.score)})` };
  if (c.hasCertain) return { test: "belge_mutabakat", reason: "kesin", text: "Kesin kontrol işareti var" };
  if (c.grade === "D") return { test: "masa_basi", reason: "not", text: `Karne notu D (puan ${Math.round(c.score)})` };
  return null;
}

const fmt = (v: number) => `${Math.round(v).toLocaleString("tr-TR")}\u00a0₺`;

export function buildAuditPlan(candidates: PlanCandidate[], settings: PlanSettings, seed: string): PlanDraft {
  const skipped: PlanSkip[] = [];
  type Pick = PlanItemDraft & { mandatory: boolean; floor: PlanTest | null };
  const picks: Pick[] = [];
  const rest: PlanCandidate[] = [];

  for (const c of candidates) {
    if (c.openCase) {
      skipped.push({ leaseId: c.leaseId, reason: "Açık vaka sürüyor" });
      continue;
    }
    const min = minimumTest(c);
    let best: PlanTest | null = null;
    let bestNet = 0;
    for (const t of PLAN_TESTS) {
      if (min && testRank(t) < testRank(min.test)) continue;
      const net = expectedBenefit(c, t) - PLAN_TEST_INFO[t].days * settings.dayRate;
      if (best === null || net > bestNet) {
        best = t;
        bestNet = net;
      }
    }
    if (!min && (best === null || bestNet <= 0)) {
      rest.push(c);
      continue;
    }
    const test = best ?? min!.test;
    const benefit = expectedBenefit(c, test);
    const cost = PLAN_TEST_INFO[test].days * settings.dayRate;
    picks.push({
      leaseId: c.leaseId,
      test,
      month: 0,
      reason: min?.reason ?? "risk",
      reasonText: min
        ? `${min.text}${c.knownRentGap > 0 ? `; bilinen kira etkisi ${fmt(c.knownRentGap)}` : ""}`
        : `${c.risk >= 5 ? `Risk ${Math.round(c.risk)}; ` : "Düşük risk, büyük kira; "}${c.knownRentGap > 0 ? `bilinen kira etkisi ${fmt(c.knownRentGap)}` : `maruziyet ${fmt(c.exposure)}`}; fayda maliyetin ${(benefit / cost).toFixed(1).replace(".", ",")} katı`,
      probability: Math.max(BASE_PROBABILITY, Math.min(1, c.risk / 100)),
      benefit,
      cost,
      days: PLAN_TEST_INFO[test].days,
      mandatory: !!min,
      floor: min?.test ?? null,
    });
  }

  // Kapasite: önce zorunlular, sonra fayda/maliyet oranı. Sığmayan kalem daha ucuz teste iner, o da sığmazsa çıkar.
  picks.sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || b.benefit / b.cost - a.benefit / a.cost);
  const chosen: Pick[] = [];
  let used = 0;
  const byLease = new Map(candidates.map((c) => [c.leaseId, c]));
  for (const p of picks) {
    let item: Pick | null = p;
    while (item && used + item.days > settings.capacityDays + 1e-9) {
      const lower: PlanTest | undefined = PLAN_TESTS[testRank(item.test) - 1];
      if (!lower || (item.floor && testRank(lower) < testRank(item.floor))) {
        item = null;
        break;
      }
      const c = byLease.get(item.leaseId)!;
      const benefit = expectedBenefit(c, lower);
      const cost: number = PLAN_TEST_INFO[lower].days * settings.dayRate;
      if (!item.mandatory && benefit <= cost) {
        item = null;
        break;
      }
      item = { ...item, test: lower, benefit, cost, days: PLAN_TEST_INFO[lower].days, reasonText: `${item.reasonText} (kapasite nedeniyle ${PLAN_TEST_INFO[lower].short.toLocaleLowerCase("tr")})` };
    }
    if (!item) {
      skipped.push({ leaseId: p.leaseId, reason: p.mandatory ? "Kapasite yetmedi (zorunlu kalem: kapasiteyi artırın)" : "Kapasite yetmedi" });
      continue;
    }
    used += item.days;
    chosen.push(item);
  }

  // Rastgele örneklem: plan dışı kalanlardan, son denetimi eski olanlara biraz daha yüksek şans.
  const target = Math.round(rest.length * settings.sampleRate);
  const ranked = rest
    .map((c) => {
      const age = c.lastAudit ? 0 : 0.15;
      return { c, r: planRandom(`${seed}|${c.leaseId}`) - age };
    })
    .sort((a, b) => a.r - b.r);
  let sampled = 0;
  for (const { c } of ranked) {
    if (sampled >= target) {
      skipped.push({ leaseId: c.leaseId, reason: "Düşük risk; beklenen fayda maliyetin altında" });
      continue;
    }
    const days = PLAN_TEST_INFO.masa_basi.days;
    if (used + days > settings.capacityDays + 1e-9) {
      skipped.push({ leaseId: c.leaseId, reason: "Örneklem için kapasite kalmadı" });
      continue;
    }
    used += days;
    sampled++;
    chosen.push({
      leaseId: c.leaseId,
      test: "masa_basi",
      month: 0,
      reason: "orneklem",
      reasonText: c.lastAudit ? "Rastgele örneklem" : "Rastgele örneklem; daha önce denetlenmedi",
      probability: Math.max(BASE_PROBABILITY, c.risk / 100),
      benefit: expectedBenefit(c, "masa_basi"),
      cost: PLAN_TEST_INFO.masa_basi.days * settings.dayRate,
      days,
      mandatory: false,
      floor: null,
    });
  }

  // Takvim: öncelikli kalem ilk uygun aya; her ayın payı kapasitenin 1/12'si (en çok %50 taşma).
  const monthCap = Math.max(settings.capacityDays / 12, 0.5) * 1.5;
  const monthDays = Array.from({ length: 12 }, () => 0);
  // Acil kalemler (kesin işaret, kötü not) beklenen tutara göre, diğerleri fayda/maliyet oranına göre sıralanır.
  const bucket = (p: Pick) => (p.reason === "kesin" || p.reason === "not" ? 0 : p.reason === "risk" ? 1 : 2);
  const scheduled = [...chosen].sort((a, b) => bucket(a) - bucket(b) || (bucket(a) === 0 ? b.benefit - a.benefit : b.benefit / b.cost - a.benefit / a.cost));
  for (const p of scheduled) {
    // Acil kalem (kesin işaret, kötü not) tercih edilen ayları beklemez: tam denetim de yılın başında başlar.
    const urgent = p.reason === "kesin" || p.reason === "not";
    const allowed = urgent ? ALL_MONTHS : PLAN_TEST_INFO[p.test].months;
    let order = allowed;
    if (p.reason === "orneklem") {
      // Örneklem yıla yayılır: tarih tahmin edilemesin.
      const start = Math.floor(planRandom(`${seed}|ay|${p.leaseId}`) * allowed.length);
      order = [...allowed.slice(start), ...allowed.slice(0, start)];
    }
    const fit = order.find((m) => monthDays[m - 1] + p.days <= monthCap) ?? order.reduce((a, m) => (monthDays[m - 1] < monthDays[a - 1] ? m : a), order[0]);
    p.month = fit;
    monthDays[fit - 1] += p.days;
  }

  const items: PlanItemDraft[] = scheduled
    .map((p): PlanItemDraft => ({ leaseId: p.leaseId, test: p.test, month: p.month, reason: p.reason, reasonText: p.reasonText, probability: p.probability, benefit: p.benefit, cost: p.cost, days: p.days }))
    .sort((a, b) => a.month - b.month || REASON_ORDER[a.reason] - REASON_ORDER[b.reason] || b.benefit - a.benefit);
  const covered = new Set(items.map((i) => i.leaseId));
  const exposureTotal = candidates.reduce((a, c) => a + Math.max(c.exposure, c.knownRentGap), 0);
  const exposureCovered = candidates.filter((c) => covered.has(c.leaseId)).reduce((a, c) => a + Math.max(c.exposure, c.knownRentGap), 0);
  return {
    items,
    skipped,
    totals: {
      days: items.reduce((a, i) => a + i.days, 0),
      cost: items.reduce((a, i) => a + i.cost, 0),
      benefit: items.reduce((a, i) => a + i.benefit, 0),
      capacityDays: settings.capacityDays,
      leases: items.length,
      candidates: candidates.length,
      exposureCovered,
      exposureTotal,
    },
    monthDays,
  };
}
