import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { declarations, leases } from "@/db/schema";
import type { Tx } from "@/db/scoped";
import { DECLARATION_AMOUNTS, leaseDays, splitDeclaration, splitNote, sumDeclarations, type DeclarationAmounts } from "@/domain/declaration-split";

type DeclarationRow = typeof declarations.$inferSelect;

export type DeclarationGroup = { rows: DeclarationRow[]; totals: DeclarationAmounts; primary: DeclarationRow };

const amountsOf = (d: DeclarationRow): DeclarationAmounts => ({
  gross: d.gross, refunds: d.refunds, discounts: d.discounts, net: d.net, vat: d.vat, cash: d.cash, card: d.card, other: d.other, receiptCount: d.receiptCount,
});

/**
 * Kiracının bir birim-dönem için verdiği beyan: çoğunlukla tek satır; ay ortası yenilemede sözleşmelere bölünmüş
 * parçalar (B10). Verilen satır güncel değilse null döner.
 */
export async function loadDeclarationGroup(tx: Tx, declarationId: number): Promise<DeclarationGroup | null> {
  const [d] = await tx.select().from(declarations).where(and(eq(declarations.id, declarationId), eq(declarations.isCurrent, true))).limit(1);
  if (!d) return null;
  const rows = await tx
    .select()
    .from(declarations)
    .where(and(eq(declarations.tenantId, d.tenantId), eq(declarations.unitId, d.unitId), eq(declarations.periodType, d.periodType), eq(declarations.periodStart, d.periodStart), eq(declarations.isCurrent, true)))
    .orderBy(declarations.id);
  return { rows, totals: rows.length === 1 ? amountsOf(rows[0]) : sumDeclarations(rows.map(amountsOf)), primary: d };
}

/**
 * Beyanın yeni sürümünü yazar: eski satırlar güncel olmaktan çıkar, her sözleşme için bir üst sürüm eklenir. Bölünmüş
 * beyanda yeni toplam yine sözleşmelerin gün sayısına göre bölünür. Eklenen satırları döndürür.
 */
export async function replaceDeclarationGroup(
  tx: Tx,
  group: DeclarationGroup,
  totals: DeclarationAmounts,
  meta: Pick<DeclarationRow, "source" | "submittedBy" | "note"> & { submittedAt: Date },
) {
  let parts: (DeclarationAmounts & { leaseId: number })[];
  let note = meta.note;
  if (group.rows.length === 1) {
    parts = [{ ...totals, leaseId: group.rows[0].leaseId }];
  } else {
    const spans = await tx
      .select({ leaseId: leases.id, start: leases.startDate, end: leases.endDate })
      .from(leases)
      .where(inArray(leases.id, group.rows.map((r) => r.leaseId)));
    const shares = leaseDays(spans, group.primary.periodStart, group.primary.periodEnd);
    parts = splitDeclaration(totals, shares);
    note = [meta.note, splitNote(shares)].filter(Boolean).join(" ");
  }
  const byLease = new Map(group.rows.map((r) => [r.leaseId, r]));
  await tx.update(declarations).set({ isCurrent: false }).where(inArray(declarations.id, group.rows.map((r) => r.id)));
  const values = parts.map((p) => {
    const old = byLease.get(p.leaseId)!;
    const { id: _id, ...rest } = old;
    void _id;
    const amounts = Object.fromEntries(DECLARATION_AMOUNTS.map((k) => [k, p[k]])) as Record<(typeof DECLARATION_AMOUNTS)[number], number>;
    return {
      ...rest,
      ...amounts,
      receiptCount: p.receiptCount,
      version: old.version + 1,
      isCurrent: true,
      source: meta.source,
      status: "gonderildi" as const,
      submittedAt: meta.submittedAt,
      // Zamanında beyan göstergesi ilk gönderime bakar; düzeltme bu tarihi değiştirmez.
      firstSubmittedAt: old.firstSubmittedAt ?? old.submittedAt,
      submittedBy: meta.submittedBy,
      note,
    };
  });
  return tx.insert(declarations).values(values).returning({ id: declarations.id, leaseId: declarations.leaseId });
}
