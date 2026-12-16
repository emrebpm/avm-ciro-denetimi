/**
 * Takvim: resmi tatiller, bayramlar ve arefeler (Diyanet), okul tatilleri (MEB, yaklaşık),
 * kampanya dönemleri, maaş günleri ve AVM etkinlikleri. 2025-2027 demo verisi (veri bugüne göre üretildiği için 2027 de var).
 */
import { eachMonth } from "../../src/lib/dates";

export type CalendarEvent = {
  mallId: number | null;
  kind: "resmi_tatil" | "bayram" | "arefe" | "okul_tatili" | "kampanya" | "maas_gunu" | "avm_etkinligi";
  name: string;
  start: string;
  end: string;
  lift?: number;
};

export function buildCalendar(mallIds: Record<string, number>): CalendarEvent[] {
  const n = (kind: CalendarEvent["kind"], name: string, start: string, end = start, lift?: number): CalendarEvent => ({ mallId: null, kind, name, start, end, lift });
  const ev: CalendarEvent[] = [];
  for (const y of [2025, 2026, 2027]) {
    ev.push(n("resmi_tatil", "Yılbaşı", `${y}-01-01`));
    ev.push(n("resmi_tatil", "Ulusal Egemenlik ve Çocuk Bayramı", `${y}-04-23`));
    ev.push(n("resmi_tatil", "Emek ve Dayanışma Günü", `${y}-05-01`));
    ev.push(n("resmi_tatil", "Atatürk'ü Anma, Gençlik ve Spor Bayramı", `${y}-05-19`));
    ev.push(n("resmi_tatil", "Demokrasi ve Milli Birlik Günü", `${y}-07-15`));
    ev.push(n("resmi_tatil", "Zafer Bayramı", `${y}-08-30`));
    ev.push(n("resmi_tatil", "Cumhuriyet Bayramı", `${y}-10-29`));
    ev.push(n("arefe", "Cumhuriyet Bayramı arifesi (yarım gün)", `${y}-10-28`));
  }
  ev.push(n("arefe", "Ramazan Bayramı arefesi", "2025-03-29"));
  ev.push(n("bayram", "Ramazan Bayramı", "2025-03-30", "2025-04-01"));
  ev.push(n("arefe", "Kurban Bayramı arefesi", "2025-06-05"));
  ev.push(n("bayram", "Kurban Bayramı", "2025-06-06", "2025-06-09"));
  ev.push(n("arefe", "Ramazan Bayramı arefesi", "2026-03-19"));
  ev.push(n("bayram", "Ramazan Bayramı", "2026-03-20", "2026-03-22"));
  ev.push(n("arefe", "Kurban Bayramı arefesi", "2026-05-26"));
  ev.push(n("bayram", "Kurban Bayramı", "2026-05-27", "2026-05-30"));
  ev.push(n("arefe", "Ramazan Bayramı arefesi", "2027-03-08"));
  ev.push(n("bayram", "Ramazan Bayramı", "2027-03-09", "2027-03-11"));
  ev.push(n("arefe", "Kurban Bayramı arefesi", "2027-05-15"));
  ev.push(n("bayram", "Kurban Bayramı", "2027-05-16", "2027-05-19"));

  ev.push(n("okul_tatili", "Yarıyıl tatili", "2025-01-20", "2025-01-31"));
  ev.push(n("okul_tatili", "Ara tatil", "2025-04-07", "2025-04-11"));
  ev.push(n("okul_tatili", "Yaz tatili", "2025-06-21", "2025-09-07"));
  ev.push(n("okul_tatili", "Ara tatil", "2025-11-10", "2025-11-14"));
  ev.push(n("okul_tatili", "Yarıyıl tatili", "2026-01-19", "2026-01-30"));
  ev.push(n("okul_tatili", "Ara tatil", "2026-03-16", "2026-03-20"));
  ev.push(n("okul_tatili", "Yaz tatili", "2026-06-27", "2026-09-13"));
  ev.push(n("okul_tatili", "Ara tatil", "2026-11-16", "2026-11-20")); // MEB 2026-2027 takvimi
  ev.push(n("okul_tatili", "Yarıyıl tatili", "2027-01-25", "2027-02-05")); // yaklaşık

  for (const y of [2025, 2026, 2027]) {
    ev.push(n("kampanya", "Sevgililer Günü", `${y}-02-10`, `${y}-02-14`, 1.06));
    ev.push(n("kampanya", "11.11 indirimleri", `${y}-11-10`, `${y}-11-11`, 1.08));
    ev.push(n("kampanya", "Okula dönüş", `${y}-09-01`, `${y}-09-12`, 1.05));
    ev.push(n("kampanya", "Yılbaşı alışverişi", `${y}-12-20`, `${y}-12-31`, 1.18));
  }
  ev.push(n("kampanya", "Anneler Günü", "2025-05-08", "2025-05-11", 1.08));
  ev.push(n("kampanya", "Anneler Günü", "2026-05-07", "2026-05-10", 1.08));
  ev.push(n("kampanya", "Babalar Günü", "2025-06-12", "2025-06-15", 1.05));
  ev.push(n("kampanya", "Babalar Günü", "2026-06-18", "2026-06-21", 1.05));
  ev.push(n("kampanya", "Efsane Cuma haftası", "2025-11-24", "2025-11-30", 1.22));
  ev.push(n("kampanya", "Efsane Cuma haftası", "2026-11-23", "2026-11-29", 1.22));

  for (const m of eachMonth("2025-01-01", "2027-12-01")) {
    ev.push(n("maas_gunu", "Maaş günü", m));
    ev.push(n("maas_gunu", "Maaş günü", `${m.slice(0, 8)}15`));
  }

  const mall = (code: string, name: string, start: string, end: string, lift = 1.1): CalendarEvent => ({ mallId: mallIds[code], kind: "avm_etkinligi", name, start, end, lift });
  ev.push(mall("LAL", "Çocuk Şenliği", "2025-04-19", "2025-04-27"));
  ev.push(mall("LAL", "Çocuk Şenliği", "2026-04-18", "2026-04-26"));
  ev.push(mall("LAL", "Yılbaşı Festivali", "2025-12-26", "2025-12-31", 1.06));
  ev.push(mall("DEF", "Yaz Konserleri", "2025-07-04", "2025-07-27", 1.05));
  ev.push(mall("DEF", "Yaz Konserleri", "2026-07-03", "2026-07-26", 1.05));
  ev.push(mall("DEF", "Moda Haftası", "2026-10-09", "2026-10-18", 1.08));
  return ev;
}
