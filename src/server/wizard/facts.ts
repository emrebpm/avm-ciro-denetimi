import "server-only";
import { cache } from "react";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { describePenalty, termsOf } from "@/domain/penalty";
import { SIGNAL_SOURCE_LABELS, type SignalSource } from "@/domain/signals/types";
import type { Grade } from "@/domain/scorecard";
import type { PortfolioFacts, StoreDossier, StoreLine } from "@/domain/wizard/facts";
import { getScorecard, getScorecards, type ScorecardRow } from "@/server/queries/scorecard";
import { getDashboard } from "@/server/queries/dashboard";
import { getReconciliation } from "@/server/queries/audit-tests";
import { legalCandidates } from "@/server/queries/legal";
import { latestRun, mallIn, one, rows } from "@/server/queries/common";
import { getUserMalls } from "@/server/context";

/*
 * Sihirbazın bilgi föyü: karne (tüm kontrol sinyalleri), genel bakış göstergeleri ve birkaç küçük sorgu.
 * Rakamlar ekranla aynı kaynaklardan gelir; sihirbaz yeni bir hesap yapmaz, mevcut hesapları bir araya getirir.
 */

export function toStoreLine(r: ScorecardRow): StoreLine {
  const { lease, input, card } = r;
  const rec = card.recommendations[0];
  return {
    leaseId: lease.lease_id,
    unitId: lease.unit_id,
    mallId: lease.mall_id,
    tenantId: lease.tenant_id,
    brand: lease.brand,
    tenant: lease.tenant,
    unit: lease.unit_code,
    mall: lease.mall,
    category: lease.category,
    categoryName: lease.category_name,
    netM2: lease.net_m2,
    score: card.score,
    grade: card.grade,
    risk: card.compliance.risk,
    certain: card.compliance.hasCertain,
    rentEffect: card.compliance.rentEffect,
    turnoverEffect: card.compliance.turnoverEffect,
    churn: card.churn.probability,
    turnover12: input.turnover12,
    yoy12: card.metrics.yoy12,
    yoy3: card.metrics.yoy3,
    ocr: card.metrics.ocr,
    m2Sales: card.metrics.m2Sales,
    overdue: input.overdueAmount,
    overdue30: input.overdue30Amount ?? input.overdueAmount,
    oldestOverdueDays: input.oldestOverdueDays,
    late: input.lateDeclarations,
    missing: input.missingDeclarations,
    monthsToExpiry: input.monthsToExpiry,
    action: rec?.label ?? "İzlemeye devam",
    actionKey: rec?.action ?? "izle",
    reason: rec?.reason ?? "",
    signals: card.compliance.groups.map((g) => ({
      source: g.source,
      code: g.code,
      title: g.title,
      certainty: g.certainty,
      severity: g.severity,
      months: g.months,
      rentEffect: g.rentEffect,
      turnoverEffect: g.turnoverEffect,
      action: g.action,
      message: g.message,
      href: g.href,
      lastPeriod: g.lastPeriod,
    })),
    warnings: card.warnings.map((w) => w.text),
  };
}

/** Öncelik: kesin işaret, sonra kira etkisi × risk, sonra karne puanı (düşük önce). */
export const priorityOf = (s: StoreLine) => (s.certain ? 1e12 : 0) + s.rentEffect * (0.5 + s.risk / 100) + (100 - s.score) * 100 + s.overdue30 * 0.3;

