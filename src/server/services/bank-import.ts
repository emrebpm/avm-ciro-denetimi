import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { auditDocuments, bankLines, devices, leases, tenants, units } from "@/db/schema";
import { withScope, type Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { parseBankFile, statementSummary } from "@/domain/reconciliation/bank";
import { deviceKey } from "@/domain/import/evidence";
import { audit } from "@/server/audit";
import type { AnyDb } from "./analysis";
import { loadFieldContext } from "./field";

/** Kullanıcıya gösterilecek ekstre hatası (dosya okunamadı, sözleşme bulunamadı vb.). */
export class BankImportError extends Error {}

/** Bankaların bir kısmı Windows-1254 (Türkçe) kodlamasıyla verir: bozuk karakter varsa latin1 olarak okunur. */
export function decodeStatement(buf: Buffer): string {
  const utf8 = buf.toString("utf8");
  return utf8.includes("\uFFFD") ? buf.toString("latin1") : utf8;
}

export const BANK_FILE_RE = /\.(csv|txt|sta|mt940|940)$/i;

export type StoredStatement = {
  lines: number; from: string; to: string; format: "MT940" | "CSV"; skipped: number; duplicate: boolean; unitCode: string; documentId: number | null;
  /** Okunan hareketlerin alacak, borç ve net toplamı; hesap izleri (önizlemede gösterilir). */
  summary: ReturnType<typeof statementSummary>;
  errors: string[];
};

/**
 * Banka ekstresini bir mağazanın sözleşmesine kaydeder: hareketler bank_lines'a, dosya audit_documents'a.
 * Aynı dosya (SHA-256) aynı sözleşmeye ikinci kez yazılmaz. Ekstrenin tarihleri tek bir sözleşmeye düşmelidir.
 */
export async function storeBankStatement(
  tx: Tx,
  user: AuthUser,
  p: { unitId: number; leaseId?: number; content: string; fileName: string; bank: string | null; source?: string },
): Promise<StoredStatement> {
  const hash = createHash("sha256").update(p.content.replace(/\r\n/g, "\n").trim()).digest("hex");
  const parsed = parseBankFile(p.content, { valueLagDays: 1 });
  if (!parsed.lines.length) throw new BankImportError(parsed.errors[0] ?? "Dosyada okunabilir hareket bulunamadı");
  const dates = parsed.lines.map((l) => l.txnDate).sort();
  const from = dates[0];
  const to = dates[dates.length - 1];
  const ctx = await loadFieldContext(tx as unknown as AnyDb, p.unitId, { from, to, leaseId: p.leaseId });
  if (!ctx) throw new BankImportError("Ekstrenin tarihleri mağazanın tek bir sözleşmesine düşmüyor; dosyayı sözleşme dönemine göre bölün.");
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`banka_ekstresi:${ctx.leaseId}:${hash}`}))`);
  const base = { from, to, format: parsed.format, skipped: parsed.errorCount, unitCode: ctx.unitCode, summary: statementSummary(parsed.lines) };
  const [duplicate] = await tx
    .select({ id: auditDocuments.id })
    .from(auditDocuments)
    .where(and(eq(auditDocuments.leaseId, ctx.leaseId), eq(auditDocuments.kind, "banka_ekstresi"), sql`${auditDocuments.details}->>'sha256' = ${hash}`))
    .limit(1);
  if (duplicate) return { ...base, lines: 0, duplicate: true, documentId: duplicate.id, errors: [] };
  const [doc] = await tx
    .insert(auditDocuments)
    .values({
      mallId: ctx.mallId,
      tenantId: ctx.tenantId,
      unitId: p.unitId,
      leaseId: ctx.leaseId,
      kind: "banka_ekstresi",
      periodStart: from,
      periodEnd: to,
      amount: Math.round(parsed.lines.reduce((a, l) => a + l.amount, 0) * 100) / 100,
      fileName: p.fileName.slice(0, 200),
      details: { format: parsed.format, satir: parsed.lines.length, hataliSatir: parsed.errorCount, hatalar: parsed.errors.slice(0, 20), banka: p.bank, sha256: hash, ozet: base.summary },
      createdBy: user.id,
    })
    .returning({ id: auditDocuments.id });
  const rowsToInsert = parsed.lines.map((l) => ({
    mallId: ctx.mallId,
    tenantId: ctx.tenantId,
    unitId: p.unitId,
    documentId: doc.id,
    bank: p.bank,
    txnDate: l.txnDate,
    valueDate: l.valueDate,
    kind: l.kind,
    amount: l.amount,
    commission: l.commission,
    terminalId: l.terminalId,
    merchantTaxNo: l.merchantTaxNo,
    description: l.description.slice(0, 500),
    transactionRef: l.transactionRef ?? null,
    accountRef: l.accountRef ?? null,
  }));
  for (let i = 0; i < rowsToInsert.length; i += 1000) await tx.insert(bankLines).values(rowsToInsert.slice(i, i + 1000));
  await audit(tx, user, {
    action: "mutabakat.banka_ekstresi",
    entity: "audit_documents",
    entityId: doc.id,
    mallId: ctx.mallId,
    after: { birim: ctx.unitCode, dosya: p.fileName, satir: rowsToInsert.length, bicim: parsed.format, ...(p.source ? { kaynak: p.source } : {}) },
  });
  return { ...base, lines: rowsToInsert.length, duplicate: false, documentId: doc.id, errors: parsed.errors.slice(0, 5) };
}

export type UnitMatch = { unitId: number; how: "secim" | "terminal" | "vkn" | "dosya_adi" };

const up = deviceKey;

/**
 * Ekstrenin hangi mağazaya ait olduğunu bulur: önce POS hareketlerindeki terminal numarası (kayıtlı banka POS'u),
 * sonra üye iş yeri VKN'si (o dönemde tek sözleşmesi olan kiracı), en son dosya adındaki birim kodu ("L-112 Kasım.sta").
 */
export async function detectStatementUnit(tx: Tx, mallIds: number[], content: string, fileName: string): Promise<UnitMatch | null> {
  const parsed = parseBankFile(content, { valueLagDays: 1 });
  const dates = parsed.lines.map((l) => l.txnDate).sort();
  const terminals = [...new Set(parsed.lines.map((l) => l.terminalId).filter((x): x is string => !!x).map(up))];
  if (terminals.length) {
    const list = await tx.select({ unitId: devices.unitId, terminalId: devices.terminalId }).from(devices).where(and(eq(devices.kind, "banka_pos"), inArray(devices.mallId, mallIds)));
    const hits = new Set(list.filter((d) => d.terminalId && terminals.includes(up(d.terminalId))).map((d) => d.unitId));
    if (hits.size === 1) return { unitId: [...hits][0], how: "terminal" };
  }
  const taxNos = [...new Set(parsed.lines.map((l) => l.merchantTaxNo).filter((x): x is string => !!x))];
  if (taxNos.length && dates.length) {
    const hits = await tx
      .selectDistinct({ unitId: leases.unitId })
      .from(leases)
      .innerJoin(tenants, eq(tenants.id, leases.tenantId))
      .where(and(inArray(tenants.taxNo, taxNos), inArray(leases.mallId, mallIds), sql`${leases.startDate} <= ${dates[dates.length - 1]} and ${leases.endDate} >= ${dates[0]}`));
    if (hits.length === 1) return { unitId: hits[0].unitId, how: "vkn" };
  }
  const tokens = [...new Set(fileName.replace(BANK_FILE_RE, "").split(/[\s_.,()+]+/).map(up).filter((t) => t.length >= 2))];
  if (tokens.length) {
    const list = await tx.select({ id: units.id, code: units.code }).from(units).where(inArray(units.mallId, mallIds));
    const hits = list.filter((u) => tokens.includes(up(u.code)));
    if (hits.length === 1) return { unitId: hits[0].id, how: "dosya_adi" };
  }
  return null;
}

export type BankFileResult = {
  fileName: string;
  ok: boolean;
  error?: string;
  unitCode?: string;
  brand?: string | null;
  how?: UnitMatch["how"];
  format?: "MT940" | "CSV";
  lines?: number;
  from?: string;
  to?: string;
  skipped?: number;
  duplicate?: boolean;
  /** Önizleme: okunan hareketlerin net toplamı ve okunamayan satırların ilk hataları. */
  net?: number;
  errors?: string[];
};
export type BankImportReport = { mode: "kontrol" | "aktar"; files: BankFileResult[]; saved: number };

class DryRun extends Error {
  constructor(public report: BankImportReport) {
    super("kontrol");
  }
}

/**
 * Birden çok ekstreyi tek seferde yükler. Mağaza seçilmediyse her dosya için ayrı bulunur. Her dosya kendi
 * kayıt noktasında yazılır: biri hata verirse diğerleri etkilenmez. `kontrol` aynı işlemi çalıştırıp geri alır.
 */
export async function runBankImport(
  user: AuthUser,
  files: { name: string; content: string }[],
  opts: { mode: "kontrol" | "aktar"; unitId: number | null; bank: string | null },
): Promise<BankImportReport> {
  const report: BankImportReport = { mode: opts.mode, files: [], saved: 0 };
  try {
    await withScope(user.scope, async (tx) => {
      for (const f of files) {
        const res: BankFileResult = { fileName: f.name, ok: false };
        report.files.push(res);
        try {
          const match: UnitMatch | null = opts.unitId ? { unitId: opts.unitId, how: "secim" } : await detectStatementUnit(tx, user.scope.mallIds, f.content, f.name);
          if (!match) throw new BankImportError("Mağaza bulunamadı: dosyada kayıtlı POS terminali ya da kiracı VKN'si yok. Mağazayı seçin ya da dosya adına birim kodunu yazın.");
          res.how = match.how;
          const out = await tx.transaction((sp) => storeBankStatement(sp, user, { unitId: match.unitId, content: f.content, fileName: f.name, bank: opts.bank, source: "toplu" }));
          const [u] = await tx
            .select({ brand: sql<string | null>`(select b.name from leases l join brands b on b.id = l.brand_id where l.unit_id = ${match.unitId} and l.start_date <= ${out.to} and l.end_date >= ${out.from} order by l.start_date desc limit 1)` })
            .from(units)
            .where(eq(units.id, match.unitId));
          Object.assign(res, { ok: true, unitCode: out.unitCode, brand: u?.brand ?? null, format: out.format, lines: out.lines, from: out.from, to: out.to, skipped: out.skipped, duplicate: out.duplicate, net: out.summary.net, errors: out.errors });
          if (!out.duplicate) report.saved++;
        } catch (e) {
          if (!(e instanceof BankImportError)) throw e;
          res.error = e.message;
        }
      }
      if (opts.mode === "kontrol") throw new DryRun(report);
    });
  } catch (e) {
    if (e instanceof DryRun) return e.report;
    throw e;
  }
  return report;
}
