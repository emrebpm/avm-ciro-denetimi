import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { RentTier } from "@/db/schema";
import type { AuthUser } from "@/lib/auth/session";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { rentLoss } from "@/domain/rent";
import { buildAuditPlan, DEFAULT_PLAN_SETTINGS, HIDDEN_SHARE, type PlanCandidate, type PlanDraft, type PlanSettings, type PlanTest } from "@/domain/audit-plan";
import type { Grade } from "@/domain/scorecard";
import { getScorecards, type LeaseRef } from "./scorecard";
import { mallIn, one, rows } from "./common";

export type PlanRow = {
  id: number;
  mall_id: number;
  year: number;
  status: "taslak" | "onayli";
  capacity_days: number;
  day_rate: number;
  sample_rate: number;
  note: string | null;
  approved_at: string | null;
  approved_by_name: string | null;
};

export type SavedPlanItem = {
  id: number;
  lease_id: number;
  unit_id: number;
  month: string;
  test: PlanTest;
  reason: string;
  reason_text: string;
  grade: Grade | null;
  risk: number | null;
  expected_benefit: number;
  cost: number;
  days: number;
  status: "planlandi" | "devam" | "tamamlandi" | "iptal";
  case_id: number | null;
  case_status: string | null;
  case_rent: number | null;
  result_note: string | null;
  brand: string;
  unit_code: string;
  category_name: string;
};

/** Plan yılı: Kasım'dan itibaren gelecek yıl planlanır. */
export function defaultPlanYear(today = todayIstanbul()) {
  const y = Number(today.slice(0, 4));
  return Number(today.slice(5, 7)) >= 11 ? y + 1 : y;
}

export const settingsOf = (p: PlanRow | null): PlanSettings =>
  p ? { capacityDays: Number(p.capacity_days), dayRate: Number(p.day_rate), sampleRate: Number(p.sample_rate) } : DEFAULT_PLAN_SETTINGS;

/** Seçili AVM'lerin o yılki plan durumu (birden çok AVM seçiliyken sekmelerde gösterilir). */
export async function getPlanStatuses(user: AuthUser, mallIds: number[], year: number) {
  if (!mallIds.length) return new Map<number, { status: string; items: number }>();
  const list = await withScope(user.scope, (tx) =>
    rows<{ mall_id: number; status: string; items: number }>(
      tx,
      sql`select p.mall_id, p.status::text, (select count(*)::int from audit_plan_items i where i.plan_id = p.id) as items
          from audit_plans p where ${mallIn("p.mall_id", mallIds)} and p.year = ${year}`,
    ),
  );
  return new Map(list.map((r) => [r.mall_id, { status: r.status, items: r.items }]));
}

/**
 * Bir AVM'nin yıllık denetim planı. Onaylı plan kayıtlı kalemleriyle döner; taslakta plan
 * karneden, kira maruziyetinden ve denetim geçmişinden her açılışta yeniden hesaplanır.
 */
export async function getAuditPlan(user: AuthUser, mallId: number, year: number) {
  const plan = await withScope(user.scope, (tx) =>
    one<PlanRow>(
      tx,
      sql`select p.id, p.mall_id, p.year, p.status::text, p.capacity_days::float8, p.day_rate::float8, p.sample_rate::float8, p.note, p.approved_at::text, u.name as approved_by_name
          from audit_plans p left join users u on u.id = p.approved_by where p.mall_id = ${mallId} and p.year = ${year}`,
    ),
  );
  const cards = await getScorecards(user, [mallId]);
  const leaseById = new Map<number, LeaseRef>(cards.list.map((r) => [r.lease.lease_id, r.lease]));

  if (plan?.status === "onayli") {
    const items = await withScope(user.scope, (tx) =>
      rows<SavedPlanItem>(
        tx,
        sql`select i.id, i.lease_id, i.unit_id, i.month::text, i.test::text, i.reason, i.reason_text, i.grade, i.risk, i.expected_benefit::float8, i.cost::float8, i.days::float8,
                   i.status::text, i.case_id, c.status::text as case_status, c.additional_rent::float8 as case_rent, i.result_note,
                   b.name as brand, u.code as unit_code, cat.name as category_name
            from audit_plan_items i join leases l on l.id = i.lease_id join brands b on b.id = l.brand_id join categories cat on cat.id = b.category_id
            join units u on u.id = i.unit_id left join cases c on c.id = i.case_id
            where i.plan_id = ${plan.id} order by i.month, i.id`,
      ),
    );
    return { plan, saved: items, draft: null as PlanDraft | null, candidates: [] as PlanCandidate[], cards, leaseById };
  }

  const { candidates } = await planCandidates(user, mallId, year, cards.list);
  const draft = buildAuditPlan(candidates, settingsOf(plan), `${year}|${mallId}`);
  return { plan, saved: null as SavedPlanItem[] | null, draft, candidates, cards, leaseById };
}