export const getPortfolioFacts = cache(async (user: AuthUser, mallIds: number[]): Promise<PortfolioFacts> => {
  const [cards, dash, malls] = await Promise.all([getScorecards(user, mallIds), getDashboard(user, mallIds), getUserMalls(user)]);
  const today = todayIstanbul();
  const month = cards.window.last;
  const stores = cards.list.map(toStoreLine).sort((a, b) => priorityOf(b) - priorityOf(a));

  const extra = await withScope(user.scope, async (tx) => {
    const run = await latestRun(tx, user.orgId);
    const months = [month, addMonths(month, -1), addMonths(month, -12)];
    const decl = await rows<{ month: string; net: number; declared: number; on_time: number }>(
      tx,
      sql`select d.period_start::text as month, coalesce(sum(d.net),0)::float8 as net, count(*)::int as declared,
                 count(*) filter (where not d.is_late)::int as on_time
          from declarations d where d.is_current and d.period_type = 'aylik' and ${mallIn("d.mall_id", mallIds)}
            and d.period_start = any(${sql.raw(`array[${months.map((m) => `'${m}'`).join(",")}]::date[]`)})
          group by d.period_start`,
    );
    const expected = await rows<{ month: string; n: number }>(
      tx,
      sql`select m::date::text as month, (select count(*)::int from leases l where ${mallIn("l.mall_id", mallIds)} and l.start_date <= (m + interval '1 month - 1 day')::date and l.end_date >= m::date) as n
          from unnest(${sql.raw(`array[${months.map((m) => `'${m}'`).join(",")}]::date[]`)}) m`,
    );
    const risk = run
      ? await rows<{ month: string; flagged: number; certain: number; loss: number }>(
          tx,
          sql`select month::text, count(*) filter (where probability >= 30)::int as flagged, count(*) filter (where has_certain)::int as certain,
                     coalesce(sum(est_rent_loss) filter (where probability >= 30), 0)::float8 as loss
              from risk_scores where run_id = ${run.id} and ${mallIn("mall_id", mallIds)}
                and month = any(${sql.raw(`array[${months.map((m) => `'${m}'`).join(",")}]::date[]`)})
              group by month`,
        )
      : [];
    const contracts = await one<{ total: number; no_penalty: number; no_protocol: number; no_records: number; expiring6: number }>(
      tx,
      sql`select count(*)::int as total, count(*) filter (where late_penalty_method = 'yok')::int as no_penalty,
                 count(*) filter (where not document_protocol)::int as no_protocol, count(*) filter (where not records_access)::int as no_records,
                 count(*) filter (where end_date <= ${addMonths(today, 6)})::int as expiring6
          from leases where ${mallIn("mall_id", mallIds)} and start_date <= ${today} and end_date >= ${today}`,
    );
    const foot = await one<{ d: string | null }>(tx, sql`select (max(hour_start) at time zone 'Europe/Istanbul')::date::text as d from footfall_hourly where ${mallIn("mall_id", mallIds)}`);
    const idx = await one<{ d: string | null }>(tx, sql`select max(period)::text as d from external_series`);
    const req = await one<{ open: number; overdue: number }>(
      tx,
      sql`select count(*) filter (where status in ('beklemede', 'kismen'))::int as open,
                 count(*) filter (where status in ('beklemede', 'kismen') and due_date < ${today})::int as overdue
          from document_requests where ${mallIn("mall_id", mallIds)}`,
    );
    const legal = await one<{ n: number }>(tx, sql`select count(*)::int as n from legal_files where ${mallIn("mall_id", mallIds)} and status not in ('kapandi', 'odendi')`);
    return { run, months, decl, expected, risk, contracts, foot: foot?.d ?? null, idx: idx?.d ?? null, req, legal: legal?.n ?? 0 };
  });

  const grades: Record<Grade, number> = { A: 0, B: 0, C: 0, D: 0, E: 0 };
  for (const s of stores) grades[s.grade]++;
  const flagged = stores.filter((s) => s.certain || s.risk >= 30);

  const src = new Map<SignalSource, { stores: Set<number>; rentEffect: number }>();
  for (const s of stores)
    for (const g of s.signals) {
      if (g.severity < 0.3 && g.certainty !== "kesin") continue;
      const e = src.get(g.source) ?? { stores: new Set<number>(), rentEffect: 0 };
      e.stores.add(s.leaseId);
      e.rentEffect += g.rentEffect;
      src.set(g.source, e);
    }

  const cat = new Map<string, StoreLine[]>();
  for (const s of stores) cat.set(s.categoryName, [...(cat.get(s.categoryName) ?? []), s]);

  const act = new Map<string, { label: string; count: number; rentEffect: number }>();
  for (const s of stores) {
    const a = act.get(s.actionKey) ?? { label: s.action, count: 0, rentEffect: 0 };
    a.count++;
    a.rentEffect += s.rentEffect;
    act.set(s.actionKey, a);
  }

  const byMonth = (m: string) => extra.decl.find((d) => d.month === m);
  const exp = (m: string) => extra.expected.find((d) => d.month === m)?.n ?? 0;
  const rk = (m: string) => extra.risk.find((d) => d.month === m);
  const keys = ["cur", "prev", "ly"] as const;

  return {
    today,
    month,
    riskMonth: dash.run?.toMonth ?? null,
    mallNames: malls.filter((m) => mallIds.includes(m.id)).map((m) => m.name),
    hasData: stores.some((s) => s.turnover12 > 0),
    kpi: {
      monthNet: dash.kpi.monthNet,
      monthYoy: dash.kpi.monthYoy,
      declared: dash.kpi.declared,
      expected: dash.kpi.expected,
      late: dash.kpi.late,
      onTimeShare: dash.kpi.onTimeShare,
      evidenceShare: dash.kpi.evidenceShare,
      zShare: dash.kpi.evidence.zShare,
      noneUnits: dash.kpi.evidence.noneUnits,
      openCases: dash.kpi.openCases,
      flagged: dash.kpi.flagged,
      certain: dash.kpi.certain,
      flaggedRentLoss: dash.kpi.flaggedRentLoss,
      scoredUnits: dash.kpi.scoredUnits,
    },
    grades,
    stores,
    totals: {
      leases: stores.length,
      rentEffect: flagged.reduce((a, s) => a + s.rentEffect, 0),
      turnoverEffect: flagged.reduce((a, s) => a + s.turnoverEffect, 0),
      overdue: stores.reduce((a, s) => a + s.overdue, 0),
      overdue30: stores.reduce((a, s) => a + (s.oldestOverdueDays > 30 ? s.overdue30 : 0), 0),
      churnHigh: stores.filter((s) => s.churn >= 30).length,
      missingDecl: stores.reduce((a, s) => a + s.missing, 0),
      lateDecl: stores.reduce((a, s) => a + s.late, 0),
    },
    bySource: [...src.entries()].map(([source, v]) => ({ source, label: SIGNAL_SOURCE_LABELS[source], stores: v.stores.size, rentEffect: v.rentEffect })).sort((a, b) => b.stores - a.stores),
    byCategory: [...cat.entries()]
      .map(([category, list]) => ({
        category,
        stores: list.length,
        turnover12: list.reduce((a, s) => a + s.turnover12, 0),
        avgScore: Math.round(list.reduce((a, s) => a + s.score, 0) / list.length),
        flagged: list.filter((s) => s.certain || s.risk >= 30).length,
        rentEffect: list.filter((s) => s.certain || s.risk >= 30).reduce((a, s) => a + s.rentEffect, 0),
      }))
      .sort((a, b) => b.turnover12 - a.turnover12),
    zMissing: dash.zMissing,
    certainQueue: dash.certainQueue,
    monthCompare: extra.months.map((m, i) => ({
      key: keys[i],
      month: m,
      net: byMonth(m)?.net ?? 0,
      declared: byMonth(m)?.declared ?? 0,
      expected: exp(m),
      onTime: byMonth(m)?.on_time ?? 0,
      flagged: rk(m)?.flagged ?? null,
      certain: rk(m)?.certain ?? null,
      loss: rk(m)?.loss ?? null,
    })),
    actions: [...act.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.count - a.count),
    pending: dash.pending ?? { corrections: 0, drafts: 0, missingAccruals: 0 },
    contracts: {
      total: extra.contracts?.total ?? 0,
      noPenalty: extra.contracts?.no_penalty ?? 0,
      noProtocol: extra.contracts?.no_protocol ?? 0,
      noRecordsAccess: extra.contracts?.no_records ?? 0,
      expiring6: extra.contracts?.expiring6 ?? 0,
    },
    external: { lastFootfall: extra.foot, lastIndex: extra.idx },
    docRequests: { open: extra.req?.open ?? 0, overdue: extra.req?.overdue ?? 0 },
    legalOpen: extra.legal,
  };
});

