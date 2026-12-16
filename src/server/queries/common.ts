import "server-only";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { analysisRuns } from "@/db/schema";
import type { Tx } from "@/db/scoped";

export type RunRef = { id: number; toMonth: string; fromMonth: string; finishedAt: Date | null; stats: Record<string, unknown>; modelVersion: string };

/** Organizasyonun en son tamamlanan analiz çalıştırması. */
export async function latestRun(tx: Tx, orgId: number): Promise<RunRef | null> {
  const [r] = await tx
    .select({ id: analysisRuns.id, toMonth: analysisRuns.toMonth, fromMonth: analysisRuns.fromMonth, finishedAt: analysisRuns.finishedAt, stats: analysisRuns.stats, modelVersion: analysisRuns.modelVersion })
    .from(analysisRuns)
    .where(and(eq(analysisRuns.orgId, orgId), eq(analysisRuns.status, "tamamlandi")))
    .orderBy(desc(analysisRuns.id))
    .limit(1);
  return r ?? null;
}

/** "t.mall_id = any(...)" parçası (RLS'e ek olarak ekrandaki AVM seçimini uygular). */
export function mallIn(column: SQL | string, ids: number[]): SQL {
  const col = typeof column === "string" ? sql.raw(column) : column;
  return sql`${col} = any(${sql.raw(`array[${ids.map((i) => Number(i)).join(",") || "0"}]::int[]`)})`;
}

export { inArray };

export type Row = Record<string, unknown>;

export async function rows<T>(tx: Tx, query: SQL): Promise<T[]> {
  return (await tx.execute(query)) as unknown as T[];
}

export async function one<T>(tx: Tx, query: SQL): Promise<T | null> {
  const r = await rows<T>(tx, query);
  return r[0] ?? null;
}

const TR_FROM = "ÇçĞğİIıÖöŞşÜüÂâÎîÛû";
const TR_TO = "ccggiiioossuuaaiiuu";

/** Türkçe harf ve aksan duyarsız biçim: "IŞIK", "ışık", "isik" aynı sonucu verir. */
export function trFold(s: string): string {
  let out = "";
  for (const ch of s) {
    const i = TR_FROM.indexOf(ch);
    out += i >= 0 ? TR_TO[i] : ch;
  }
  return out.toLowerCase();
}

/**
 * Arama koşulu: sütunlardan biri aranan metni içerir (Türkçe harf ve aksan duyarsız).
 * % ve _ karakterleri joker değil, düz metin olarak aranır.
 */
export function searchAny(columns: (SQL | string)[], q: string): SQL {
  const term = `%${trFold(q.trim()).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const parts = columns.map((c) => {
    const col = typeof c === "string" ? sql.raw(c) : c;
    return sql`lower(translate(${col}, ${TR_FROM}, ${TR_TO})) like ${term}`;
  });
  return sql`(${sql.join(parts, sql` or `)})`;
}
