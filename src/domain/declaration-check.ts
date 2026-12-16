/**
 * Beyan gönderilmeden önce yapılan kıyas: girilen tutar mağazanın kendi geçmişiyle karşılaştırılır.
 * Amaç denetim değil, yazım hatasını (fazla ya da eksik sıfır, yanlış ay) gönderimden önce yakalamaktır;
 * uyarı gönderimi engellemez.
 *
 * Aylık: beklenen = geçen yılın aynı ayı × son 3 ayın yıllık değişimi (mevsimsel modelin sade hâli);
 *        geçmiş yetmezse son 3 ayın ortalaması.
 * 3 aylık / yıllık: aynı dönemin aylık beyanlarının toplamı (R24 kuralı gönderimden sonra aynı farkı arar).
 */
import { addMonths } from "@/lib/dates";
import type { PeriodType } from "@/domain/periods";

export type HistoryRow = { type: PeriodType; start: string; net: number; receipts?: number };

export type CheckLevel = "yok" | "normal" | "olagandisi" | "yazim_hatasi" | "fark";

export type DeclarationCheck = {
  level: CheckLevel;
  /** Kıyas satırları: etiket, dönem başlangıcı, tutar ve girilen tutara göre değişim. */
  comparisons: { key: "gecen_ay" | "gecen_yil" | "beklenen" | "aylik_toplam"; start?: string; value: number; change: number }[];
  expected: number | null;
  /** (girilen − beklenen) ÷ beklenen */
  deviation: number | null;
  /** Ortalama sepet (net ÷ fiş) geçmiş medyanından ne kadar sapıyor; fiş adedi girildiyse. */
  basketDeviation: number | null;
  /** 3 aylık/yıllık beyanda eksik aylık beyan sayısı. */
  missingMonths: number;
};

/** Beklenen tutardan bu orandan fazla sapma "olağandışı" sayılır. */
export const UNUSUAL_THRESHOLD = 0.35;
/** Beklenenin 4 katı ya da 1/4'ü: büyük olasılıkla basamak hatası. */
export const TYPO_RATIO = 4;

const change = (value: number, base: number) => (base > 0 ? value / base - 1 : 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function checkDeclaration(args: { type: PeriodType; start: string; net: number; receipts?: number | null; history: HistoryRow[] }): DeclarationCheck {
  const monthly = new Map(args.history.filter((h) => h.type === "aylik" && h.net > 0).map((h) => [h.start, h]));
  const empty: DeclarationCheck = { level: "yok", comparisons: [], expected: null, deviation: null, basketDeviation: null, missingMonths: 0 };
  if (!(args.net > 0)) return empty;

  if (args.type !== "aylik") {
    const months = Array.from({ length: args.type === "uc_aylik" ? 3 : 12 }, (_, i) => addMonths(args.start, i));
    const have = months.map((m) => monthly.get(m)?.net).filter((x): x is number => x != null);
    const missingMonths = months.length - have.length;
    if (!have.length) return { ...empty, missingMonths };
    const sum = have.reduce((a, b) => a + b, 0);
    const diff = args.net - sum;
    const level: CheckLevel = missingMonths ? "normal" : Math.abs(diff) > Math.max(1, sum * 0.0005) ? "fark" : "normal";
    return {
      level,
      comparisons: [{ key: "aylik_toplam", value: sum, change: change(args.net, sum) }],
      expected: missingMonths ? null : sum,
      deviation: missingMonths ? null : change(args.net, sum),
      basketDeviation: null,
      missingMonths,
    };
  }

  const get = (k: number) => monthly.get(addMonths(args.start, k))?.net;
  const comparisons: DeclarationCheck["comparisons"] = [];
  const prev = get(-1);
  const lastYear = get(-12);
  if (prev) comparisons.push({ key: "gecen_ay", start: addMonths(args.start, -1), value: prev, change: change(args.net, prev) });
  if (lastYear) comparisons.push({ key: "gecen_yil", start: addMonths(args.start, -12), value: lastYear, change: change(args.net, lastYear) });

  const recent = [-1, -2, -3].map(get);
  const recentLY = [-13, -14, -15].map(get);
  let expected: number | null = null;
  if (lastYear && recent.every(Boolean) && recentLY.every(Boolean)) {
    const growth = Math.min(2.5, Math.max(0.5, (recent as number[]).reduce((a, b) => a + b, 0) / (recentLY as number[]).reduce((a, b) => a + b, 0)));
    expected = lastYear * growth;
  } else {
    const r = recent.filter((x): x is number => !!x);
    if (r.length >= 2) expected = r.reduce((a, b) => a + b, 0) / r.length;
  }
  if (expected) comparisons.push({ key: "beklenen", value: expected, change: change(args.net, expected) });

  // Ortalama sepet: fiş adedi girildiyse geçmişin medyan sepetiyle kıyas.
  let basketDeviation: number | null = null;
  const baskets = [...monthly.values()].filter((h) => h.start < args.start && (h.receipts ?? 0) > 0).map((h) => h.net / h.receipts!);
  if (args.receipts && args.receipts > 0 && baskets.length >= 3) basketDeviation = change(args.net / args.receipts, median(baskets.slice(-12)));

  const deviation = expected ? change(args.net, expected) : null;
  let level: CheckLevel = expected || prev ? "normal" : "yok";
  const ref = expected ?? prev;
  if (ref) {
    const ratio = args.net / ref;
    if (ratio >= TYPO_RATIO || ratio <= 1 / TYPO_RATIO) level = "yazim_hatasi";
    else if (Math.abs(ratio - 1) > UNUSUAL_THRESHOLD) level = "olagandisi";
  }
  if (level === "normal" && basketDeviation != null && Math.abs(basketDeviation) > 0.5) level = "olagandisi";
  return { level, comparisons, expected, deviation, basketDeviation, missingMonths: 0 };
}
