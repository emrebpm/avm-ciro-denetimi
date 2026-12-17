"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, sql } from "drizzle-orm";
import { aiRuns, type AiRunStep } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/server/audit";
import { getSelectedMallIds } from "@/server/context";
import { generatorLabel } from "@/server/wizard/ai";
import { executeAutoStep, lastClosedMonth } from "@/server/wizard/autopilot";
import { AUTO_STEP_KEYS, RUN_RESUME_MINUTES, nextAutoStep, type AutoStepKey } from "@/domain/wizard/autopilot";
import { personaFor } from "@/domain/wizard/personas";

/*
 * "AI ile yap" koşusu. İstemci önce startAutoRun ile koşuyu açar, sonra adımları runAutoStep ile sırayla çağırır;
 * her çağrı tek adımı çalıştırır (uzun analiz tek istekte kalır, ekranda adım adım ilerleme görünür).
 * Koşuyu yalnız başlatan kullanıcı ilerletebilir; adım sırası sunucuda denetlenir.
 */

export type AutoRunState = { runId?: number; next?: AutoStepKey | null; steps?: AiRunStep[]; error?: string };

async function auth() {
  const user = await requirePermission("sihirbaz.kullan");
  const persona = personaFor(user.role);
  if (!persona) throw new Error("Sihirbaz bu rolde kullanılamaz");
  return { user, persona };
}

/** Koşu açar; kullanıcının yarım kalmış (son 30 dakikada başlamış) koşusu varsa o sürdürülür. */
export async function startAutoRun(): Promise<AutoRunState> {
  const { user } = await auth();
  const { ids } = await getSelectedMallIds(user);
  if (!ids.length) return { error: "AVM seçimi yok" };
  const month = lastClosedMonth();
  return withScope(user.scope, async (tx) => {
    const [open] = await tx
      .select()
      .from(aiRuns)
      .where(
        and(
          eq(aiRuns.startedBy, user.id),
          eq(aiRuns.status, "calisiyor"),
          eq(aiRuns.month, month),
          sql`${aiRuns.mallIds} = ${sql.raw(`array[${ids.map(Number).join(",")}]::int[]`)}`,
          sql`${aiRuns.startedAt} > now() - make_interval(mins => ${RUN_RESUME_MINUTES})`,
        ),
      )
      .orderBy(desc(aiRuns.id))
      .limit(1);
    if (open) return { runId: open.id, next: nextAutoStep(open.steps.length), steps: open.steps };
    // Süresi geçmiş yarım koşular kapatılır.
    await tx
      .update(aiRuns)
      .set({ status: "hata", finishedAt: new Date() })
      .where(and(eq(aiRuns.startedBy, user.id), eq(aiRuns.status, "calisiyor")));
    const [run] = await tx.insert(aiRuns).values({ orgId: user.orgId, mallIds: ids, month, generator: generatorLabel(), startedBy: user.id }).returning({ id: aiRuns.id });
    await audit(tx, user, { action: "sihirbaz.otomatik_baslat", entity: "ai_runs", entityId: run.id, mallId: ids.length === 1 ? ids[0] : null, after: { donem: month, avm: ids } });
    return { runId: run.id, next: AUTO_STEP_KEYS[0], steps: [] };
  });
}

/** Koşunun sıradaki adımını çalıştırır. key, sunucunun beklediği adım değilse çalıştırılmaz. */
export async function runAutoStep(runId: number, key: AutoStepKey): Promise<AutoRunState> {
  const { user, persona } = await auth();
  const [run] = await withScope(user.scope, (tx) => tx.select().from(aiRuns).where(and(eq(aiRuns.id, Number(runId)), eq(aiRuns.startedBy, user.id))).limit(1));
  if (!run) return { error: "Koşu bulunamadı" };
  if (run.status !== "calisiyor") return { runId: run.id, next: null, steps: run.steps };
  const expected = nextAutoStep(run.steps.length);
  if (expected !== key) return { runId: run.id, next: expected, steps: run.steps };
  const { step, finished } = await executeAutoStep(user, persona, run, key);
  if (finished) revalidatePath("/", "layout");
  return { runId: run.id, next: finished ? null : nextAutoStep(run.steps.length + 1), steps: [...run.steps, step] };
}

/** Koşuyu durdurur; o ana kadar yapılan işler (analiz, vaka, taslak) kalır. */
export async function stopAutoRun(runId: number): Promise<AutoRunState> {
  const { user } = await auth();
  return withScope(user.scope, async (tx) => {
    const [r] = await tx
      .update(aiRuns)
      .set({ status: "iptal", finishedAt: new Date() })
      .where(and(eq(aiRuns.id, Number(runId)), eq(aiRuns.startedBy, user.id), eq(aiRuns.status, "calisiyor")))
      .returning({ id: aiRuns.id, steps: aiRuns.steps });
    if (!r) return { error: "Koşu bulunamadı" };
    await audit(tx, user, { action: "sihirbaz.otomatik_durdur", entity: "ai_runs", entityId: r.id, after: { adim: r.steps.length } });
    return { runId: r.id, next: null, steps: r.steps };
  });
}
