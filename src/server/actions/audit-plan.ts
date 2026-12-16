"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auditPlanItems, auditPlans, caseEvents, cases, leases } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { toId } from "@/lib/utils";
import { audit } from "@/server/audit";
import { buildAuditPlan, PLAN_TEST_INFO, type PlanTest } from "@/domain/audit-plan";
import { planCandidates, settingsOf, type PlanRow } from "@/server/queries/audit-plan";

export type ActionState = { ok?: boolean; error?: string; message?: string };

const settingsSchema = z.object({
  mallId: z.coerce.number().int().positive(),
  year: z.coerce.number().int().min(2020).max(2100),
  capacityDays: z.coerce.number().min(1, "Kapasite en az 1 gün").max(2000),
  dayRate: z.coerce.number().min(0).max(1e7),
  samplePct: z.coerce.number().min(0, "Örneklem 0–50 arası").max(50, "Örneklem 0–50 arası"),
  note: z.string().trim().max(1000).optional(),
});

async function loadPlan(tx: Parameters<Parameters<typeof withScope>[1]>[0], mallId: number, year: number) {
  const [p] = await tx.select().from(auditPlans).where(and(eq(auditPlans.mallId, mallId), eq(auditPlans.year, year))).limit(1);
  return p ?? null;
}

const asRow = (p: typeof auditPlans.$inferSelect | null): PlanRow | null =>
  p
    ? { id: p.id, mall_id: p.mallId, year: p.year, status: p.status, capacity_days: p.capacityDays, day_rate: p.dayRate, sample_rate: p.sampleRate, note: p.note, approved_at: null, approved_by_name: null }
    : null;

/** Taslak planın parametreleri: kapasite, gün maliyeti, rastgele örneklem payı. */
export async function savePlanSettings(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("plan.yonet");
  const parsed = settingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;
  if (!user.mallIds.includes(d.mallId)) return { error: "Bu AVM için yetkiniz yok" };
  return withScope(user.scope, async (tx) => {
    const existing = await loadPlan(tx, d.mallId, d.year);
    if (existing?.status === "onayli") return { error: "Onaylı plan değiştirilemez; önce taslağa döndürün" };
    const values = { capacityDays: d.capacityDays, dayRate: d.dayRate, sampleRate: d.samplePct / 100, note: d.note || null, updatedAt: new Date() };
    if (existing) await tx.update(auditPlans).set(values).where(eq(auditPlans.id, existing.id));
    else await tx.insert(auditPlans).values({ ...values, mallId: d.mallId, year: d.year, createdBy: user.id });
    await audit(tx, user, { action: "plan.ayar", entity: "audit_plans", entityId: existing?.id ?? null, mallId: d.mallId, before: existing ? { capacityDays: existing.capacityDays, dayRate: existing.dayRate, sampleRate: existing.sampleRate } : null, after: { year: d.year, ...values } });
    revalidatePath("/denetim-plani");
    return { ok: true, message: "Parametreler kaydedildi; taslak yeniden hesaplandı." };
  });
}

/** Taslağı o anki karne ve parametrelerle dondurup onaylar. */
export async function approvePlan(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("plan.onayla");
  const mallId = toId(formData.get("mallId"));
  const year = Number(formData.get("year"));
  if (!mallId || !user.mallIds.includes(mallId) || !Number.isInteger(year)) return { error: "Geçersiz istek" };
  const { candidates } = await planCandidates(user, mallId, year);
  const byLease = new Map(candidates.map((c) => [c.leaseId, c]));
  return withScope(user.scope, async (tx) => {
    let plan = await loadPlan(tx, mallId, year);
    if (plan?.status === "onayli") return { error: "Plan zaten onaylı" };
    const draft = buildAuditPlan(candidates, settingsOf(asRow(plan)), `${year}|${mallId}`);
    if (!draft.items.length) return { error: "Planda kalem yok" };
    if (!plan) {
      const s = settingsOf(null);
      [plan] = await tx.insert(auditPlans).values({ mallId, year, capacityDays: s.capacityDays, dayRate: s.dayRate, sampleRate: s.sampleRate, createdBy: user.id }).returning();
    }
    const leaseRows = await tx.select({ id: leases.id, tenantId: leases.tenantId, unitId: leases.unitId }).from(leases).where(sql`${leases.id} = any(${sql.raw(`array[${draft.items.map((i) => Number(i.leaseId)).join(",")}]::int[]`)})`);
    const ref = new Map(leaseRows.map((l) => [l.id, l]));
    await tx.delete(auditPlanItems).where(eq(auditPlanItems.planId, plan.id));
    await tx.insert(auditPlanItems).values(
      draft.items.map((i) => {
        const c = byLease.get(i.leaseId)!;
        const l = ref.get(i.leaseId)!;
        return {
          planId: plan!.id,
          mallId,
          tenantId: l.tenantId,
          unitId: l.unitId,
          leaseId: i.leaseId,
          month: `${year}-${String(i.month).padStart(2, "0")}-01`,
          test: i.test,
          reason: i.reason,
          reasonText: i.reasonText,
          grade: c.grade,
          risk: c.risk,
          expectedBenefit: Math.round(i.benefit * 100) / 100,
          cost: Math.round(i.cost * 100) / 100,
          days: i.days,
        };
      }),
    );
    await tx.update(auditPlans).set({ status: "onayli", approvedBy: user.id, approvedAt: new Date(), updatedAt: new Date() }).where(eq(auditPlans.id, plan.id));
    await audit(tx, user, {
      action: "plan.onay",
      entity: "audit_plans",
      entityId: plan.id,
      mallId,
      after: { year, items: draft.items.length, days: draft.totals.days, cost: Math.round(draft.totals.cost), benefit: Math.round(draft.totals.benefit) },
    });
    revalidatePath("/denetim-plani");
    return { ok: true, message: `${year} planı onaylandı: ${draft.items.length} kiracı, ${draft.totals.days.toLocaleString("tr-TR")} denetçi günü.` };
  });
}

