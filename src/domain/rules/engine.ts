/**
 * Kural motoru: her mağaza-ay için aylık beyanı belge, tahmin, emsal ve dönem beyanlarıyla karşılaştırır.
 * Kiracı cirosunu aylık beyan eder; Z raporu ve banka POS kayıtları günlük gelir ve ay toplamına çevrilerek
 * kıyaslanır. Belge eksik günleri yalnız belge toplamını düşürür, bu yüzden kıyas her zaman ihtiyatlıdır.
 * Saf fonksiyonlardır; veritabanına dokunmaz, böylece birim testleriyle doğrulanır.
 */
import { formatDate, formatNumber, formatPercent, formatPeriod, formatTL } from "@/lib/format";
import { rentLoss } from "@/domain/rent";
import type { RentTier } from "@/db/schema";
import { clamp, median, modifiedZ } from "@/domain/stats";
import type { ActivityRow, Certainty, Closure, DeclRow, ExternalFinding, FindingOut, MallDayRow, PosRow, RuleConfig, ZRow } from "@/domain/analytics/types";

/** Bu ay biten bir 3 aylık veya yıllık dönem beyanının aylık beyanlarla kıyası. */
export type PeriodCheck = {
  type: "uc_aylik" | "yillik";
  start: string;
  end: string;
  declared: number; // dönem beyanındaki net ciro
  monthlySum: number; // aynı dönemin aylık beyanlarının toplamı
  monthsDeclared: number;
  monthsTotal: number;
  /** Dönemin ayları: aylık beyan ve o ayın kira koşulları (fark aylara dağıtılıp kademe ay ay uygulanır). */
  months?: { month: string; declared: number; minRent: number; tiers: RentTier[] }[];
};

export type UnitMonthContext = {
  unitId: number;
  month: string;
  days: string[]; // ayın günleri (verinin son gününe kadar)
  coldStart: boolean;
  decl: DeclRow | null; // aylık beyan
  dueDate: string; // aylık beyanın son günü
  asOf: string; // verinin son günü
  periods: PeriodCheck[];
  z: ZRow[]; // bu ayın Z raporları
  zPrevByDevice: Map<number, ZRow>; // ay başından önceki son Z (süreklilik kontrolü için)
  pos: PosRow[];
  mallDays: Map<string, MallDayRow>;
  activity: Map<string, ActivityRow>;
  activityMedianKwh: number;
  closures: Closure[];
  forecast?: { expected: number; lower: number; upper: number };
  /** Regresyon modelinin beklenen değeri ve %95 tahmin aralığı. */
  regression?: { expected: number; lower: number; upper: number };
  /** Saha testleri ve belge mutabakatından gelen bulgular (R31–R34). */
  external?: ExternalFinding[];
  peers: { cashShare: number[]; refundRate: number[]; logProductivity: number[] };
  netM2: number;
  lateCount: number; // son 6 ayda geç verilen beyan
  correctionCount: number; // son 6 ayda düzeltme talebi
};

type Emit = Omit<FindingOut, "unitId" | "month" | "ruleCode" | "certainty" | "suppressed" | "suppressionReason"> & {
  suppressed?: boolean;
  suppressionReason?: string | null;
};

const r2 = (x: number) => Math.round(x * 100) / 100;

function closedOn(date: string, closures: Closure[]): Closure | undefined {
  return closures.find((c) => c.start <= date && date <= c.end);
}

