/**
 * İstatistiksel çıkarım: standart hatalı en küçük kareler, t, normal ve ki-kare dağılımları,
 * korelasyon katsayıları. Saf fonksiyonlardır; dış kütüphane kullanılmaz.
 */
import { mean } from "@/domain/stats";

/* ------------------------------------------------------------------ */
/* Özel fonksiyonlar                                                   */
/* ------------------------------------------------------------------ */

function logGamma(z: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < 9; i++) x += c[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Düzenlenmiş eksik beta fonksiyonu I_x(a, b) (sürekli kesir, Numerical Recipes). */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (front * betaContinuedFraction(x, a, b)) / a;
  return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

function betaContinuedFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return h;
}

/** Düzenlenmiş üst eksik gama fonksiyonu Q(a, x). */
export function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) {
    // Seri açılımı P(a, x)
    let sum = 1 / a;
    let del = sum;
    let ap = a;
    for (let n = 0; n < 500; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
  }
  // Sürekli kesir
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
}

/* ------------------------------------------------------------------ */
/* Dağılımlar                                                          */
/* ------------------------------------------------------------------ */

/** Standart normal birikimli dağılım. */
export function normalCdf(z: number): number {
  // Φ(z) = erfc(−z/√2)/2; erfc için Numerical Recipes "erfcc" yaklaşımı (göreli hata < 1,2e-7)
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * x);
  const erfc =
    t *
    Math.exp(
      -x * x -
        1.26551223 +
        t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return z >= 0 ? 1 - erfc / 2 : erfc / 2;
}

/** Standart normal ters dağılım (Acklam). */
export function normalQuantile(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -normalQuantile(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Student t birikimli dağılımı. */
export function tCdf(t: number, df: number): number {
  if (!Number.isFinite(df) || df > 1e6) return normalCdf(t);
  const x = df / (df + t * t);
  const tail = 0.5 * incompleteBeta(x, df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

/** İki yönlü p değeri. */
export const tPValue = (t: number, df: number) => (Number.isFinite(t) ? 2 * (1 - tCdf(Math.abs(t), df)) : 0);

/** Student t ters dağılımı (ikiye bölme). */
export function tQuantile(p: number, df: number): number {
  if (!Number.isFinite(df) || df > 1e6) return normalQuantile(p);
  if (p === 0.5) return 0;
  let lo = -1000;
  let hi = 1000;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < p) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-10) break;
  }
  return (lo + hi) / 2;
}

/** Ki-kare dağılımının üst kuyruğu P(X ≥ x). */
export const chiSquareSf = (x: number, df: number) => gammaQ(df / 2, x / 2);

/* ------------------------------------------------------------------ */
/* Doğrusal cebir                                                      */
/* ------------------------------------------------------------------ */

/** Simetrik pozitif tanımlı matrisin tersi (Gauss-Jordan, kısmi pivotlama). Tekil sütunlar sıfırlanır. */
export function invert(A: number[][]): number[][] {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  const singular = new Set<number>();
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) {
      singular.add(c);
      continue;
    }
    [M[c], M[piv]] = [M[piv], M[c]];
    const div = M[c][c];
    for (let k = 0; k < 2 * n; k++) M[c][k] /= div;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (f === 0) continue;
      for (let k = 0; k < 2 * n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row.slice(n).map((v, j) => (singular.has(i) || singular.has(j) ? 0 : v)));
}

/* ------------------------------------------------------------------ */
/* Çıkarımlı en küçük kareler                                          */
/* ------------------------------------------------------------------ */

export type OlsFit = {
  beta: number[];
  se: number[];
  t: number[];
  p: number[];
  n: number;
  k: number;
  df: number;
  sigma: number; // artıkların standart sapması
  r2: number;
  adjR2: number;
  /** (X'X + λI)⁻¹: tahmin varyansı için. */
  xtxInv: number[][];
  residuals: number[];
};

/**
 * En küçük kareler tahmini ve çıkarım. `intercept` false ise X'te sabit sütun beklenmez ve
 * R² ortalamadan sapmalar üzerinden (merkezlenmiş veri için) hesaplanır.
 * `ridge` > 0 çoklu doğrusal bağlantıda katsayıları kararlı tutar (sabit terim cezalandırılmaz);
 * dizi verilirse her sütuna kendi cezası uygulanır.
 * `absorbed` sabit etkiler gibi X dışında tahmin edilmiş parametre sayısıdır (serbestlik derecesinden düşülür).
 */
