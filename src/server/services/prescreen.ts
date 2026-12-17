import "server-only";
import { sql } from "drizzle-orm";
import type { Tx } from "@/db/scoped";
import { runAnalysis } from "@/domain/analytics/run";
import { prescreenInput, prescreenRange, summarizePrescreen } from "@/domain/prescreen";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import { rows } from "@/server/queries/common";
import { loadAnalysisInput, type AnyDb } from "./analysis";

/**
 * Ön taramayı bellekte çalıştırır (analiz sürümü kaydetmez, bulgu yazmaz): son tamamlanan aydan geriye 24 ay, yalnız
 * sözleşme ve aylık/dönem beyanı. Kullanıcının veri kapsamındaki (RLS) işlem içinde çağrılır.
 */
export async function runPrescreen(tx: Tx, p: { orgId: number; mallIds: number[]; today?: string }) {
  const today = p.today ?? todayIstanbul();
  const { fromMonth, toMonth } = prescreenRange(`${addMonths(today, -1).slice(0, 7)}-01`);
  const input = await loadAnalysisInput(tx as unknown as AnyDb, p.orgId, { fromMonth, toMonth, lastDataDate: addDays(today, -1) });
  const pre = prescreenInput(input);
  const out = runAnalysis(pre);
  const { summary, stores } = summarizePrescreen(pre, out, p.mallIds);
  const names = await rows<{ kind: "m" | "t" | "c"; id: string; name: string }>(
    tx,
    sql`select 'm' as kind, id::text, name from malls where org_id = ${p.orgId}
        union all select 't', id::text, legal_name from tenants where org_id = ${p.orgId}
        union all select 'c', code, name from categories`,
  );
  const name = (kind: string, id: string | number) => names.find((n) => n.kind === kind && n.id === String(id))?.name ?? String(id);
  return {
    summary,
    malls: p.mallIds.map((id) => name("m", id)),
    stores: stores.map((s) => ({ ...s, mall: name("m", s.mallId), tenant: name("t", s.tenantId), category: name("c", s.categoryCode) })),
  };
}
export type PrescreenReport = Awaited<ReturnType<typeof runPrescreen>>;
