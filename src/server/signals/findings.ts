import "server-only";
import { sql } from "drizzle-orm";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import type { ControlSignal } from "@/domain/signals/types";
import { latestRun, mallIn, rows } from "@/server/queries/common";
import type { SignalProvider } from "./index";

const RULE_NAMES = new Map(RULE_CATALOG.map((r) => [r.code, r.name]));

/** Kural motoru: son analiz çalıştırmasının bastırılmamış bulguları. R30 ve sonrası kodlar da buradan gelir. */
export const findingsProvider: SignalProvider = async (tx, { orgId, mallIds, from, to }) => {
  const run = await latestRun(tx, orgId);
  if (!run) return [];
  const list = await rows<{
    mall_id: number;
    tenant_id: number;
    unit_id: number;
    lease_id: number;
    month: string;
    rule_code: string;
    certainty: ControlSignal["certainty"];
    severity: number;
    gap_amount: number | null;
    message: string;
  }>(
    tx,
    sql`select mall_id, tenant_id, unit_id, lease_id, month::text, rule_code, certainty::text, severity, gap_amount::float8, message
        from findings
        where run_id = ${run.id} and not suppressed and ${mallIn("mall_id", mallIds)} and month between ${from} and ${to}`,
  );
  return list.map((f) => ({
    source: "kural",
    code: f.rule_code,
    title: RULE_NAMES.get(f.rule_code) ?? f.rule_code,
    mallId: f.mall_id,
    tenantId: f.tenant_id,
    unitId: f.unit_id,
    leaseId: f.lease_id,
    periodStart: f.month,
    periodEnd: f.month,
    certainty: f.certainty,
    severity: f.severity,
    turnoverEffect: f.gap_amount,
    rentEffect: null,
    message: f.message,
    href: `/magazalar/${f.unit_id}?ay=${f.month}`,
  }));
};
