/**
 * İstatistik yardımcıları: sağlam (robust) merkez ve yayılım ölçüleri, değiştirilmiş z-skoru,
 * yüzdelikler, en küçük kareler regresyonu ve binom testi.
 */

export function sum(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}

export function mean(xs: number[]): number {
  return xs.length ? sum(xs) / xs.length : NaN;
}

export function quantile(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export const median = (xs: number[]) => quantile(xs, 0.5);

/** Medyan mutlak sapma. */
export function mad(xs: number[]): number {
  const m = median(xs);
  return median(xs.map((x) => Math.abs(x - m)));
}

/**
 * Değiştirilmiş z-skoru (Iglewicz & Hoaglin; NIST): M = 0,6745 (x − medyan) / MAD.
 * |M| > 3,5 olası aykırı değerdir. MAD sıfırsa ortalama mutlak sapmaya düşülür.
 */
export function modifiedZ(x: number, reference: number[], opts: { minMad?: number } = {}): number {
  if (reference.length < 3) return 0;
  const m = median(reference);
  const d = Math.max(mad(reference), opts.minMad ?? 0);
  if (d > 0) return (0.6745 * (x - m)) / d;
  const meanAbs = mean(reference.map((r) => Math.abs(r - m)));
  return meanAbs > 0 ? (x - m) / (1.253314 * meanAbs) : 0;
}

/**
 * Sıradan en küçük kareler (küçük ridge cezasıyla, sabit terim cezalandırılmaz).
 * X satırları gözlemler; ilk sütunun 1 (sabit) olması beklenir.
 */
export function ols(X: number[][], y: number[], ridge = 1e-6): number[] {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  if (n === 0 || p === 0) return [];
  const A: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  const b: number[] = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    const row = X[i];
    for (let j = 0; j < p; j++) {
      b[j] += row[j] * y[i];
      for (let k = j; k < p; k++) A[j][k] += row[j] * row[k];
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) A[j][k] = A[k][j];
    if (j > 0) A[j][j] += ridge * n;
  }
  return solve(A, b);
}

/** Gauss eleme (kısmi pivotlama). */
export function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) continue;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

export const dot = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

function logGamma(z: number): number {
  // Lanczos yaklaşımı
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

const logChoose = (n: number, k: number) => logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);

/** P(X ≥ k), X ~ Binom(n, p). */
export function binomialUpperTail(n: number, k: number, p: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let total = 0;
  for (let i = k; i <= n; i++) total += Math.exp(logChoose(n, i) + i * Math.log(p) + (n - i) * Math.log(1 - p));
  return Math.min(1, total);
}

/** Ortalama mutlak hata. */
export const mae = (errs: number[]) => mean(errs.map(Math.abs));

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
