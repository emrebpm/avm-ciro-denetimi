/**
 * AI sihirbazı entegrasyon testi (demo modu): bilgi föyü, soru-cevap ve belge üretimi demo verisiyle çalışır.
 * Demo verisi yüklü veritabanı gerekir (npm run db:setup). Yazma yapmaz.
 */
import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const run = process.env.DATABASE_URL && process.env.DATABASE_OWNER_URL ? describe : describe.skip;

run("AI sihirbazı (demo)", () => {
  const load = async (email: string) => {
    delete process.env.ANTHROPIC_API_KEY;
    const { default: postgres } = await import("postgres");
    const c = postgres(process.env.DATABASE_OWNER_URL!, { max: 1, onnotice: () => {} });
    const [u] = await c<{ id: number }[]>`select id from users where email = ${email}`;
    await c.end();
    const { userForJob } = await import("@/lib/auth/session");
    const user = await userForJob(u.id);
    if (!user) throw new Error("kullanıcı yok");
    return user;
  };

  it("föy, soru-cevap ve belgeler", async () => {
    const user = await load("denetci@avm.example.com");
    const { getPortfolioFacts, getStoreDossier } = await import("@/server/wizard/facts");
    const f = await getPortfolioFacts(user, user.mallIds);
    expect(f.hasData).toBe(true);
    expect(f.stores.length).toBeGreaterThan(10);
    const { answerQuestion } = await import("@/server/wizard/answer");
    for (const q of ["En riskli 5 mağaza hangisi?", "Vadi neden riskli?", "Ne yapmalıyız?", "Cirosu en çok düşen 5 kiracı", "Toplam kira kaybı ne kadar?"]) {
      const a = await answerQuestion(user, user.mallIds, q);
      expect(a.text.length).toBeGreaterThan(0);
      if (process.env.SIHIRBAZ_DOKUM) console.log(q, "→", a.intent, a.title, a.text[0]?.slice(0, 120));
    }
    const top = f.stores.find((s) => s.certain) ?? f.stores[0];
    const d = await getStoreDossier(user, top.leaseId);
    expect(d?.line.leaseId).toBe(top.leaseId);
    const { buildFile } = await import("@/server/wizard/package");
    for (const kind of ["rapor_docx", "sunum_pptx", "calisma_xlsx", "magaza_docx"] as const) {
      const file = await buildFile(user, user.mallIds, kind, { leaseId: top.leaseId });
      expect(file, kind).not.toBeNull();
      expect(file!.buf.subarray(0, 2).toString()).toBe("PK");
      if (process.env.SIHIRBAZ_DOKUM) await writeFile(`/tmp/${file!.filename}`, file!.buf);
    }
  }, 120_000);
});
