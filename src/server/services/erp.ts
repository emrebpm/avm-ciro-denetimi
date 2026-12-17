import "server-only";
/**
 * ERP partisi: onaylı tahakkuklar indirme anında partiye bağlanır, CSV baytları ve SHA-256 özeti saklanır. Yeniden indirme
 * aynı dosyayı verir; tarih, AVM seçimi ya da yeni onay dosyayı değiştirmez. Durum adımları: hazır → ERP'ye iletildi →
 * kabul / kısmi kabul / ret. Reddedilen satırlar partiden çıkar ve yeni partiye alınabilir.
 */
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Tx } from "@/db/scoped";
import type { AccrualRow } from "@/server/queries/rent";
import { billable } from "./accruals";
import { round2 } from "@/domain/rent";
import { rows } from "@/server/queries/common";
import { csvCell } from "@/lib/csv";

export const ERP_HEADER = [
  "belge_tarihi", "donem_bas", "donem_bit", "sozlesme_no", "vkn", "unvan", "avm", "birim", "tur", "matrah_ciro", "asgari_kira", "ciro_kirasi",
  "odenecek_kira", "ek_ciro_kirasi", "daha_once_faturalanan", "faturalanacak", "gec_beyan_gun", "gec_beyan_cezasi", "tahakkuk_no", "bagli_tahakkuk", "vaka_no", "aktarim_no",
];

export const ERP_STATUS_LABELS: Record<string, string> = {
  hazir: "Dosya hazır",
  iletildi: "ERP'ye iletildi",
  kabul: "Kabul edildi",
  kismi: "Kısmen kabul",
  ret: "Reddedildi",
  iptal: "İptal",
};

const fmt = (n: number) => n.toFixed(2).replace(".", ",");
// Metin alanları (unvan, AVM, birim kodu) formül enjeksiyonuna karşı korunur; tutarlar sayı olarak kalır.
const esc = (s: string) => csvCell(s);

/** CSV (noktalı virgül, ondalık virgül, UTF-8 BOM). Faturalanacak tutar tek tanımdan (billable) gelir; yıl sonu farkı ikinci kez düşülmez. */
export function buildErpCsv(list: AccrualRow[], docDate: string, ref: string): string {
  const lines = list.map((a) =>
    [
      docDate, a.period_start, a.period_end, a.contract_no, a.tax_no, a.tenant, a.mall, a.unit_code, a.kind,
      fmt(a.turnover), fmt(a.min_rent), fmt(a.turnover_rent), fmt(a.payable_rent), fmt(a.additional_rent), fmt(a.already_invoiced), fmt(billable(a)),
      a.penalty?.daysLate ?? 0, fmt(a.penalty?.amount ?? 0), a.id, a.ref_accrual_id ?? "", a.case_id ?? "", ref,
    ]
      .map((v) => esc(String(v)))
      .join(";"),
  );
  return "﻿" + [ERP_HEADER.join(";"), ...lines].join("\r\n");
}

/**
 * Kısmi kabulde reddedilen tahakkuk numaraları (B09): partide olmayan numara ve bütün satırları reddeden liste kabul
 * edilmez (bütün satırlar reddedildiyse adım "Ret" olmalı). Tekrar yazılan numara bir kez sayılır.
 */
export function partialRejection(input: string, batchIds: number[]): { ids: number[] } | { error: string } {
  const typed = [...new Set(input.split(/[^0-9]+/).filter(Boolean).map(Number))];
  const foreign = typed.filter((x) => !batchIds.includes(x));
  if (foreign.length) return { error: `Bu partide olmayan tahakkuk numarası: ${foreign.join(", ")}. Dosyadaki tahakkuk_no sütununu kullanın.` };
  if (!typed.length) return { error: "Reddedilen satırların tahakkuk numaralarını yazın (dosyadaki tahakkuk_no sütunu)." };
  if (typed.length >= new Set(batchIds).size) return { error: "Bütün satırlar reddedildiyse kısmi kabul yerine \"Ret\" adımını seçin." };
  return { ids: typed };
}

export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export function batchRef(mallCode: string, today: string) {
  return `ERP-${today.replaceAll("-", "")}-${mallCode}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
}

/** Partinin toplamı: faturalanacak + geç beyan cezası. */
export function batchTotal(list: AccrualRow[]) {
  return round2(list.reduce((s, a) => s + billable(a) + (a.penalty?.amount ?? 0), 0));
}

export type ErpBatch = {
  id: number;
  ref: string;
  kind: string;
  period: string | null;
  mall_id: number;
  mall: string;
  row_count: number;
  total: number;
  sha256: string;
  status: string;
  receiver_ref: string | null;
  rejected_ids: number[] | null;
  note: string | null;
  created_at: string;
  created_by_name: string | null;
  sent_at: string | null;
  decided_at: string | null;
};

export async function listBatches(tx: Tx, mallIds: number[], kind?: string) {
  return rows<ErpBatch>(
    tx,
    sql`select b.id, b.ref, b.kind, b.period, b.mall_id, m.name as mall, b.row_count, b.total::float8, b.sha256, b.status, b.receiver_ref, b.rejected_ids, b.note,
               b.created_at::text, u.name as created_by_name, b.sent_at::text, b.decided_at::text
        from erp_batches b join malls m on m.id = b.mall_id left join users u on u.id = b.created_by
        where b.mall_id = any(${sql.raw(`array[${mallIds.map(Number).join(",") || 0}]::int[]`)}) ${kind ? sql`and b.kind = ${kind}` : sql``}
        order by b.created_at desc limit 15`,
  );
}
