import "server-only";
import { sql } from "drizzle-orm";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import type { ControlSignal } from "@/domain/signals/types";
import { latestRun, mallIn, rows } from "@/server/queries/common";
import type { SignalProvider } from "./index";

const RULE_NAMES = new Map(RULE_CATALOG.map((r) => [r.code, r.name]));

/** İstatistik, saha ve mutabakat modüllerinin risk skoruna giren bulguları kendi kaynak ve ayrıntı sayfasıyla görünür. */
const MODULE_OF: Record<string, { source: ControlSignal["source"]; href: (unitId: number, month: string) => string }> = {
  R30: { source: "istatistik", href: (u) => `/istatistik/${u}` },
  R31: { source: "saha", href: (u) => `/saha-testleri?birim=${u}` },
  R32: { source: "saha", href: (u) => `/saha-testleri?birim=${u}` },
  R33: { source: "mutabakat", href: (u, m) => `/mutabakat/${u}?ay=${m}` },
  R34: { source: "mutabakat", href: (u, m) => `/mutabakat/${u}?ay=${m}` },
};

/**
 * Kural motoru: son analiz çalıştırmasının bastırılmamış bulguları. R30 ve sonrası kodlar da buradan gelir.
 * Aynı mağazada bulgunun ayını (±2 ay) kapsayan bir vaka varsa sinyal vakaya bağlanır; açık vakada öneri vakanın
 * sürdürülmesidir. Karar yalnız vakanın kendi ayları (month–month_to) için sayılır: Temmuz kararı Haziran ve
 * Ağustos bulgularını açık riskten düşürmez.
 *
 * Kira etkisi aynı ayın risk skorundan gelir: analiz o mağaza-ay için ciro farkını ve sözleşmeye göre kira kaybını
 * hesaplamıştır; bulgunun farkı bu oranla kiraya çevrilir ve ayın tahminini aşmaz. Böylece karne, AI özeti ve
 * genel bakıştaki kira hunisi aynı hesaptan beslenir (omnikanal sağlayıcısı kendi kira hesabını verir).
 */
export const findingsProvider: SignalProvider = async (
  tx,
  { orgId, mallIds, from, to },
) => {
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
    rent_rate: number | null;
    capped_gap: number | null;
    message: string;
    case_id: number | null;
    case_status: string | null;
    decision: string | null;
    covers: boolean | null;
  }>(
    tx,
    sql`select f.mall_id, f.tenant_id, f.unit_id, f.lease_id, f.month::text, f.rule_code, f.certainty::text, f.severity, f.gap_amount::float8, f.message,
               case when rs.est_turnover_gap > 0 then (rs.est_rent_loss / rs.est_turnover_gap)::float8 end as rent_rate,
               case when f.gap_amount > 0 then least(f.gap_amount, rs.est_turnover_gap)::float8 end as capped_gap,
               c.id as case_id, c.status::text as case_status, c.decision::text as decision, c.covers
        from findings f
        left join lateral (
          select id, status, decision, f.month between c.month and coalesce(c.month_to, c.month) as covers from cases c
          where c.unit_id = f.unit_id and f.month between (c.month - interval '2 months')::date and (coalesce(c.month_to, c.month) + interval '2 months')::date
          order by (f.month between c.month and coalesce(c.month_to, c.month)) desc, abs(c.month - f.month), c.id desc limit 1
        ) c on true
        left join risk_scores rs on rs.run_id = f.run_id and rs.unit_id = f.unit_id and rs.month = f.month
        where f.run_id = ${run.id} and not f.suppressed and ${mallIn("f.mall_id", mallIds)} and f.month between ${from} and ${to}
          and f.rule_code <> 'R50'`, // R50 omnikanal sağlayıcısından (OMN-1) güncel veriyle gelir; karnede iki kez sayılmaz
  );
  return list.map((f): ControlSignal => {
    // Kapanmış ama bu ayı kapsamayan vaka bulguyu kapatmaz; bulgu açık risk olarak kalır, vakaya bağlanmaz.
    if (f.case_status === "kapandi" && !f.covers) f.case_id = null;
    const closed = f.case_id != null && f.case_status === "kapandi";
    const verified = closed && f.decision !== "dogrulanmadi";
    return {
      source: MODULE_OF[f.rule_code]?.source ?? "kural",
      code: f.rule_code,
      title: RULE_NAMES.get(f.rule_code) ?? f.rule_code,
      mallId: f.mall_id,
      tenantId: f.tenant_id,
      unitId: f.unit_id,
      leaseId: f.lease_id,
      periodStart: f.month,
      periodEnd: f.month,
      certainty: f.certainty,
      // Karara bağlanmış bulgu artık açık risk değildir; doğrulanan fark tahakkuk ve tahsilat takibine geçer.
      severity: closed ? f.severity * 0.25 : f.severity,
      turnoverEffect: closed ? null : f.gap_amount,
      rentEffect: !closed && f.rent_rate != null && f.capped_gap != null && f.capped_gap > 0 ? Math.round(f.capped_gap * f.rent_rate) : null,
      message: f.case_id
        ? `${f.message} (Vaka #${f.case_id}${closed ? `: ${verified ? "fark doğrulandı" : "fark doğrulanmadı"}` : " sürüyor"})`
        : f.message,
      href: f.case_id
        ? `/vakalar/${f.case_id}`
        : (MODULE_OF[f.rule_code]?.href(f.unit_id, f.month) ?? `/magazalar/${f.unit_id}?ay=${f.month}`),
      action: closed ? "izle" : undefined,
    };
  });
};