type ExposureRow = { lease_id: number; net: number; min_rent: number | null; tiers: RentTier[] | null };

/** Plan adayları: yıl içinde süren sözleşmeler, karne riski, kira maruziyeti ve denetim geçmişi. */
export async function planCandidates(user: AuthUser, mallId: number, year: number, list?: Awaited<ReturnType<typeof getScorecards>>["list"]) {
  const cards = list ?? (await getScorecards(user, [mallId])).list;
  const yearStart = `${year}-01-01`;
  const last = monthStart(addMonths(todayIstanbul(), -1));
  const from = addMonths(last, -11);
  const data = await withScope(user.scope, async (tx) => {
    const exposure = await rows<ExposureRow>(
      tx,
      sql`select d.lease_id, d.net::float8, lt.min_rent_monthly::float8 as min_rent, lt.tiers
          from declarations d
          left join lateral (
            select min_rent_monthly, tiers from lease_terms t
            where t.lease_id = d.lease_id and t.valid_from <= d.period_end and (t.valid_to is null or t.valid_to >= d.period_start)
            order by t.valid_from desc limit 1
          ) lt on true
          where d.mall_id = ${mallId} and d.period_type = 'aylik' and d.is_current and d.period_start between ${from} and ${last}`,
    );
    const history = await rows<{ lease_id: number; last_audit: string | null; open_case: boolean }>(
      tx,
      sql`select lease_id, (max(date_trunc('month', coalesce(closed_at, opened_at))) filter (where status = 'kapandi'))::date::text as last_audit,
                 bool_or(status <> 'kapandi') as open_case
          from cases where mall_id = ${mallId} group by lease_id`,
    );
    const planned = await rows<{ lease_id: number; last_audit: string }>(
      tx,
      sql`select i.lease_id, max(i.month)::text as last_audit from audit_plan_items i where i.mall_id = ${mallId} and i.status = 'tamamlandi' group by i.lease_id`,
    );
    return { exposure, history, planned };
  });

  const exposure = new Map<number, number>();
  for (const r of data.exposure) {
    if (r.min_rent == null || !r.tiers) continue;
    exposure.set(r.lease_id, (exposure.get(r.lease_id) ?? 0) + rentLoss(r.net, r.net * HIDDEN_SHARE, r.min_rent, r.tiers));
  }
  const history = new Map(data.history.map((h) => [h.lease_id, h]));
  const planned = new Map(data.planned.map((p) => [p.lease_id, p.last_audit]));

  const candidates: PlanCandidate[] = [];
  const excluded: { leaseId: number; reason: string }[] = [];
  for (const { lease, card } of cards) {
    if (lease.mall_id !== mallId) continue;
    if (lease.end_date < addMonths(yearStart, 2)) {
      excluded.push({ leaseId: lease.lease_id, reason: "Sözleşme yılın ilk iki ayında bitiyor" });
      continue;
    }
    const h = history.get(lease.lease_id);
    const lastAudit = [h?.last_audit ?? null, planned.get(lease.lease_id) ?? null].filter(Boolean).sort().pop() ?? null;
    candidates.push({
      leaseId: lease.lease_id,
      label: `${lease.brand} · ${lease.unit_code}`,
      grade: card.grade,
      score: card.score,
      risk: card.compliance.risk,
      hasCertain: card.compliance.groups.some((g) => g.certainty === "kesin" && g.action !== "izle"),
      knownRentGap: card.compliance.rentEffect,
      exposure: exposure.get(lease.lease_id) ?? 0,
      lastAudit,
      openCase: !!h?.open_case,
    });
  }
  return { candidates, excluded };
}
