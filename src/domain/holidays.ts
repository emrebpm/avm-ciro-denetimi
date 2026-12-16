/**
 * Ulusal takvim: resmi tatiller, dini bayramlar ve arefeler (Diyanet takvimi). Gerçek müşteri
 * (pilot) veritabanı açılışta bu listeyle doldurulur; analiz bayram ve tatil günlerini buradan okur.
 * Yeni yılın dini bayramları Diyanet takviminden eklenmelidir.
 */
export type HolidayKind = "resmi_tatil" | "bayram" | "arefe";
export type Holiday = { kind: HolidayKind; name: string; start: string; end: string };

/** Ramazan ve Kurban bayramları: arefe, ilk ve son bayram günü. */
const RELIGIOUS: { name: string; arefe: string; start: string; end: string }[] = [
  { name: "Ramazan Bayramı", arefe: "2024-04-09", start: "2024-04-10", end: "2024-04-12" },
  { name: "Kurban Bayramı", arefe: "2024-06-15", start: "2024-06-16", end: "2024-06-19" },
  { name: "Ramazan Bayramı", arefe: "2025-03-29", start: "2025-03-30", end: "2025-04-01" },
  { name: "Kurban Bayramı", arefe: "2025-06-05", start: "2025-06-06", end: "2025-06-09" },
  { name: "Ramazan Bayramı", arefe: "2026-03-19", start: "2026-03-20", end: "2026-03-22" },
  { name: "Kurban Bayramı", arefe: "2026-05-26", start: "2026-05-27", end: "2026-05-30" },
  { name: "Ramazan Bayramı", arefe: "2027-03-08", start: "2027-03-09", end: "2027-03-11" },
  { name: "Kurban Bayramı", arefe: "2027-05-15", start: "2027-05-16", end: "2027-05-19" },
];

export const HOLIDAY_YEARS = [2024, 2025, 2026, 2027];

export function nationalHolidays(years: number[] = HOLIDAY_YEARS): Holiday[] {
  const out: Holiday[] = [];
  const day = (kind: HolidayKind, name: string, start: string, end = start) => out.push({ kind, name, start, end });
  for (const y of years) {
    day("resmi_tatil", "Yılbaşı", `${y}-01-01`);
    day("resmi_tatil", "Ulusal Egemenlik ve Çocuk Bayramı", `${y}-04-23`);
    day("resmi_tatil", "Emek ve Dayanışma Günü", `${y}-05-01`);
    day("resmi_tatil", "Atatürk'ü Anma, Gençlik ve Spor Bayramı", `${y}-05-19`);
    day("resmi_tatil", "Demokrasi ve Milli Birlik Günü", `${y}-07-15`);
    day("resmi_tatil", "Zafer Bayramı", `${y}-08-30`);
    day("arefe", "Cumhuriyet Bayramı arifesi (yarım gün)", `${y}-10-28`);
    day("resmi_tatil", "Cumhuriyet Bayramı", `${y}-10-29`);
  }
  for (const r of RELIGIOUS) {
    if (!years.includes(Number(r.start.slice(0, 4)))) continue;
    day("arefe", `${r.name} arefesi`, r.arefe);
    day("bayram", r.name, r.start, r.end);
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
