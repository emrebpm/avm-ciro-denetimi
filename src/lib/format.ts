/** Türkçe sayı, para ve tarih biçimleri (1.234,56; GG.AA.YYYY). */

const num0 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const num1 = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const num2 = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numUpTo2 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

/** Tek eksi işareti (−, U+2212) ve "eksi sıfır" yok: −0,0 yerine 0,0. */
function signed(text: string): string {
  const t = text.replace(/^-/, "−");
  return /^−[^1-9]*$/.test(t) ? t.slice(1) : t;
}

/**
 * Tutar: "2.846.552 ₺", "1.250,50 ₺". Simge sayıdan sonra (Türkçe yazım; kısa biçim "12,4 mn ₺" ve Excel çıktısıyla aynı),
 * böylece sağa hizalı sütunlarda rakamlar alt alta gelir.
 */
export const formatTL = (v: number | null | undefined, digits: 0 | 2 = 0) =>
  v == null || Number.isNaN(v) ? "—" : `${signed((digits === 2 ? num2 : num0).format(v))}\u00a0₺`;

export const formatNumber = (v: number | null | undefined, digits: 0 | 1 | 2 = 0) =>
  v == null || Number.isNaN(v) ? "—" : signed((digits === 0 ? num0 : digits === 1 ? num1 : num2).format(v));

/** Kısa biçim: 12,4 mn ₺ / 845 bin ₺ (bölünmez boşluk: birim ve simge satır sonunda kopmaz). */
export function formatTLCompact(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${signed(numUpTo2.format(v / 1e9))}\u00a0mr\u00a0₺`;
  if (abs >= 1e6) return `${signed(num1.format(v / 1e6))}\u00a0mn\u00a0₺`;
  if (abs >= 1e3) return `${signed(num0.format(v / 1e3))}\u00a0bin\u00a0₺`;
  return `${signed(num0.format(v))}\u00a0₺`;
}

export function formatCompact(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  const abs = Math.abs(v);
  const trim = (x: string) => x.replace(/,0$/, "");
  if (abs >= 1e9) return `${signed(numUpTo2.format(v / 1e9))} mr`;
  if (abs >= 1e6) return `${signed(trim(num1.format(v / 1e6)))} mn`;
  if (abs >= 1e3) return `${signed(num0.format(v / 1e3))} bin`;
  return signed(num0.format(v));
}

export function formatPercent(v: number | null | undefined, digits: 0 | 1 = 1, signed = false): string {
  if (v == null || Number.isNaN(v) || !Number.isFinite(v)) return "—";
  const s = (digits === 0 ? num0 : num1).format(Math.abs(v) * 100);
  const zero = !/[1-9]/.test(s);
  const sign = zero ? "" : v < 0 ? "−" : signed && v > 0 ? "+" : "";
  return `${sign}%${s}`;
}

const months = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const monthsShort = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

/** "2026-11-05" → "05.11.2026" */
export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const s = typeof iso === "string" ? iso.slice(0, 10) : toIstanbulDateString(iso);
  const [y, m, d] = s.split("-");
  return `${d}.${m}.${y}`;
}

export function formatDateTime(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** "2026-11-01" → "Kasım 2026" */
export function formatMonth(iso: string, short = false): string {
  const [y, m] = iso.split("-").map(Number);
  return `${(short ? monthsShort : months)[m - 1]} ${short ? String(y).slice(2) : y}`;
}

export const monthName = (m: number) => months[m - 1];
export const monthShortName = (m: number) => monthsShort[m - 1];

export function toIstanbulDateString(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Beyan dönemi: "Kasım 2026", "Tem–Eyl 2026", "2025 yılı". */
export function formatPeriod(start: string, end: string): string {
  const [y1, m1] = start.split("-").map(Number);
  const [y2, m2] = end.split("-").map(Number);
  if (y1 === y2 && m1 === m2) return `${months[m1 - 1]} ${y1}`;
  if (y1 === y2 && m1 === 1 && m2 === 12) return `${y1} yılı`;
  if (y1 === y2) return `${monthsShort[m1 - 1]}–${monthsShort[m2 - 1]} ${y1}`;
  return `${monthsShort[m1 - 1]} ${y1} – ${monthsShort[m2 - 1]} ${y2}`;
}

/**
 * Vergi kimlik gösterimi. 10 haneli VKN tüzel kişidir, açık yazılır. 11 haneli numara şahıs kiracının T.C. kimlik
 * numarasıdır (KVKK): "TCKN" etiketiyle ve ilk 3 / son 2 hane dışında maskeli gösterilir. Tam hâli yalnız ihtarnamede.
 */
export function formatTaxId(taxNo: string | null | undefined): string {
  const v = (taxNo ?? "").replace(/\s/g, "");
  if (!v) return "VKN —";
  if (/^\d{11}$/.test(v)) return `TCKN ${v.slice(0, 3)}••••••${v.slice(-2)}`;
  return `VKN ${v}`;
}
