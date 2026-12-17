/**
 * ÖKC fiş dökümü (elektronik kayıt ünitesi / EKÜ dökümü) analizi: satış sonrası iptal.
 * Fiş kesilip kısa sürede iptal edilen yüksek tutarlar ve kasa kapanışına yakın yoğun iptal,
 * müşteriye fiş verildikten sonra satışın kayıttan düşürülmesinin tipik izidir.
 *
 * CSV sütunları: Fiş no; Tarih; Saat; Tutar; Durum (satış/iptal); İptal saati (isteğe bağlı).
 */
import { quantile } from "@/domain/stats";
import { parseAmount, parseDate } from "./bank";
import { possessive } from "@/lib/tr";

export type Receipt = { no: string; date: string; time: string; amount: number; cancelled: boolean; cancelTime: string | null };

const fold = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o");

export function parseReceiptCsv(text: string): { receipts: Receipt[]; errors: string[] } {
  const rows = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (rows.length < 2) return { receipts: [], errors: ["Dosyada başlık ve en az bir satır olmalı."] };
  const sep = [";", "\t", ","].sort((a, b) => rows[0].split(b).length - rows[0].split(a).length)[0];
  const header = rows[0].split(sep).map((h) => fold(h.trim().replace(/"/g, "")));
  const find = (re: RegExp) => header.findIndex((h) => re.test(h));
  const iNo = find(/fis|belge/);
  const iDate = find(/tarih/);
  const iTime = find(/^saat|zaman/);
  const iAmt = find(/tutar|toplam/);
  const iStatus = find(/durum|tur|iptal mi/);
  const iCancel = find(/iptal saati|iptal zamani/);
  if (iDate < 0 || iTime < 0 || iAmt < 0) return { receipts: [], errors: ["Tarih, saat ve tutar sütunları gerekli."] };
  const receipts: Receipt[] = [];
  const errors: string[] = [];
  rows.slice(1).forEach((r, i) => {
    const c = r.split(sep).map((x) => x.trim().replace(/^"|"$/g, ""));
    const date = parseDate(c[iDate] ?? "");
    const amount = parseAmount(c[iAmt] ?? "");
    const time = (c[iTime] ?? "").slice(0, 5);
    if (!date || !Number.isFinite(amount) || !/^\d{1,2}:\d{2}/.test(time)) {
      errors.push(`${i + 2}. satır okunamadı`);
      return;
    }
    const status = iStatus >= 0 ? fold(c[iStatus] ?? "") : "";
    const cancelTime = iCancel >= 0 && c[iCancel] ? c[iCancel].slice(0, 5) : null;
    receipts.push({ no: iNo >= 0 ? c[iNo] : String(i + 1), date, time: time.padStart(5, "0"), amount: Math.abs(amount), cancelled: /iptal|void|cancel/.test(status) || !!cancelTime, cancelTime });
  });
  return { receipts, errors: errors.slice(0, 20) };
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export function analyzeReceipts(receipts: Receipt[], opts: { closing?: string; quickMinutes?: number; lastHourMinutes?: number } = {}) {
  const closing = minutes(opts.closing ?? "22:00");
  const quick = opts.quickMinutes ?? 10;
  const lastHour = opts.lastHourMinutes ?? 60;
  const all = receipts.length;
  const cancelled = receipts.filter((r) => r.cancelled);
  const amounts = receipts.map((r) => r.amount);
  const p90 = amounts.length ? quantile(amounts, 0.9) : 0;
  const quickHigh = cancelled.filter((r) => r.cancelTime && minutes(r.cancelTime) - minutes(r.time) >= 0 && minutes(r.cancelTime) - minutes(r.time) <= quick && r.amount >= p90);
  const nearClose = (r: Receipt) => minutes(r.cancelTime ?? r.time) >= closing - lastHour;
  const lateAll = receipts.filter(nearClose);
  const lateCancelled = cancelled.filter(nearClose);
  const cancelRate = all ? cancelled.length / all : 0;
  const lateRate = lateAll.length ? lateCancelled.length / lateAll.length : 0;
  const otherAll = all - lateAll.length;
  const otherRate = otherAll > 0 ? (cancelled.length - lateCancelled.length) / otherAll : 0;
  const cancelledAmount = cancelled.reduce((s, r) => s + r.amount, 0);
  const totalAmount = receipts.reduce((s, r) => s + r.amount, 0);
  const flags: string[] = [];
  if (quickHigh.length >= 3) flags.push(`${quickHigh.length} yüksek tutarlı fiş ${quick} dakika içinde iptal edildi`);
  if (lateCancelled.length >= 3 && lateRate > Math.max(0.05, otherRate * 2.5)) flags.push(`kapanıştan önceki ${lastHour} dakikada iptal oranı %${(lateRate * 100).toFixed(1)} (günün geri kalanında %${(otherRate * 100).toFixed(1)})`);
  if (cancelRate > 0.03) flags.push(`fişlerin ${possessive(`%${(cancelRate * 100).toFixed(1).replace(".", ",")}`)} iptal`);
  return {
    receipts: all,
    cancelled: cancelled.length,
    cancelRate: Math.round(cancelRate * 10000) / 10000,
    cancelledAmount: Math.round(cancelledAmount * 100) / 100,
    cancelledShare: totalAmount > 0 ? Math.round((cancelledAmount / totalAmount) * 10000) / 10000 : 0,
    quickHighCancels: quickHigh.length,
    quickHighAmount: Math.round(quickHigh.reduce((s, r) => s + r.amount, 0) * 100) / 100,
    lateRate: Math.round(lateRate * 10000) / 10000,
    otherRate: Math.round(otherRate * 10000) / 10000,
    flags,
    examples: quickHigh.slice(0, 10).map((r) => ({ no: r.no, date: r.date, time: r.time, cancelTime: r.cancelTime, amount: r.amount })),
  };
}

export type ReceiptAnalysis = ReturnType<typeof analyzeReceipts>;
