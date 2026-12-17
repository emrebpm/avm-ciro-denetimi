import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import type { PortfolioFacts, StoreDossier } from "@/domain/wizard/facts";
import { executiveSummary, storeVerdict, whySuspicious } from "@/domain/wizard/narrative";
import { buildPortfolioReport, buildStoreReport, type ReportModel } from "@/domain/wizard/report";
import type { AttachmentKind } from "@/domain/wizard/personas";
import { rows } from "@/server/queries/common";
import { generatorLabel, narrate, wizardMode, type Narration } from "./ai";
import { getPortfolioFacts, getStoreDossier } from "./facts";
import { portfolioPptx, portfolioWorkbook, reportDocx, type MIME } from "./documents";

/*
 * Sihirbazın belge paketi: yönetici özeti anlatımı (demo ya da Claude) bir kez üretilir,
 * Word raporu, PDF yazdırma sayfası, PowerPoint sunumu ve e-posta ekleri aynı anlatımı kullanır.
 */

export const getOrgName = cache(async (user: AuthUser): Promise<string> => {
  const r = await withScope(user.scope, (tx) => rows<{ name: string }>(tx, sql`select name from organizations where id = ${user.orgId}`));
  return r[0]?.name ?? "AVM yönetimi";
});

const preparedBy = (user: AuthUser) => (user.title ? `${user.name}, ${user.title}` : user.name);

/** Portföy yönetici özeti anlatımı. */
export const portfolioNarration = cache(async (user: AuthUser, f: PortfolioFacts): Promise<Narration & { paragraphs: string[] }> => {
  const sum = executiveSummary(f);
  const fallback = sum.paragraphs.join("\n\n");
  if (!f.hasData) return { text: fallback, by: "demo", paragraphs: sum.paragraphs };
  const n = await narrate({
    userId: user.id,
    task: "AVM yönetimi için yönetici özetini 3-4 kısa paragrafta yaz: durum, en önemli bulgular ve parasal etki, tahsilat ve risk, karar beklenen konular. Föydeki rakamları aynen kullan.",
    facts: { donem: f.month, avm: f.mallNames, kpi: f.kpi, toplamlar: f.totals, notlar: f.grades, kaynaklar: f.bySource, karsilastirma: f.monthCompare, ozet: sum },
    fallback,
    names: f.stores.map((s) => s.brand).concat(f.stores.map((s) => s.tenant)),
    maxTokens: 1200,
  });
  return { ...n, paragraphs: n.text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) };
});

export const storeNarration = cache(async (user: AuthUser, d: StoreDossier): Promise<Narration & { paragraphs: string[] }> => {
  const base = [storeVerdict(d), ...whySuspicious(d.line)];
  const n = await narrate({
    userId: user.id,
    task: "Bu mağazanın denetim sonucunu denetçi diliyle 2-3 kısa paragrafta yaz: ne bulundu, neden önemli, hangi belge ve testlerle doğrulanmalı. Föydeki rakamları aynen kullan.",
    facts: { magaza: d.line, sozlesme: { no: d.contractNo, asgari: d.minRent, kademeler: d.tiers, ceza: d.penaltyText, protokol: d.documentProtocol }, kopru: d.bridge, gec: d.lateDetail },
    fallback: whySuspicious(d.line).join("\n\n"),
    names: [d.line.brand, d.line.tenant],
  });
  return { ...n, paragraphs: n.text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean), text: n.by === "demo" ? base.join("\n\n") : n.text };
});

export async function portfolioReport(user: AuthUser, mallIds: number[], audience: "yonetim" | "ic" = "ic"): Promise<{ facts: PortfolioFacts; model: ReportModel; narration: Narration }> {
  const f = await getPortfolioFacts(user, mallIds);
  const narration = await portfolioNarration(user, f);
  const model = buildPortfolioReport(f, { preparedBy: preparedBy(user), org: await getOrgName(user), summary: narration.paragraphs, generatedBy: generatedText(narration), audience });
  return { facts: f, model, narration };
}

export async function storeReport(user: AuthUser, leaseId: number): Promise<{ dossier: StoreDossier; model: ReportModel; narration: Narration } | null> {
  const d = await getStoreDossier(user, leaseId);
  if (!d) return null;
  const narration = await storeNarration(user, d);
  const f = await getPortfolioFacts(user, [d.line.mallId]);
  const model = buildStoreReport(d, { preparedBy: preparedBy(user), org: await getOrgName(user), today: f.today, summary: narration.by === "claude" ? narration.paragraphs : undefined, generatedBy: generatedText(narration) });
  return { dossier: d, model, narration };
}

export function generatedText(n: Pick<Narration, "by">) {
  return n.by === "claude" ? `Claude (${generatorLabel().replace(/^claude:/, "")}) ile yazıldı, kullanıcı onayından geçer` : wizardMode() === "claude" ? "Kural tabanlı metin (yapay zekâ yanıt vermedi)" : "Kural tabanlı metin (demo modu)";
}

export type BuiltFile = { kind: AttachmentKind; filename: string; mime: keyof typeof MIME; buf: Buffer; sha256: string };

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Belge üretir: rapor (Word), sunum (PowerPoint), çalışma dosyası (Excel), mağaza denetim notu (Word). */
export async function buildFile(user: AuthUser, mallIds: number[], kind: BuiltFile["kind"], opts: { leaseId?: number | null; audience?: "yonetim" | "ic" } = {}): Promise<BuiltFile | null> {
  if (kind === "magaza_docx") {
    if (!opts.leaseId) return null;
    const r = await storeReport(user, opts.leaseId);
    if (!r) return null;
    const buf = await reportDocx(r.model);
    return { kind, filename: `${r.model.fileBase}.docx`, mime: "docx", buf, sha256: sha(buf) };
  }
  if (kind === "rapor_docx") {
    const { model } = await portfolioReport(user, mallIds, opts.audience ?? "ic");
    const buf = await reportDocx(model);
    return { kind, filename: `${model.fileBase}.docx`, mime: "docx", buf, sha256: sha(buf) };
  }
  const f = await getPortfolioFacts(user, mallIds);
  const stamp = f.month.slice(0, 7);
  if (kind === "sunum_pptx") {
    const n = await portfolioNarration(user, f);
    const buf = await portfolioPptx(f, { preparedBy: preparedBy(user), org: await getOrgName(user), summary: n.paragraphs, generatedBy: generatedText(n) });
    return { kind, filename: `ciro-denetimi-yonetim-sunumu-${stamp}.pptx`, mime: "pptx", buf, sha256: sha(buf) };
  }
  const buf = await portfolioWorkbook(f);
  return { kind, filename: `ciro-denetimi-calisma-dosyasi-${stamp}.xlsx`, mime: "xlsx", buf, sha256: sha(buf) };
}