export function olsFit(X: number[][], y: number[], opts: { ridge?: number | number[]; intercept?: boolean; absorbed?: number } = {}): OlsFit {
  const n = X.length;
  const k = X[0]?.length ?? 0;
  const ridgeOf = (j: number) => (Array.isArray(opts.ridge) ? (opts.ridge[j] ?? 0) : (opts.ridge ?? 0));
  const intercept = opts.intercept ?? true;
  const A: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
  const b: number[] = new Array(k).fill(0);
  for (let i = 0; i < n; i++) {
    const row = X[i];
    for (let j = 0; j < k; j++) {
      b[j] += row[j] * y[i];
      for (let l = j; l < k; l++) A[j][l] += row[j] * row[l];
    }
  }
  for (let j = 0; j < k; j++) {
    for (let l = 0; l < j; l++) A[j][l] = A[l][j];
    if (!(intercept && j === 0)) A[j][j] += ridgeOf(j) * n;
  }
  const inv = invert(A);
  const beta = inv.map((row) => row.reduce((s, v, j) => s + v * b[j], 0));
  const residuals = X.map((row, i) => y[i] - row.reduce((s, v, j) => s + v * beta[j], 0));
  const sse = residuals.reduce((s, e) => s + e * e, 0);
  const df = Math.max(1, n - k - (opts.absorbed ?? 0));
  const sigma2 = sse / df;
  const ym = intercept ? mean(y) : 0;
  const sst = y.reduce((s, v) => s + (v - ym) ** 2, 0);
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  const kEff = intercept ? k - 1 : k;
  const adjR2 = n - kEff - 1 - (opts.absorbed ?? 0) > 0 ? 1 - ((1 - r2) * (n - 1)) / (n - kEff - 1 - (opts.absorbed ?? 0)) : r2;
  const se = inv.map((row, j) => Math.sqrt(Math.max(0, sigma2 * row[j])));
  const t = beta.map((v, j) => (se[j] > 0 ? v / se[j] : 0));
  return { beta, se, t, p: t.map((v) => tPValue(v, df)), n, k, df, sigma: Math.sqrt(sigma2), r2, adjR2, xtxInv: inv, residuals };
}

/** x'(X'X)⁻¹x: tahmin varyansının kaldıraç terimi. */
export function leverage(xtxInv: number[][], x: number[]): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) for (let j = 0; j < x.length; j++) s += x[i] * xtxInv[i][j] * x[j];
  return Math.max(0, s);
}

/* ------------------------------------------------------------------ */
/* Korelasyon                                                          */
/* ------------------------------------------------------------------ */

export function pearson(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 3) return NaN;
  const mx = mean(x.slice(0, n));
  const my = mean(y.slice(0, n));
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** Ortalama sıra (bağlı değerlerde ortalama). */
export function ranks(x: number[]): number[] {
  const idx = x.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array(x.length).fill(0);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

export const spearman = (x: number[], y: number[]) => pearson(ranks(x), ranks(y));

/** Pearson r için Fisher z dönüşümüyle güven aralığı. */
export function correlationInterval(r: number, n: number, level = 0.95): { lower: number; upper: number } {
  if (!Number.isFinite(r) || n < 4) return { lower: NaN, upper: NaN };
  const z = Math.atanh(Math.max(-0.999999, Math.min(0.999999, r)));
  const h = normalQuantile(0.5 + level / 2) / Math.sqrt(n - 3);
  return { lower: Math.tanh(z - h), upper: Math.tanh(z + h) };
}

/** r = 0 sıfır hipotezi için iki yönlü p değeri. */
export function correlationPValue(r: number, n: number): number {
  if (!Number.isFinite(r) || n < 3) return NaN;
  if (Math.abs(r) >= 1) return 0;
  const t = (r * Math.sqrt(n - 2)) / Math.sqrt(1 - r * r);
  return tPValue(t, n - 2);
}
