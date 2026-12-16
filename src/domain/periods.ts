/**
 * Beyan dönemleri. Kiracı her ay aylık beyan verir; 3 aylık ve yıllık beyanlar dönem özetidir ve
 * aynı dönemin aylık beyanlarının toplamıyla karşılaştırılır (kural R24).
 *
 * Son günler: aylık beyan izleyen ayın sözleşmedeki gününe (varsayılan 10) kadar, 3 aylık beyan
 * izleyen ayın sonuna kadar, yıllık beyan (YMM onaylı) izleyen yılın 30 Nisan'ına kadar verilir.
 */
import { addDays, addMonths, monthEnd, monthStart } from "@/lib/dates";
import { formatPeriod } from "@/lib/format";

export type PeriodType = "aylik" | "uc_aylik" | "yillik";

export const PERIOD_TYPES: PeriodType[] = ["aylik", "uc_aylik", "yillik"];

export const PERIOD_LABELS: Record<PeriodType, string> = { aylik: "Aylık", uc_aylik: "3 aylık", yillik: "Yıllık" };

/** Dönemin başlangıcını o tipe göre hizalar (ör. 3 aylıkta çeyreğin ilk ayı). */
export function alignPeriodStart(type: PeriodType, date: string): string {
  const m = monthStart(date);
  if (type === "aylik") return m;
  if (type === "yillik") return `${m.slice(0, 4)}-01-01`;
  const month = Number(m.slice(5, 7));
  const q = Math.floor((month - 1) / 3) * 3 + 1;
  return `${m.slice(0, 4)}-${String(q).padStart(2, "0")}-01`;
}

export function periodEnd(type: PeriodType, start: string): string {
  const months = type === "aylik" ? 1 : type === "uc_aylik" ? 3 : 12;
  return monthEnd(addMonths(start, months - 1));
}

export function periodMonths(type: PeriodType, start: string): string[] {
  const n = type === "aylik" ? 1 : type === "uc_aylik" ? 3 : 12;
  return Array.from({ length: n }, (_, i) => addMonths(start, i));
}

/** Beyanın son günü. */
export function periodDueDate(type: PeriodType, start: string, dueDay = 10): string {
  const end = periodEnd(type, start);
  const next = addDays(end, 1);
  if (type === "aylik") {
    const last = Number(monthEnd(next).slice(8, 10));
    return `${next.slice(0, 8)}${String(Math.min(dueDay, last)).padStart(2, "0")}`;
  }
  if (type === "uc_aylik") return monthEnd(next);
  return `${next.slice(0, 4)}-04-30`;
}

/** "Kasım 2026", "3. çeyrek 2026", "2025 yılı" */
export function periodLabel(type: PeriodType, start: string): string {
  if (type === "uc_aylik") return `${Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1}. çeyrek ${start.slice(0, 4)}`;
  return formatPeriod(start, periodEnd(type, start));
}

/** Verilen ayda biten 3 aylık ve yıllık dönemler. */
export function periodsEndingIn(month: string): { type: Exclude<PeriodType, "aylik">; start: string }[] {
  const out: { type: Exclude<PeriodType, "aylik">; start: string }[] = [];
  const m = Number(month.slice(5, 7));
  if (m % 3 === 0) out.push({ type: "uc_aylik", start: addMonths(month, -2) });
  if (m === 12) out.push({ type: "yillik", start: `${month.slice(0, 4)}-01-01` });
  return out;
}

/** Son günü verilen tarihten önce geçmiş, en son kapanan dönemin başlangıcı (yoksa null). */
export function lastDuePeriod(type: PeriodType, asOf: string, dueDay = 10): string | null {
  let start = alignPeriodStart(type, asOf);
  for (let i = 0; i < 30; i++) {
    if (periodEnd(type, start) < asOf && periodDueDate(type, start, dueDay) < asOf) return start;
    start = addMonths(start, type === "aylik" ? -1 : type === "uc_aylik" ? -3 : -12);
  }
  return null;
}

export type TrackingColumn = { key: string; type: PeriodType; start: string; end: string; due: string; label: string; sub: string };

const MONTH_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

/** Takip sütunları: son 12 kapanmış ay, son 4 kapanmış çeyrek ve geçen yıl. */
export function trackingColumns(today: string, months = 12) {
  const lastMonth = addMonths(monthStart(today), -1);
  const monthCols: TrackingColumn[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = addMonths(lastMonth, -i);
    monthCols.push({ key: `aylik|${m}`, type: "aylik", start: m, end: periodEnd("aylik", m), due: periodDueDate("aylik", m), label: MONTH_SHORT[Number(m.slice(5, 7)) - 1], sub: m.slice(2, 4) });
  }
  const lastQuarter = addMonths(alignPeriodStart("uc_aylik", today), -3);
  const quarterCols = [-9, -6, -3, 0].map<TrackingColumn>((k) => {
    const q = addMonths(lastQuarter, k);
    return { key: `uc_aylik|${q}`, type: "uc_aylik", start: q, end: periodEnd("uc_aylik", q), due: periodDueDate("uc_aylik", q), label: `Ç${Math.floor((Number(q.slice(5, 7)) - 1) / 3) + 1}`, sub: q.slice(2, 4) };
  });
  const y = `${Number(today.slice(0, 4)) - 1}-01-01`;
  const yearCols: TrackingColumn[] = [{ key: `yillik|${y}`, type: "yillik", start: y, end: periodEnd("yillik", y), due: periodDueDate("yillik", y), label: "Yıl", sub: y.slice(2, 4) }];
  return { lastMonth, monthCols, quarterCols, yearCols };
}

export type DeclStatus = "zamaninda" | "gec" | "eksik" | "bekleniyor" | "kapali" | "yok";

/** Bir mağaza ve dönem için beyan durumu. */
export function declarationStatus(args: {
  col: TrackingColumn;
  today: string;
  leaseStart: string;
  leaseEnd: string;
  dueDay?: number;
  decl?: { is_late: boolean } | null;
  closedWholePeriod?: boolean;
}): DeclStatus {
  const { col } = args;
  if (col.end < args.leaseStart || col.start > args.leaseEnd) return "yok";
  if (args.decl) return args.decl.is_late ? "gec" : "zamaninda";
  if (args.closedWholePeriod) return "kapali";
  const due = col.type === "aylik" ? periodDueDate("aylik", col.start, args.dueDay ?? 10) : col.due;
  return due < args.today ? "eksik" : "bekleniyor";
}
