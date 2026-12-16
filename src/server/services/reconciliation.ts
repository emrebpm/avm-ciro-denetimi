/**
 * Belge mutabakatı servisi: bir mağazanın belgelerini, banka satırlarını, Z raporlarını ve beyanlarını
 * okuyup ciroyu yeniden hesaplar. Hem mutabakat ekranı (kapsamlı işlem) hem analiz çalıştırması
 * (bulguları risk skoruna katmak için) kullanır; bu yüzden "server-only" içermez.
 */
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import * as s from "@/db/schema";
import { eachDay, eachMonth, monthEnd } from "@/lib/dates";
import { reconcileCash, reconcilePos, type BankLine, type ZDay } from "@/domain/reconciliation/bank";
import { recalculate, type Basis, type MonthBank, type MonthDeclared, type MonthZ } from "@/domain/reconciliation/recalc";
import type { AuditDoc, DocKind } from "@/domain/reconciliation/documents";
import type { ReceiptAnalysis } from "@/domain/reconciliation/receipts";
import type { AnyDb } from "./analysis";

export type ReconciliationUnit = Awaited<ReturnType<typeof loadUnitInfo>>;

async function loadUnitInfo(db: AnyDb, unitId: number) {
  const [row] = await db
    .select({
      unitId: s.units.id,
      unitCode: s.units.code,
      mallId: s.units.mallId,
      leaseId: s.leases.id,
      tenantId: s.leases.tenantId,
      leaseStart: s.leases.startDate,
      definition: s.leases.turnoverDefinition,
      reconciliation: s.leases.reconciliation,
      recordsAccess: s.leases.recordsAccess,
      isFranchise: s.leases.isFranchise,
      franchisor: s.leases.franchisor,
      royaltyRate: s.leases.royaltyRate,
      adFundRate: s.leases.adFundRate,
      contractNo: s.leases.contractNo,
      brand: s.brands.name,
      category: s.categories.name,
      categoryCode: s.categories.code,
      legalName: s.tenants.legalName,
      taxNo: s.tenants.taxNo,
    })
    .from(s.leases)
    .innerJoin(s.units, eq(s.units.id, s.leases.unitId))
    .innerJoin(s.brands, eq(s.brands.id, s.leases.brandId))
    .innerJoin(s.categories, eq(s.categories.id, s.brands.categoryId))
    .innerJoin(s.tenants, eq(s.tenants.id, s.leases.tenantId))
    .where(eq(s.leases.unitId, unitId))
    .orderBy(desc(s.leases.startDate))
    .limit(1);
  if (!row) return null;
  const terms = await db.select().from(s.leaseTerms).where(eq(s.leaseTerms.leaseId, row.leaseId)).orderBy(asc(s.leaseTerms.validFrom));
  return {
    ...row,
    termsFor: (month: string) => {
      const t = [...terms].reverse().find((x) => x.validFrom <= month && (!x.validTo || x.validTo >= month)) ?? terms[0];
      return t ? { minRent: t.minRentMonthly, tiers: t.tiers } : { minRent: 0, tiers: [{ from: 0, rate: 0 }] };
    },
  };
}

