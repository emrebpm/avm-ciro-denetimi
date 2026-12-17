/**
 * Elle ya da API ile gelen Z raporunun iç tutarlılık denetimi (saf fonksiyon).
 *
 * - KDV, KDV hariç toplamın %20'sini aşamaz (Türkiye'de en yüksek oran %20; kuruş payı tanınır).
 * - Ödeme kırılımı (nakit + kart + diğer, KDV dahil) girildiyse KDV dahil satışla %5 içinde uyuşmalı.
 * - Kümülatif (mali hafıza) toplam günün satışından küçük olamaz ve önceki Z'nin kümülatifinden geri gidemez.
 * - Z numarası, önceki iş gününün Z numarasından büyük olmalı.
 *
 * Ardışık Z'de kümülatif artışın günün satışından farklı olması kayıt hatası değil denetim bulgusudur (R05: satış
 * silinmiş ya da beyan dışında kalmış olabilir). Bu yüzden engellenmez, uyarı olarak döner; analiz kuralı değerlendirir.
 */
import { possessive } from "@/lib/tr";
export type ZCheckInput = {
  isGunu: string;
  zNo: number;
  kumulatifToplam: number;
  kdvHaricToplam: number;
  kdvToplam: number;
  kartToplam: number;
  nakitToplam: number;
  digerToplam: number;
  fisAdedi: number;
};

export type PrevZ = { businessDate: string; zNo: number; cumulative: number | null };

export type ZCheck = { field: keyof ZCheckInput; message: string; warning?: boolean };

const MAX_VAT = 0.2;

export function checkZReport(z: ZCheckInput, prev: PrevZ | null, next: PrevZ | null = null): ZCheck[] {
  const out: ZCheck[] = [];
  const gross = z.kdvHaricToplam + z.kdvToplam;
  if (z.kdvHaricToplam > 0 && z.kdvToplam > z.kdvHaricToplam * MAX_VAT + 1) {
    out.push({ field: "kdvToplam", message: `KDV, KDV hariç toplamın ${possessive(`%${Math.round((z.kdvToplam / z.kdvHaricToplam) * 100)}`)}; en yüksek oran %20. Tutarları rapordan yeniden kontrol edin.` });
  }
  const paid = z.kartToplam + z.nakitToplam + z.digerToplam;
  if (paid > 0 && gross > 0 && Math.abs(paid - gross) > Math.max(1, gross * 0.05)) {
    out.push({ field: "kartToplam", message: `Ödeme kırılımı (nakit + kart + diğer ${fmt(paid)}\u00a0₺) KDV dahil satıştan (${fmt(gross)}\u00a0₺) farklı.` });
  }
  if (gross > 0 && z.fisAdedi === 0) out.push({ field: "fisAdedi", message: "Satış varken fiş adedi 0 olamaz." });
  if (z.kumulatifToplam + 1 < gross) {
    out.push({ field: "kumulatifToplam", message: `Kümülatif toplam (${fmt(z.kumulatifToplam)}\u00a0₺) günün KDV dahil satışından (${fmt(gross)}\u00a0₺) küçük olamaz.` });
  }
  if (prev) {
    if (prev.zNo >= z.zNo) out.push({ field: "zNo", message: `Z no, ${prev.businessDate.split("-").reverse().join(".")} tarihli Z'den (no ${prev.zNo}) büyük olmalı.` });
    if (prev.cumulative != null) {
      if (z.kumulatifToplam + 1 < prev.cumulative) {
        out.push({ field: "kumulatifToplam", message: `Kümülatif toplam önceki Z'den (${fmt(prev.cumulative)}\u00a0₺) küçük; mali hafıza geri gitmez.` });
      } else if (prev.zNo === z.zNo - 1 && gross > 0) {
        const step = z.kumulatifToplam - prev.cumulative;
        if (Math.abs(step - gross) > Math.max(1, gross * 0.02)) {
          out.push({ field: "kumulatifToplam", warning: true, message: `Kümülatif artış (${fmt(step)}\u00a0₺) günün KDV dahil satışıyla (${fmt(gross)}\u00a0₺) uyuşmuyor; kayıt alındı, denetim analizinde değerlendirilir.` });
        }
      }
    }
  }
  if (next && next.zNo <= z.zNo) out.push({ field: "zNo", message: `Z no, sonraki ${next.businessDate.split("-").reverse().join(".")} tarihli Z'den (no ${next.zNo}) küçük olmalı.` });
  return out;
}

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");