/** Bir mağaza-ay için tüm etkin kuralları değerlendirir. */
export function evaluateRules(ctx: UnitMonthContext, rules: RuleConfig[]): FindingOut[] {
  const out: FindingOut[] = [];
  const byCode = new Map(rules.map((r) => [r.code, r]));
  const rows = ctx.decl ? [ctx.decl] : [];
  const declNet = ctx.decl?.net ?? 0;
  const totalNet = rows.reduce((s, r) => s + r.net, 0);
  const totalVat = rows.reduce((s, r) => s + r.vat, 0);
  const vatRatio = totalNet > 0 ? totalVat / totalNet : 0.1;

  const emit = (code: string, f: Emit) => {
    const rule = byCode.get(code);
    if (!rule) return;
    out.push({
      unitId: ctx.unitId,
      month: ctx.month,
      ruleCode: code,
      certainty: rule.certainty,
      severity: r2(clamp(f.severity, 0, 1) * 1000) / 1000,
      metric: f.metric,
      threshold: f.threshold,
      gapAmount: f.gapAmount == null ? null : r2(f.gapAmount),
      message: f.message,
      details: f.details,
      suppressed: f.suppressed ?? false,
      suppressionReason: f.suppressionReason ?? null,
      rentImpact: f.rentImpact ?? null,
    });
  };

  const active = (code: string) => {
    const r = byCode.get(code);
    if (!r || !r.enabled) return null;
    // Soğuk başlangıç (yeni mağaza): yalnız kesin kurallar alarm üretir.
    if (ctx.coldStart && r.certainty !== "kesin") return null;
    return r;
  };

  /* R01: Beyan < banka POS kart tutarı */
  const r01 = active("R01");
  if (r01 && ctx.decl && ctx.pos.length) {
    const posDays = new Set(ctx.pos.map((p) => p.date));
    const posCard = ctx.pos.reduce((s, p) => s + p.card, 0);
    const posCardNet = posCard / (1 + vatRatio);
    const diff = posCardNet > 0 ? (posCardNet - declNet) / posCardNet : 0;
    if (diff > r01.params.tolerans) {
      emit("R01", {
        severity: clamp(0.6 + diff * 4, 0.6, 1),
        metric: diff,
        threshold: r01.params.tolerans,
        gapAmount: posCardNet - declNet,
        message: `${posDays.size} günlük banka POS kart tahsilatının KDV hariç karşılığı (${formatTL(posCardNet)}) aylık beyanı ${formatTL(posCardNet - declNet)} aşıyor.`,
        details: { posKart: r2(posCard), posKartKdvHaric: r2(posCardNet), beyanNet: r2(declNet), gun: posDays.size },
      });
    }
  }

  /* R02: Beyan < Z raporu net toplamı */
  const r02 = active("R02");
  const zByDate = new Map<string, ZRow[]>();
  for (const z of ctx.z) zByDate.set(z.date, [...(zByDate.get(z.date) ?? []), z]);
  if (r02 && ctx.decl && ctx.z.length) {
    const zNet = ctx.z.reduce((s, z) => s + z.net, 0);
    const diff = zNet > 0 ? (zNet - declNet) / zNet : 0;
    if (diff > r02.params.tolerans) {
      emit("R02", {
        severity: clamp(0.6 + diff * 4, 0.6, 1),
        metric: diff,
        threshold: r02.params.tolerans,
        gapAmount: zNet - declNet,
        message: `${zByDate.size} günün Z raporu net toplamı (${formatTL(zNet)}) aylık beyanı ${formatTL(zNet - declNet)} (${formatPercent(diff)}) aşıyor.`,
        details: { zNet: r2(zNet), beyanNet: r2(declNet), gun: zByDate.size },
      });
    }
  }

  /* R03: POS kart > Z kart kırılımı */
  const r03 = active("R03");
  if (r03 && ctx.pos.length && ctx.z.length) {
    const common = [...new Set(ctx.pos.map((p) => p.date))].filter((d) => zByDate.has(d));
    const posCard = ctx.pos.filter((p) => common.includes(p.date)).reduce((s, p) => s + p.card, 0);
    const zCard = common.reduce((s, d) => s + zByDate.get(d)!.reduce((a, z) => a + z.card, 0), 0);
    const diff = zCard > 0 ? (posCard - zCard) / zCard : 0;
    if (common.length && zCard <= 0 && posCard > 1000) {
      // Z'de hiç kart satışı yokken bankada kartlı tahsilat: ÖKC dışı POS'un en açık hâli (A4).
      emit("R03", {
        severity: 1,
        metric: 1,
        threshold: r03.params.tolerans,
        gapAmount: posCard / (1 + vatRatio),
        message: `Z raporlarında kart satışı yok, ama aynı günlerde bankada ${formatTL(posCard)} POS kart tahsilatı var; ÖKC dışı POS kullanımı olabilir.`,
        details: { posKart: r2(posCard), zKart: 0, gun: common.length },
      });
    } else if (common.length && diff > r03.params.tolerans) {
      emit("R03", {
        severity: clamp(0.5 + diff * 3, 0.5, 1),
        metric: diff,
        threshold: r03.params.tolerans,
        gapAmount: (posCard - zCard) / (1 + vatRatio),
        message: `Banka POS kart tutarı Z raporundaki kart toplamını ${formatPercent(diff)} aşıyor; ÖKC dışı POS kullanımı olabilir.`,
        details: { posKart: r2(posCard), zKart: r2(zCard), gun: common.length },
      });
    }
  }

  /* R04: Z numarasında boşluk/tekrar, R05: kümülatif toplam tutarsızlığı */
  const r04 = active("R04");
  const r05 = active("R05");
  if ((r04 || r05) && ctx.z.length) {
    const byDevice = new Map<number, ZRow[]>();
    for (const z of ctx.z) byDevice.set(z.deviceId, [...(byDevice.get(z.deviceId) ?? []), z]);
    let missing = 0;
    let duplicates = 0;
    const missingNos: number[] = [];
    let cumMismatch = 0;
    let cumGap = 0;
    const cumDays: string[] = [];
    const dailyZNet: number[] = [];
    for (const [deviceId, list] of byDevice) {
      const sorted = [...list].sort((a, b) => a.zNo - b.zNo);
      const prev = ctx.zPrevByDevice.get(deviceId);
      const chain = prev ? [prev, ...sorted] : sorted;
      for (let i = 1; i < chain.length; i++) {
        const step = chain[i].zNo - chain[i - 1].zNo;
        if (step === 0) duplicates++;
        if (step > 1) {
          missing += step - 1;
          for (let k = chain[i - 1].zNo + 1; k < chain[i].zNo; k++) missingNos.push(k);
        }
        if (step === 1 && r05) {
          const expectedDelta = chain[i].net + chain[i].vat;
          const delta = chain[i].cumulative - chain[i - 1].cumulative;
          if (Math.abs(delta - expectedDelta) > r05.params.toleransTL) {
            cumMismatch++;
            cumDays.push(chain[i].date);
            if (delta > expectedDelta) cumGap += (delta - expectedDelta) / (1 + vatRatio);
          }
        }
      }
      for (const z of sorted) dailyZNet.push(z.net);
    }
    if (r04 && missing + duplicates >= r04.params.minAdet) {
      const typical = dailyZNet.length ? median(dailyZNet) : 0;
      emit("R04", {
        severity: 0.85,
        metric: missing + duplicates,
        threshold: r04.params.minAdet,
        gapAmount: missing * typical,
        message: `Z raporu numaralarında ${missing} eksik${duplicates ? ` ve ${duplicates} tekrar` : ""} var (${missingNos.slice(0, 5).join(", ")}${missingNos.length > 5 ? "…" : ""}).`,
        details: { eksik: missing, tekrar: duplicates, eksikNumaralar: missingNos.slice(0, 20) },
      });
    }
    if (r05 && cumMismatch > 0) {
      emit("R05", {
        severity: 0.85,
        metric: cumMismatch,
        threshold: r05.params.toleransTL,
        gapAmount: cumGap,
        message: `${cumMismatch} günde ardışık Z raporlarının kümülatif toplam farkı günlük toplamla uyuşmuyor.`,
        details: { gunler: cumDays.slice(0, 10), fark: r2(cumGap) },
      });
    }
  }

  /* R06: Beyandaki fiş adedi Z raporlarının toplamından az */
  const r06 = active("R06");
  if (r06 && ctx.decl && ctx.z.length) {
    const zReceipts = ctx.z.reduce((a, z) => a + z.receipts, 0);
    const declared = ctx.decl.receipts;
    const diff = zReceipts > 0 ? (zReceipts - declared) / zReceipts : 0;
    if (diff > r06.params.tolerans) {
      const basket = declared > 0 ? declNet / declared : 0;
      emit("R06", {
        severity: clamp(diff * 10, 0.3, 1),
        metric: diff,
        threshold: r06.params.tolerans,
        gapAmount: (zReceipts - declared) * basket,
        message: `Aylık beyanda ${declared.toLocaleString("tr-TR")} fiş var; ${zByDate.size} günün Z raporlarında ${zReceipts.toLocaleString("tr-TR")} fiş (${formatPercent(diff)} eksik).`,
        details: { beyanFis: declared, zFis: zReceipts, gun: zByDate.size },
      });
    }
  }

  /* R07: Faal mağaza, aylık beyan verilmedi (süre geçtikten sonra) */
  const r07 = active("R07");
  if (r07 && declNet <= 0 && ctx.asOf > ctx.dueDate && ctx.activityMedianKwh > 0) {
    const active: string[] = [];
    const suppressedDays: { date: string; reason: string }[] = [];
    for (const d of ctx.days) {
      const md = ctx.mallDays.get(d);
      const act = ctx.activity.get(d);
      if (!md?.isOpen || !act) continue;
      if (act.kwh < ctx.activityMedianKwh * r07.params.faaliyetOrani) continue;
      const c = closedOn(d, ctx.closures);
      if (c) suppressedDays.push({ date: d, reason: c.reason });
      else active.push(d);
    }
    const what = ctx.decl ? "aylık beyan sıfır" : "aylık beyan verilmedi";
    if (active.length >= r07.params.minGun) {
      emit("R07", {
        severity: clamp(0.5 + active.length / 30, 0.5, 1),
        metric: active.length,
        threshold: r07.params.minGun,
        gapAmount: ctx.forecast?.expected ?? 0,
        message: `Beyan süresi ${formatDate(ctx.dueDate)} tarihinde doldu, ${what}. Mağaza ay içinde ${active.length} gün faal (AVM açık, elektrik tüketimi var).`,
        details: { sonGun: ctx.dueDate, faalGun: active.length, gunler: active.slice(0, 10) },
      });
    } else if (suppressedDays.length >= r07.params.minGun) {
      emit("R07", {
        severity: 0.5,
        metric: suppressedDays.length,
        threshold: r07.params.minGun,
        gapAmount: 0,
        message: `${what[0].toUpperCase()}${what.slice(1)}; mağaza kapalılığı kayıtlı.`,
        details: { gunler: suppressedDays.map((x) => x.date).slice(0, 10) },
        suppressed: true,
        suppressionReason: suppressedDays[0].reason,
      });
    }
  }

  /* R08: Nakit payı emsalin çok altında / karttan ima edilen ciro */
  const r08 = active("R08");
  const r25 = active("R25");
  // R25 (karttan ima edilen açık) R08'den bağımsızdır: R08 kapatılsa da çalışır (A7).
  if ((r08 || r25) && rows.length && ctx.peers.cashShare.length >= 8) {
    const cash = rows.reduce((s, r) => s + r.cash, 0);
    const card = rows.reduce((s, r) => s + r.card, 0);
    const other = rows.reduce((s, r) => s + r.other, 0);
    const collected = cash + card + other;
    if (collected > 0) {
      const share = cash / collected;
      const M = modifiedZ(share, ctx.peers.cashShare, { minMad: 0.05 * median(ctx.peers.cashShare) });
      const catCash = median(ctx.peers.cashShare);
      const posCard = ctx.pos.length ? ctx.pos.reduce((s, p) => s + p.card, 0) : 0;
      const cardBase = Math.max(card, posCard);
      const implied = (cardBase + other) / Math.max(0.05, 1 - catCash);
      const gapRatio = (implied - collected) / collected;
      // R08 yalnız düşük nakit payında tetiklenir; karttan ima edilen açık ayrı kuraldır (R25).
      if (r08 && M < r08.params.mEsigi) {
        emit("R08", {
          severity: clamp(Math.abs(M) / 7, 0.3, 1),
          metric: M,
          threshold: r08.params.mEsigi,
          gapAmount: Math.max(0, implied - collected) / (1 + vatRatio),
          message: `Nakit payı ${formatPercent(share)}, kategori medyanı ${formatPercent(catCash)}: emsalin belirgin altında (M = ${formatNumber(M, 1)}, eşik ${formatNumber(r08.params.mEsigi, 1)}).`,
          details: { nakitPayi: share, kategoriMedyani: catCash, M },
        });
      }
      if (r25 && gapRatio > r25.params.imaEdilenAcik) {
        emit("R25", {
          severity: clamp(gapRatio * 5, 0.3, 1),
          metric: gapRatio,
          threshold: r25.params.imaEdilenAcik,
          gapAmount: Math.max(0, implied - collected) / (1 + vatRatio),
          message: `${posCard > card ? `Banka POS kart tahsilatı (${formatTL(posCard)}) beyandaki kart tahsilatından (${formatTL(card)}) yüksek. ` : ""}Kart ve diğer tahsilattan, kategorinin nakit payıyla (${formatPercent(catCash)}) ima edilen ciro beyanlı tahsilatı ${formatPercent(gapRatio)} aşıyor (eşik ${formatPercent(r25.params.imaEdilenAcik)}).`,
          details: { bankaPosKart: r2(posCard), beyanKart: r2(card), kategoriNakitPayi: catCash, imaEdilenAcik: gapRatio },
        });
      }
    }
  }

  /* R09: Tahmin aralığının altında */
  const r09 = active("R09");
  if (r09 && ctx.decl && ctx.forecast && ctx.forecast.lower > 0) {
    const f = ctx.forecast;
    if (totalNet < f.lower) {
      const closedDays = ctx.days.filter((d) => closedOn(d, ctx.closures)).length;
      const suppressed = closedDays >= r09.params.kapaliGunBastirma;
      emit("R09", {
        severity: clamp(0.4 + ((f.lower - totalNet) / f.lower) * 4, 0.4, 1),
        metric: totalNet / f.expected - 1,
        threshold: f.lower,
        gapAmount: f.expected - totalNet,
        message: `Aylık beyan (${formatTL(totalNet)}) %90 tahmin aralığının altında; beklenen ${formatTL(f.expected)} (alt sınır ${formatTL(f.lower)}).`,
        details: { beyan: r2(totalNet), beklenen: r2(f.expected), alt: r2(f.lower), ust: r2(f.upper) },
        suppressed,
        suppressionReason: suppressed ? "tadilat" : null,
      });
    }
  }

  /* R14: İade oranı yüksek */
  const r14 = active("R14");
  if (r14 && rows.length && ctx.peers.refundRate.length >= 8) {
    const gross = rows.reduce((s, r) => s + r.gross, 0);
    const refunds = rows.reduce((s, r) => s + r.refunds, 0);
    if (gross > 0) {
      const rate = refunds / gross;
      const M = modifiedZ(rate, ctx.peers.refundRate, { minMad: 0.1 * median(ctx.peers.refundRate) });
      if (M > r14.params.mEsigi) {
        emit("R14", {
          severity: clamp(M / 7, 0.3, 1),
          metric: M,
          threshold: r14.params.mEsigi,
          gapAmount: 0,
          message: `İade oranı ${formatPercent(rate)}; kategori medyanı ${formatPercent(median(ctx.peers.refundRate))} (M = ${formatNumber(M, 1)}).`,
          details: { iadeOrani: rate, kategoriMedyani: median(ctx.peers.refundRate), M },
        });
      }
    }
  }

  /* R16: Brüt − iade − indirim ≠ net */
  const r16 = active("R16");
  if (r16 && ctx.decl) {
    const d = ctx.decl;
    const delta = d.gross - d.refunds - d.discounts - d.net;
    if (Math.abs(delta) > r16.params.toleransTL) {
      emit("R16", {
        severity: 0.8,
        metric: delta,
        threshold: r16.params.toleransTL,
        gapAmount: Math.max(0, delta),
        message: `Aylık beyanda brüt − iade − indirim (${formatTL(d.gross - d.refunds - d.discounts)}) net ciroya (${formatTL(d.net)}) eşit değil.`,
        details: { brut: d.gross, iade: d.refunds, indirim: d.discounts, net: d.net },
      });
    }
  }

  /* R17: m² verimliliği emsalin çok altında */
  const r17 = active("R17");
  if (r17 && totalNet > 0 && ctx.peers.logProductivity.length >= 3) {
    const lp = Math.log(totalNet / ctx.netM2);
    const M = modifiedZ(lp, ctx.peers.logProductivity, { minMad: 0.15 });
    if (M < r17.params.mEsigi) {
      const peerProd = Math.exp(median(ctx.peers.logProductivity));
      emit("R17", {
        severity: clamp(Math.abs(M) / 7, 0.3, 1),
        metric: M,
        threshold: r17.params.mEsigi,
        gapAmount: 0,
        message: `m² başına aylık ciro ${formatTL(totalNet / ctx.netM2)}; emsal medyanı ${formatTL(peerProd)} (M = ${formatNumber(M, 1)}).`,
        details: { m2Ciro: totalNet / ctx.netM2, emsalMedyani: peerProd, M },
      });
    }
  }

  /* R23: Geç beyan veya sık düzeltme (son 6 ay) */
  const r23 = active("R23");
  if (r23) {
    const count = ctx.lateCount + ctx.correctionCount;
    if (count > r23.params.esik) {
      emit("R23", {
        severity: clamp(count / 10, 0.3, 1),
        metric: count,
        threshold: r23.params.esik,
        gapAmount: 0,
        message: `Son 6 ayda ${ctx.lateCount} beyan süresinden sonra verildi, ${ctx.correctionCount} düzeltme talebi var.`,
        details: { gecBeyan: ctx.lateCount, duzeltme: ctx.correctionCount },
      });
    }
  }

  /* R24: Dönem beyanı (3 aylık, yıllık) aylık beyanların toplamından farklı */
  const r24 = active("R24");
  if (r24) {
    for (const p of ctx.periods) {
      if (p.monthsDeclared < p.monthsTotal || p.monthlySum <= 0) continue;
      const diff = (p.declared - p.monthlySum) / p.monthlySum;
      if (Math.abs(diff) <= r24.params.tolerans) continue;
      const label = p.type === "yillik" ? "Yıllık beyan" : "3 aylık beyan";
      const dir = diff > 0 ? "fazla" : "az";
      const gap = Math.max(0, p.declared - p.monthlySum);
      // Fark, dönemin aylarına aylık beyan oranında dağıtılır; kira kademesi her ay ayrı uygulanır.
      const rentImpact =
        gap > 0 && p.months?.length
          ? r2(p.months.reduce((s, m) => s + rentLoss(m.declared, (gap * m.declared) / p.monthlySum, m.minRent, m.tiers), 0))
          : null;
      emit("R24", {
        severity: diff > 0 ? clamp(0.7 + diff * 4, 0.7, 1) : 0.6,
        metric: diff,
        threshold: r24.params.tolerans,
        gapAmount: gap,
        rentImpact,
        message: `${label} (${formatPeriod(p.start, p.end)}: ${formatTL(p.declared)}) aylık beyanların toplamından (${formatTL(p.monthlySum)}) ${formatTL(Math.abs(p.declared - p.monthlySum))} ${dir}.`,
        details: { donem: p.type, baslangic: p.start, bitis: p.end, donemBeyani: r2(p.declared), aylikToplam: r2(p.monthlySum), fark: r2(p.declared - p.monthlySum) },
      });
    }
  }

  /* R30: Beyan regresyon modelinin %95 güven aralığının altında */
  const r30 = active("R30");
  if (r30 && ctx.decl && ctx.regression && ctx.regression.lower > 0 && totalNet < ctx.regression.lower) {
    const g = ctx.regression;
    const closedDays = ctx.days.filter((d) => closedOn(d, ctx.closures)).length;
    const suppressed = closedDays >= (r30.params.kapaliGunBastirma ?? 5);
    emit("R30", {
      severity: clamp(0.4 + ((g.lower - totalNet) / g.lower) * 4, 0.4, 1),
      metric: totalNet / g.expected - 1,
      threshold: g.lower,
      gapAmount: g.expected - totalNet,
      message: `Aylık beyan (${formatTL(totalNet)}) regresyon modelinin %95 güven aralığının altında; ziyaretçi, AYD endeksi, TÜFE, takvim ve havaya göre beklenen ${formatTL(g.expected)} (alt sınır ${formatTL(g.lower)}).`,
      details: { beyan: r2(totalNet), beklenen: r2(g.expected), alt: r2(g.lower), ust: r2(g.upper) },
      suppressed,
      suppressionReason: suppressed ? "tadilat" : null,
    });
  }

  /* R31–R34 ve R50: Saha testleri, belge mutabakatı ve omnikanal (sonuçlar kendi ekranlarında üretilir, burada risk skoruna katılır) */
  for (const e of ctx.external ?? []) {
    const rule = byCode.get(e.ruleCode);
    if (!rule || !rule.enabled) continue;
    emit(e.ruleCode, { severity: e.severity, metric: null, threshold: null, gapAmount: e.gapAmount, message: e.message, details: e.details });
  }

  return out;
}

export const CERTAINTY_ORDER: Record<Certainty, number> = { kesin: 0, guclu: 1, zayif: 2 };