export async function loadReconciliation(db: AnyDb, unitId: number, opts: { from: string; to: string; lastDataDate: string; basis?: Basis }) {
  const unit = await loadUnitInfo(db, unitId);
  if (!unit) return null;
  const months = eachMonth(opts.from, opts.to);
  const end = monthEnd(opts.to) < opts.lastDataDate ? monthEnd(opts.to) : opts.lastDataDate;

  const decl = await db
    .select()
    .from(s.declarations)
    .where(and(eq(s.declarations.unitId, unitId), eq(s.declarations.isCurrent, true), eq(s.declarations.periodType, "aylik"), gte(s.declarations.periodStart, opts.from), lte(s.declarations.periodStart, opts.to)));
  const declared = new Map<string, MonthDeclared>(decl.map((d) => [d.periodStart, { net: d.net, refunds: d.refunds, discounts: d.discounts, vat: d.vat, cash: d.cash, card: d.card, other: d.other }]));
  const vatNet = decl.reduce((a, d) => a + d.net, 0);
  const vatRate = vatNet > 0 ? decl.reduce((a, d) => a + d.vat, 0) / vatNet : 0.2;

  const zRows = await db
    .select({
      date: s.evidence.businessDate,
      net: sql<number>`sum(${s.evidence.netTotal})::float8`,
      card: sql<number>`sum(${s.evidence.cardTotal})::float8`,
      cash: sql<number>`sum(${s.evidence.cashTotal})::float8`,
      other: sql<number>`sum(coalesce(${s.evidence.otherTotal}, 0))::float8`,
    })
    .from(s.evidence)
    .where(and(eq(s.evidence.unitId, unitId), eq(s.evidence.kind, "z_raporu"), gte(s.evidence.businessDate, opts.from), lte(s.evidence.businessDate, end)))
    .groupBy(s.evidence.businessDate)
    .orderBy(s.evidence.businessDate);
  const zDays: ZDay[] = zRows.filter((r) => r.date).map((r) => ({ date: r.date!, card: r.card ?? 0, cash: r.cash ?? 0, other: r.other ?? 0 }));

  const closures = await db.select().from(s.unitClosures).where(eq(s.unitClosures.unitId, unitId));
  const z = new Map<string, MonthZ>();
  for (const m of months) {
    const mEnd = monthEnd(m) < end ? monthEnd(m) : end;
    if (m > end) continue;
    const openDays = eachDay(m, mEnd).filter((d) => d >= unit.leaseStart && !closures.some((c) => c.startDate <= d && d <= c.endDate)).length;
    const rows = zRows.filter((r) => r.date && r.date >= m && r.date <= mEnd);
    if (!rows.length) continue;
    z.set(m, {
      net: rows.reduce((a, r) => a + (r.net ?? 0), 0),
      card: rows.reduce((a, r) => a + (r.card ?? 0), 0),
      cash: rows.reduce((a, r) => a + (r.cash ?? 0), 0),
      other: rows.reduce((a, r) => a + (r.other ?? 0), 0),
      days: rows.length,
      openDays,
    });
  }

  const docRows = await db
    .select()
    .from(s.auditDocuments)
    .where(and(eq(s.auditDocuments.unitId, unitId), gte(s.auditDocuments.periodStart, opts.from), lte(s.auditDocuments.periodStart, opts.to)))
    .orderBy(asc(s.auditDocuments.periodStart), asc(s.auditDocuments.id));
  const docs: AuditDoc[] = docRows.map((d) => ({ id: d.id, kind: d.kind as DocKind, month: `${d.periodStart.slice(0, 7)}-01`, amount: d.amount, rate: d.rate, vatIncluded: d.vatIncluded, outsideOkc: d.outsideOkc, counterparty: d.counterparty }));

  const lineRows = await db
    .select()
    .from(s.bankLines)
    .where(and(eq(s.bankLines.unitId, unitId), gte(s.bankLines.txnDate, opts.from), lte(s.bankLines.txnDate, end)))
    .orderBy(asc(s.bankLines.txnDate));
  const lines: BankLine[] = lineRows.map((l) => ({ txnDate: l.txnDate, valueDate: l.valueDate, kind: l.kind as BankLine["kind"], amount: l.amount, commission: l.commission, terminalId: l.terminalId, merchantTaxNo: l.merchantTaxNo, description: l.description }));
  const pos = reconcilePos(lines, zDays, { ownTaxNo: unit.taxNo });
  const cash = reconcileCash(lines, zDays);
  const bank = new Map<string, MonthBank>();
  const bump = (m: string, k: keyof MonthBank, v: number) => {
    const b = bank.get(m) ?? { posOver: 0, cashExcess: 0, foreignPos: 0 };
    b[k] += v;
    bank.set(m, b);
  };
  const hasZ = zDays.length > 0;
  if (hasZ) for (const m of pos.months) if (m.over > 0) bump(m.month, "posOver", m.over);
  if (hasZ) for (const m of cash.excess) bump(m.month, "cashExcess", m.deposits - m.zCash);
  const own = unit.taxNo.replace(/\D/g, "");
  for (const l of lines) if (l.kind === "pos" && l.merchantTaxNo && l.merchantTaxNo !== own) bump(`${l.txnDate.slice(0, 7)}-01`, "foreignPos", l.amount + l.commission);
  const structuring = new Map<string, number>();
  for (const d of cash.structuring) structuring.set(`${d.date.slice(0, 7)}-01`, (structuring.get(`${d.date.slice(0, 7)}-01`) ?? 0) + 1);

  const receiptFlags = new Map<string, string[]>();
  const receiptDocs = docRows.filter((d) => d.kind === "fis_dokumu");
  for (const d of receiptDocs) {
    const a = d.details?.analysis as ReceiptAnalysis | undefined;
    if (a?.flags?.length) receiptFlags.set(`${d.periodStart.slice(0, 7)}-01`, a.flags);
  }

  const result = recalculate({ months: months.filter((m) => m <= end), declared, z, docs, bank, receiptFlags, structuring, vatRate, definition: unit.definition, termsFor: unit.termsFor, basis: opts.basis });
  return { unit, months, vatRate, docs: docRows, lines: lineRows, pos, cash, receiptDocs, result };
}

/** Kesin bulgular R33'e, güçlü bulgular R34'e gider (zayıf bulgular yalnız mutabakat ekranında kalır). */
export async function reconciliationFindings(db: AnyDb, mallIds: number[], opts: { from: string; to: string; lastDataDate: string }) {
  const units = new Set<number>();
  if (!mallIds.length) return new Map<number, Map<string, { ruleCode: string; severity: number; gapAmount: number | null; message: string; details: Record<string, unknown> }[]>>();
  const d = await db.selectDistinct({ unitId: s.auditDocuments.unitId }).from(s.auditDocuments).where(inArray(s.auditDocuments.mallId, mallIds));
  const b = await db.selectDistinct({ unitId: s.bankLines.unitId }).from(s.bankLines).where(inArray(s.bankLines.mallId, mallIds));
  for (const r of [...d, ...b]) units.add(r.unitId);
  const out = new Map<number, Map<string, { ruleCode: string; severity: number; gapAmount: number | null; message: string; details: Record<string, unknown> }[]>>();
  for (const unitId of units) {
    const rec = await loadReconciliation(db, unitId, { from: opts.from, to: opts.to, lastDataDate: opts.lastDataDate });
    if (!rec) continue;
    for (const m of rec.result.months) {
      for (const f of m.findings) {
        if (f.certainty === "zayif") continue;
        const byMonth = out.get(unitId) ?? new Map();
        const list = byMonth.get(m.month) ?? [];
        list.push({
          ruleCode: f.certainty === "kesin" ? "R33" : "R34",
          severity: f.certainty === "kesin" ? 1 : 0.7,
          gapAmount: f.gap > 0 ? f.gap : null,
          message: `${f.code} · ${f.title}: ${f.message}`,
          details: { kaynak: "mutabakat", kod: f.code, fark: f.gap },
        });
        byMonth.set(m.month, list);
        out.set(unitId, byMonth);
      }
    }
  }
  return out;
}
