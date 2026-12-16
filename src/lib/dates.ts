/**
 * İş günü ve dönem yardımcıları. Tarihler "YYYY-MM-DD" metni olarak taşınır; saat dilimi Europe/Istanbul.
 * Hafta ISO hafta (Pazartesi başlangıçlı), çeyrek takvim çeyreğidir.
 */
import { toIstanbulDateString } from "./format";

export type Granularity = "gun" | "hafta" | "ay" | "ceyrek" | "yil";

const DAY_MS = 86_400_000;

export const parseISO = (s: string) => new Date(`${s}T00:00:00Z`);
export const toISO = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => toISO(new Date(parseISO(s).getTime() + n * DAY_MS));
export const diffDays = (a: string, b: string) => Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / DAY_MS);
export const dayOfWeek = (s: string) => (parseISO(s).getUTCDay() + 6) % 7; // 0 = Pazartesi
export const monthStart = (s: string) => `${s.slice(0, 7)}-01`;

export function addMonths(s: string, n: number): string {
  const d = parseISO(monthStart(s));
  d.setUTCMonth(d.getUTCMonth() + n);
  return toISO(d);
}

export function monthEnd(s: string): string {
  return addDays(addMonths(s, 1), -1);
}

export function daysInMonth(s: string): number {
  return diffDays(addMonths(s, 1), monthStart(s));
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function eachMonth(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Bugünün İstanbul tarihi. DEMO_TODAY ile sabitlenebilir (demo ve testler için). */
export function todayIstanbul(): string {
  return process.env.DEMO_TODAY || toIstanbulDateString(new Date());
}

export function isoWeek(s: string): { year: number; week: number } {
  const d = parseISO(s);
  const dow = (d.getUTCDay() + 6) % 7;
  const thursday = new Date(d.getTime() + (3 - dow) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7);
  return { year, week };
}

export type Period = { granularity: Granularity; key: string; label: string; from: string; to: string };

/** Bir tarihin içinde bulunduğu dönem. */
export function periodOf(granularity: Granularity, date: string): Period {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  switch (granularity) {
    case "gun":
      return { granularity, key: date, label: date.split("-").reverse().join("."), from: date, to: date };
    case "hafta": {
      const from = addDays(date, -dayOfWeek(date));
      const { year, week } = isoWeek(date);
      return { granularity, key: `${year}-H${String(week).padStart(2, "0")}`, label: `${year} / ${week}. hafta`, from, to: addDays(from, 6) };
    }
    case "ay": {
      const from = monthStart(date);
      const names = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
      return { granularity, key: from.slice(0, 7), label: `${names[m - 1]} ${y}`, from, to: monthEnd(from) };
    }
    case "ceyrek": {
      const q = Math.floor((m - 1) / 3) + 1;
      const from = `${y}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01`;
      return { granularity, key: `${y}-C${q}`, label: `${y} ${q}. çeyrek`, from, to: monthEnd(addMonths(from, 2)) };
    }
    case "yil":
      return { granularity, key: String(y), label: String(y), from: `${y}-01-01`, to: `${y}-12-31` };
  }
}

/** Anahtardan dönem: "2026-11", "2026-C3", "2026-H47", "2026", "2026-11-05" */
export function periodFromKey(granularity: Granularity, key: string): Period {
  switch (granularity) {
    case "gun":
      return periodOf("gun", key);
    case "ay":
      return periodOf("ay", `${key}-01`);
    case "ceyrek": {
      const [y, q] = key.split("-C").map(Number);
      return periodOf("ceyrek", `${y}-${String((q - 1) * 3 + 1).padStart(2, "0")}-01`);
    }
    case "yil":
      return periodOf("yil", `${key}-01-01`);
    case "hafta": {
      const [y, w] = key.split("-H").map(Number);
      const jan4 = `${y}-01-04`;
      const week1Monday = addDays(jan4, -dayOfWeek(jan4));
      return periodOf("hafta", addDays(week1Monday, (w - 1) * 7));
    }
  }
}

/** Dönem kaydırma (önceki/sonraki). */
export function shiftPeriod(p: Period, n: number): Period {
  switch (p.granularity) {
    case "gun":
      return periodOf("gun", addDays(p.from, n));
    case "hafta":
      return periodOf("hafta", addDays(p.from, 7 * n));
    case "ay":
      return periodOf("ay", addMonths(p.from, n));
    case "ceyrek":
      return periodOf("ceyrek", addMonths(p.from, 3 * n));
    case "yil":
      return periodOf("yil", addMonths(p.from, 12 * n));
  }
}

/** Geçen yılın aynı dönemi, gün hizalı (364 gün öncesi). */
export function lastYearAligned(from: string, to: string): { from: string; to: string } {
  return { from: addDays(from, -364), to: addDays(to, -364) };
}

export const GRANULARITY_LABELS: Record<Granularity, string> = {
  gun: "Günlük",
  hafta: "Haftalık",
  ay: "Aylık",
  ceyrek: "Çeyreklik",
  yil: "Yıllık",
};