/** Onaylı planı taslağa döndürür; başlamış kalem varsa izin vermez. */
export async function reopenPlan(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("plan.onayla");
  const mallId = toId(formData.get("mallId"));
  const year = Number(formData.get("year"));
  if (!mallId || !user.mallIds.includes(mallId)) return { error: "Geçersiz istek" };
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) return { error: "Taslağa dönme gerekçesini yazın" };
  return withScope(user.scope, async (tx) => {
    const plan = await loadPlan(tx, mallId, year);
    if (!plan || plan.status !== "onayli") return { error: "Onaylı plan yok" };
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(auditPlanItems)
      .where(and(eq(auditPlanItems.planId, plan.id), sql`(${auditPlanItems.status} <> 'planlandi' or ${auditPlanItems.caseId} is not null)`));
    if (n > 0) return { error: `${n} kalem başlamış; plan taslağa döndürülemez. Kalemleri tek tek güncelleyin.` };
    await tx.delete(auditPlanItems).where(eq(auditPlanItems.planId, plan.id));
    await tx.update(auditPlans).set({ status: "taslak", approvedBy: null, approvedAt: null, updatedAt: new Date() }).where(eq(auditPlans.id, plan.id));
    await audit(tx, user, { action: "plan.taslaga_don", entity: "audit_plans", entityId: plan.id, mallId, reason });
    revalidatePath("/denetim-plani");
    return { ok: true, message: "Plan taslağa döndü." };
  });
}

const itemSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  status: z.enum(["planlandi", "devam", "tamamlandi", "iptal"]),
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional()
    .or(z.literal("")),
  resultNote: z.string().trim().max(1000).optional(),
});

/** Plan kalemi: durum, ay kaydırma, sonuç notu. */
export async function updatePlanItem(_p: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePermission("plan.yonet");
  const parsed = itemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const d = parsed.data;
  return withScope(user.scope, async (tx) => {
    const [item] = await tx.select().from(auditPlanItems).where(eq(auditPlanItems.id, d.itemId)).limit(1);
    if (!item) return { error: "Kalem bulunamadı" };
    if (d.status === "iptal" && (d.resultNote?.length ?? 0) < 5) return { error: "İptal gerekçesini sonuç notuna yazın" };
    const month = d.month ? `${d.month}-01` : item.month;
    if (month.slice(0, 4) !== item.month.slice(0, 4)) return { error: "Kalem plan yılı içinde kalmalı" };
    const after = { status: d.status, month, resultNote: d.resultNote || null, completedAt: d.status === "tamamlandi" ? (item.completedAt ?? new Date()) : null };
    await tx.update(auditPlanItems).set(after).where(eq(auditPlanItems.id, item.id));
    await audit(tx, user, { action: "plan.kalem", entity: "audit_plan_items", entityId: item.id, mallId: item.mallId, before: { status: item.status, month: item.month }, after });
    revalidatePath("/denetim-plani");
    return { ok: true, message: "Kalem güncellendi." };
  });
}

/** Plan kalemini başlatır: kiracı için vaka açar, kalemi "devam" yapar ve vakaya gider. */
export async function startPlanItem(formData: FormData) {
  const user = await requirePermission("vaka.yonet");
  const itemId = toId(formData.get("itemId"));
  if (!itemId) throw new Error("Geçersiz istek");
  const caseId = await withScope(user.scope, async (tx) => {
    const [item] = await tx.select().from(auditPlanItems).where(eq(auditPlanItems.id, itemId)).limit(1);
    if (!item) throw new Error("Kalem bulunamadı");
    if (item.caseId) return item.caseId;
    const info = PLAN_TEST_INFO[item.test as PlanTest];
    const lastClosed = monthStart(addMonths(todayIstanbul(), -1));
    const to = item.month <= lastClosed ? addMonths(item.month, -1) : lastClosed;
    const from = addMonths(to, -11);
    const [c] = await tx
      .insert(cases)
      .values({
        mallId: item.mallId,
        tenantId: item.tenantId,
        unitId: item.unitId,
        leaseId: item.leaseId,
        month: from,
        monthTo: to,
        title: `Denetim planı ${item.month.slice(0, 4)}: ${info.label}`,
        origin: item.reason === "orneklem" ? "rastgele_orneklem" : "risk_skoru",
        riskProbability: item.risk,
        assignedTo: user.id,
        openedBy: user.id,
      })
      .returning({ id: cases.id });
    await tx.insert(caseEvents).values({
      caseId: c.id,
      mallId: item.mallId,
      tenantId: item.tenantId,
      kind: "olusturuldu",
      body: `Yıllık denetim planından açıldı. Test: ${info.label} (${info.detail}). Gerekçe: ${item.reasonText}.`,
      data: { kaynak: "denetim_plani", planItemId: item.id, test: item.test },
      createdBy: user.id,
    });
    await tx.update(auditPlanItems).set({ caseId: c.id, status: "devam" }).where(eq(auditPlanItems.id, item.id));
    await audit(tx, user, { action: "plan.kalem_basla", entity: "audit_plan_items", entityId: item.id, mallId: item.mallId, after: { caseId: c.id } });
    return c.id;
  });
  revalidatePath("/denetim-plani");
  redirect(`/vakalar/${caseId}`);
}
