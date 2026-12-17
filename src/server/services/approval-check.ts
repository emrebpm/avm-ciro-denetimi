import "server-only";
/**
 * Finans onayı teyidi (B08): ekranda gösterilen onay kümesinin parmak izi. Satır numarası, faturalanacak tutar, matrah,
 * önceki faturalar ve geç beyan cezası birlikte özetlenir; adet ve toplam aynı kalsa da (10.000 + 20.000 → 12.000 + 18.000)
 * ya da ceza değişse de özet değişir ve onay yeniden teyit ister.
 */
import { createHash } from "node:crypto";

export type ApprovalLine = { id: number; billable: number; turnover: number; alreadyInvoiced: number; penalty: number | null | undefined };

const money = (v: number | null | undefined) => (Math.round((v ?? 0) * 100) / 100).toFixed(2);

export function approvalFingerprint(lines: ApprovalLine[]): string {
  const body = [...lines]
    .sort((a, b) => a.id - b.id)
    .map((l) => [l.id, money(l.billable), money(l.turnover), money(l.alreadyInvoiced), money(l.penalty)].join(":"))
    .join("|");
  return createHash("sha256").update(body).digest("hex").slice(0, 32);
}
