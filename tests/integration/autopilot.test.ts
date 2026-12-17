/**
 * "AI ile yap" koşusu entegrasyon testi (demo modu): denetçi rolüyle 10 adım sırayla çalışır. Demo verisi yüklü
 * veritabanı gerekir (npm run db:setup). Koşunun açtığı vaka, taslak ve koşu kayıtları test sonunda silinir.
 */
import "dotenv/config";
import { describe, expect, it } from "vitest";

const run = process.env.DATABASE_URL && process.env.DATABASE_OWNER_URL ? describe : describe.skip;

run("AI ile yap koşusu (demo)", () => {
  it("tüm adımlar çalışır, mağaza başına tek vaka açılır, e-posta onaya bağlı kalır", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const { default: postgres } = await import("postgres");
    const owner = postgres(process.env.DATABASE_OWNER_URL!, { max: 1, onnotice: () => {} });
    const [u] = await owner<{ id: number }[]>`select id from users where email = 'denetci@avm.example.com'`;
    const [{ max: lastCase }] = await owner<{ max: number | null }[]>`select max(id)::int as max from cases`;
    const { userForJob } = await import("@/lib/auth/session");
    const user = (await userForJob(u.id))!;
    const { withScope } = await import("@/db/scoped");
    const { aiRuns } = await import("@/db/schema");
    const { executeAutoStep, lastClosedMonth } = await import("@/server/wizard/autopilot");
    const { getPortfolioFacts } = await import("@/server/wizard/facts");
    const { personaFor } = await import("@/domain/wizard/personas");
    const { AUTO_STEP_KEYS } = await import("@/domain/wizard/autopilot");
    const { eq } = await import("drizzle-orm");
    const persona = personaFor(user.role)!;

    const queue = (await getPortfolioFacts(user, user.mallIds)).certainQueue;
    const units = new Set(queue.map((q) => q.unit_id));
    const [{ id: runId }] = await withScope(user.scope, (tx) =>
      tx.insert(aiRuns).values({ orgId: user.orgId, mallIds: user.mallIds, month: lastClosedMonth(), generator: "demo", startedBy: user.id }).returning({ id: aiRuns.id }),
    );
    try {
      for (const key of AUTO_STEP_KEYS) {
        const [r] = await withScope(user.scope, (tx) => tx.select().from(aiRuns).where(eq(aiRuns.id, runId)));
        const { step } = await executeAutoStep(user, persona, r, key);
        expect(step.status, `${key}: ${JSON.stringify(step.lines)}`).not.toBe("hata");
        expect(step.lines.length, key).toBeGreaterThan(0);
      }
      const [done] = await withScope(user.scope, (tx) => tx.select().from(aiRuns).where(eq(aiRuns.id, runId)));
      expect(done.status).toBe("tamamlandi");
      expect(done.steps.map((s) => s.key)).toEqual(AUTO_STEP_KEYS);
      expect(done.summary?.headline.length).toBeGreaterThan(10);
      expect(done.analysisRunId).toBeTruthy();

      // Denetçi taslağı kendisi onaylar; koşu hiçbir şey göndermez.
      const [draft] = await owner<{ status: string; kind: string; sent_at: string | null }[]>`select status, kind, sent_at from ai_drafts where id = ${done.draftId}`;
      expect(draft).toMatchObject({ status: "taslak", kind: "yonetim_ozeti", sent_at: null });

      // Mağaza başına tek vaka; kesin bulgulu ayları kapsar.
      const opened = await owner<{ unit_id: number; month: string; month_to: string | null }[]>`select unit_id, month::text, month_to::text from cases where id > ${lastCase ?? 0}`;
      expect(new Set(opened.map((c) => c.unit_id)).size).toBe(opened.length);
      expect(opened.length).toBe(Math.min(units.size, 25));
      for (const c of opened) {
        const months = queue.filter((q) => q.unit_id === c.unit_id).map((q) => q.month);
        expect(months.every((m) => m >= c.month && m <= (c.month_to ?? c.month))).toBe(true);
      }
    } finally {
      await owner`delete from case_events where case_id in (select id from cases where id > ${lastCase ?? 0})`;
      await owner`delete from cases where id > ${lastCase ?? 0}`;
      await owner`delete from ai_drafts where id in (select draft_id from ai_runs where id = ${runId})`;
      await owner`delete from ai_runs where id = ${runId}`;
      await owner.end();
    }
  }, 180_000);
});