/** Mağaza dosyası (derin denetim). Kullanıcının yetkisi dışındaki sözleşme için null. */
export const getStoreDossier = cache(async (user: AuthUser, leaseId: number): Promise<StoreDossier | null> => {
  const sc = await getScorecard(user, leaseId);
  if (!sc) return null;
  const line = toStoreLine(sc);
  const today = todayIstanbul();
  const [recon, extra] = await Promise.all([
    getReconciliation(user, line.unitId).catch(() => null),
    withScope(user.scope, async (tx) => {
      const head = await one<{
        contract_no: string;
        start_date: string;
        end_date: string;
        due_day: number;
        document_protocol: boolean;
        records_access: boolean;
        is_franchise: boolean;
        pen_method: string;
        pen_basis: string;
        pen_rate: number | null;
        pen_amount: number | null;
        pen_grace: number | null;
        pen_cap: number | null;
      }>(
        tx,
        sql`select contract_no, start_date::text, end_date::text, declaration_due_day as due_day, document_protocol, records_access, is_franchise,
                   late_penalty_method as pen_method, late_penalty_basis as pen_basis, late_penalty_rate::float8 as pen_rate,
                   late_penalty_amount::float8 as pen_amount, late_penalty_grace_days as pen_grace, late_penalty_cap::float8 as pen_cap
            from leases where id = ${leaseId}`,
      );
      const terms = await one<{ min_rent: number; tiers: { from: number; rate: number }[] }>(
        tx,
        sql`select min_rent_monthly::float8 as min_rent, tiers from lease_terms where lease_id = ${leaseId} and valid_from <= ${today}
            order by valid_from desc limit 1`,
      );
      const cand = await legalCandidates(tx, [line.mallId], today, leaseId);
      const lateDetail = cand
        .filter((c) => c.kind === "beyan_ihtari")
        .flatMap((c) => c.items)
        .filter((i) => i.period)
        .map((i) => ({ month: i.period!, days: Number(/(\d+) gün/.exec(i.label)?.[1] ?? 0), penalty: i.amount }));
      const openCase = await one<{ id: number; status: string; title: string }>(
        tx,
        sql`select id, status::text, title from cases where lease_id = ${leaseId} and status <> 'kapandi' order by id desc limit 1`,
      );
      const reqs = await one<{ n: number }>(tx, sql`select count(*)::int as n from document_requests where unit_id = ${line.unitId} and status in ('beklemede', 'kismen')`);
      const legal = await one<{ n: number }>(tx, sql`select count(*)::int as n from legal_files where lease_id = ${leaseId} and status not in ('kapandi', 'odendi')`);
      const contacts = await rows<{ name: string; email: string; role: string }>(
        tx,
        sql`select name, email, role::text from users where org_id = ${user.orgId} and is_active and tenant_id = ${line.tenantId}
              and (role <> 'kiraci_magaza' or ${line.unitId} = any(coalesce(unit_ids, array[]::int[])))
            order by role, name limit 6`,
      );
      return { head, terms, lateDetail, openCase, reqs: reqs?.n ?? 0, legal: legal?.n ?? 0, contacts };
    }),
  ]);
  const h = extra.head;
  return {
    line,
    contractNo: h?.contract_no ?? "",
    startDate: h?.start_date ?? "",
    endDate: h?.end_date ?? "",
    dueDay: h?.due_day ?? 10,
    minRent: extra.terms?.min_rent ?? 0,
    tiers: extra.terms?.tiers ?? [],
    penaltyText: h ? describePenalty(termsOf(h)) : "Yok",
    documentProtocol: h?.document_protocol ?? false,
    recordsAccess: h?.records_access ?? false,
    isFranchise: h?.is_franchise ?? false,
    benchmark: sc.benchmark,
    rank: sc.rank,
    peers: sc.peers,
    monthly: sc.monthly,
    bridge: recon
      ? {
          months: recon.result.months.map((m) => ({
            month: m.month,
            declared: m.declared,
            zNet: m.zNet,
            zCoverage: m.zCoverage,
            recalculated: m.recalculated,
            gap: m.recalculated != null && m.declared != null ? m.recalculated - m.declared : null,
          })),
          ...recon.result.totals,
        }
      : null,
    lateDetail: extra.lateDetail,
    openCase: extra.openCase,
    openRequests: extra.reqs,
    legalFiles: extra.legal,
    contacts: extra.contacts,
  };
});

