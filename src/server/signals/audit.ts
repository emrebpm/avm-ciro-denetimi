import "server-only";
import { sql } from "drizzle-orm";
import { STAT_TESTS, type StatTestCode } from "@/domain/stat-tests/types";
import type { ControlSignal } from "@/domain/signals/types";
import type { FieldFindingJson } from "@/db/schema";
import { latestRun, mallIn, rows } from "@/server/queries/common";
import type { SignalProvider } from "./index";

/**
 * İstatistiksel testler: son analiz çalıştırmasında "şüpheli" ya da "izle" çıkan testler.
 * Regresyon testi R30 kuralıyla bulgu olarak da yazıldığı için burada yalnız diğer testler gelir.
 */
export const statTestsProvider: SignalProvider = async (tx, { orgId, mallIds, from, to }) => {
  const run = await latestRun(tx, orgId);
  if (!run) return [];
  const list = await rows<{
    mall_id: number;
    tenant_id: number;
    unit_id: number;
    lease_id: number;
    test_code: StatTestCode;
    period_start: string;
    period_end: string;
    status: "izle" | "supheli";
    score: number;
    message: string;
  }>(
    tx,
    sql`select mall_id, tenant_id, unit_id, lease_id, test_code, period_start::text, period_end::text, status, score, message
        from test_results
        where run_id = ${run.id} and status in ('izle', 'supheli') and test_code <> 'regresyon'
          and ${mallIn("mall_id", mallIds)} and period_end >= ${from} and period_start <= ${to}`,
  );
  return list.map((t) => ({
    source: "istatistik",
    code: `IST-${t.test_code}`,
    title: STAT_TESTS[t.test_code]?.label ?? t.test_code,
    mallId: t.mall_id,
    tenantId: t.tenant_id,
    unitId: t.unit_id,
    leaseId: t.lease_id,
    periodStart: t.period_start,
    periodEnd: t.period_end,
    certainty: t.status === "supheli" ? "guclu" : "zayif",
    severity: Math.max(0.1, Math.min(1, t.score)),
    turnoverEffect: null,
    rentEffect: null,
    message: t.message,
    href: `/istatistik/${t.unit_id}`,
    action: t.status === "supheli" ? "belge_iste" : "izle",
  }));
};

/**
 * Saha: gizli müşteri ziyaretlerinin kesin olmayan bulguları ve kiracı görüşmesi bulguları.
 * Gizli müşterinin kesin bulguları R31 kuralıyla bulgu tablosundan gelir; burada tekrarlanmaz.
 */
export const fieldProvider: SignalProvider = async (tx, { mallIds, from, to }) => {
  type R = { mall_id: number; tenant_id: number; unit_id: number; lease_id: number; day: string; findings: FieldFindingJson; kind: "ziyaret" | "gorusme"; id: number };
  const list = await rows<R>(
    tx,
    sql`select mall_id, tenant_id, unit_id, lease_id, visit_date::text as day, findings, 'ziyaret' as kind, id
          from field_visits where ${mallIn("mall_id", mallIds)} and visit_date between ${from}::date and (${to}::date + interval '1 month' - interval '1 day')
        union all
        select mall_id, tenant_id, unit_id, lease_id, interview_date::text, findings, 'gorusme', id
          from tenant_interviews where ${mallIn("mall_id", mallIds)} and interview_date between ${from}::date and (${to}::date + interval '1 month' - interval '1 day')`,
  );
  const out: ControlSignal[] = [];
  for (const r of list) {
    for (const f of r.findings ?? []) {
      if (r.kind === "ziyaret" && f.certainty === "kesin") continue;
      out.push({
        source: "saha",
        code: f.code,
        title: f.title,
        mallId: r.mall_id,
        tenantId: r.tenant_id,
        unitId: r.unit_id,
        leaseId: r.lease_id,
        periodStart: r.day,
        periodEnd: r.day,
        certainty: f.certainty,
        severity: f.severity,
        turnoverEffect: f.gap ?? null,
        rentEffect: null,
        message: `${r.kind === "ziyaret" ? "Gizli müşteri" : "Kiracı görüşmesi"}: ${f.message}`,
        href: `/saha-testleri/${r.kind}/${r.id}`,
        action: f.certainty === "kesin" ? "tam_denetim" : f.certainty === "guclu" ? "belge_iste" : "izle",
      });
    }
  }
  return out;
};