/** E-posta alıcı önerileri: AVM yönetimi (müşteri) kullanıcıları ve kiracı kullanıcıları. */
export async function recipientSuggestions(user: AuthUser, mallIds: number[], tenantId?: number | null) {
  return withScope(user.scope, async (tx) => {
    const mgmt = await rows<{ name: string; email: string; role: string }>(
      tx,
      sql`select name, email, role::text from users where org_id = ${user.orgId} and is_active and role in ('avm_yonetimi', 'finans', 'denetci', 'sistem_yoneticisi')
            and (mall_ids is null or cardinality(mall_ids) = 0 or mall_ids && ${sql.raw(`array[${mallIds.map(Number).join(",") || "0"}]::int[]`)})
          order by case role when 'avm_yonetimi' then 0 when 'finans' then 1 else 2 end, name limit 12`,
    );
    const tenant = tenantId
      ? await rows<{ name: string; email: string; role: string }>(
          tx,
          sql`select name, email, role::text from users where org_id = ${user.orgId} and is_active and tenant_id = ${tenantId} order by role, name limit 6`,
        )
      : [];
    return { mgmt, tenant };
  });
}

/** Simülasyon için sözleşme verisi: son 12 kapanmış ayın beyanları ve güncel kira koşulları. */
export async function getSimulationLeases(user: AuthUser, mallIds: number[], stores: StoreLine[]) {
  const today = todayIstanbul();
  const last = monthStart(addMonths(today, -1));
  const from = addMonths(last, -11);
  return withScope(user.scope, async (tx) => {
    const decl = await rows<{ lease_id: number; month: string; net: number }>(
      tx,
      sql`select lease_id, period_start::text as month, sum(net)::float8 as net from declarations
          where is_current and period_type = 'aylik' and ${mallIn("mall_id", mallIds)} and period_start between ${from} and ${last}
          group by lease_id, period_start`,
    );
    const terms = await rows<{ lease_id: number; min_rent: number; tiers: { from: number; rate: number }[] }>(
      tx,
      sql`select distinct on (t.lease_id) t.lease_id, t.min_rent_monthly::float8 as min_rent, t.tiers
          from lease_terms t join leases l on l.id = t.lease_id
          where ${mallIn("l.mall_id", mallIds)} and t.valid_from <= ${today}
          order by t.lease_id, t.valid_from desc`,
    );
    const byLease = new Map<number, { month: string; net: number }[]>();
    for (const d of decl) byLease.set(d.lease_id, [...(byLease.get(d.lease_id) ?? []), { month: d.month, net: d.net }]);
    const termBy = new Map(terms.map((t) => [t.lease_id, t]));
    return stores
      .filter((s) => termBy.has(s.leaseId) && (byLease.get(s.leaseId)?.length ?? 0) > 0)
      .map((s) => ({
        leaseId: s.leaseId,
        label: `${s.brand} · ${s.unit}`,
        category: s.category,
        months: byLease.get(s.leaseId)!,
        minRent: termBy.get(s.leaseId)!.min_rent,
        tiers: termBy.get(s.leaseId)!.tiers,
        gap12: s.certain || s.risk >= 30 ? s.turnoverEffect : 0,
      }));
  });
}
