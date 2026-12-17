import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { aiDrafts, aiRuns, type AiRunLine, type AiRunStep } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { can, type Permission } from "@/lib/auth/rbac";
import { addDays, addMonths, todayIstanbul } from "@/lib/dates";
import { formatMonth, formatNumber, formatTL } from "@/lib/format";
import { audit } from "@/server/audit";
import { latestRun, mallIn, rows } from "@/server/queries/common";
import { getLegalOverview } from "@/server/queries/legal";
import { runAndStoreAnalysis } from "@/server/services/analysis";
import { recalcPeriod } from "@/server/services/accruals";
import { CaseScopeError, openCaseTx } from "@/server/services/cases";
import { AUTO_STEPS, analysisIsStale, type AutoStepKey } from "@/domain/wizard/autopilot";
import { buildPlan, dataQuality } from "@/domain/wizard/facts";
import { executiveSummary, portfolioActions, storeName } from "@/domain/wizard/narrative";
import type { Persona } from "@/domain/wizard/personas";
import { STAT_TESTS, type StatTestCode } from "@/domain/stat-tests/types";
import { LEGAL_KIND_INFO, OPEN_STATUSES } from "@/domain/legal";
import { buildAndInsertDraft } from "./draft-builder";
import { getPortfolioFacts } from "./facts";
import { buildFile, portfolioNarration } from "./package";

/**
 * "AI ile yap" koşusunun adım yürütücüleri. Her adım tek bir sunucu isteğinde çalışır (istemci adımları sırayla
 * çağırır), sonucu ai_runs.steps'e eklenir. Yetki gerektiren işler yalnız yetkisi olan kullanıcıda yapılır, diğerlerinde
 * mevcut kayıtlar okunur ya da adım atlanır. Dışarıya hiçbir şey gönderilmez: e-posta taslağı onaya bağlıdır, kiracıya
 * belge talebi gitmez, hukuki dosya açılmaz.
 */

export type RunRow = typeof aiRuns.$inferSelect;
type Ctx = { user: AuthUser; run: RunRow; persona: Persona };
type Summary = NonNullable<RunRow["summary"]>;
type Out = {
  status: AiRunStep["status"];
  lines: AiRunLine[];
  count?: number | null;
  href?: string | null;
  /** Sonraki adımlar çalışmasın (ör. veri yok). */
  abort?: boolean;
  patch?: { analysisRunId?: number; draftId?: number; summary?: Summary };
};

const L = (t: string, v?: AiRunLine["v"]): AiRunLine => (v ? { t, v } : { t });
const tl = (v: number) => formatTL(Math.round(v));
const sec = (ms: number) => formatNumber(ms / 1000, 1);

/** Yetkiye göre açılacak ilk ekran. */
function screen(user: AuthUser, options: [Permission, string][]): string | null {
  return options.find(([p]) => can(user.role, p))?.[1] ?? null;
}
const wizardStep = (c: Ctx, step: Persona["steps"][number], extra = "") => (c.persona.steps.includes(step) ? `/sihirbaz?adim=${step}${extra}` : null);

/** Son kapanan ay (koşunun dönemi). */
export const lastClosedMonth = (today = todayIstanbul()) => `${addMonths(today, -1).slice(0, 7)}-01`;

/* ------------------------------------------------------------------ */
/* Adımlar                                                              */
/* ------------------------------------------------------------------ */

async function veri(c: Ctx): Promise<Out> {
  const f = await getPortfolioFacts(c.user, c.run.mallIds);
  if (!f.hasData) {
    return {
      status: "hata",
      abort: true,
      href: "/veri-yukleme",
      lines: [L("Seçili AVM'lerde sözleşme ve aylık beyan verisi yok."), L("Verileri toplu yükleyip koşuyu yeniden başlatın.")],
    };
  }
  const q = dataQuality(f);
  const k = f.kpi;
  const lines = [
    L("{avm} · dönem {ay}", { avm: f.mallNames.join(", "), ay: formatMonth(f.month) }),
    L("{n} sözleşme; {d} / {e} aylık beyan geldi, {g} beyan geç", { n: f.totals.leases, d: k.declared, e: k.expected, g: k.late }),
    L("Denetime hazırlık (veri kalitesi) puanı {s} / 100", { s: q.score }),
  ];
  for (const p of q.parts.filter((x) => x.score < 0.8)) lines.push(L("Zayıf alan: {label}. {detail}", { label: p.label, detail: p.detail }));
  if (f.totals.missingDecl) lines.push(L("Beyanı eksik mağaza-ay: {n}", { n: f.totals.missingDecl }));
  if (f.zMissing.length) lines.push(L("Z raporu gelmeyen mağaza: {n}", { n: f.zMissing.length }));
  return {
    status: q.score < 60 || f.totals.missingDecl > 0 ? "uyari" : "tamam",
    count: f.totals.leases,
    href: wizardStep(c, "veri") ?? screen(c.user, [["beyan.takip", "/beyanlar"]]) ?? "/veri-yukleme",
    lines,
  };
}

async function tahakkuk(c: Ctx): Promise<Out> {
  const { user, run } = c;
  if (!can(user.role, "kira.gor")) return { status: "atlandi", lines: [L("Ciro kirası kayıtları bu rolün yetkisi dışında; adım Finans ve denetçi için çalışır.")] };
  const lines: AiRunLine[] = [];
  if (can(user.role, "kira.onayla")) {
    const t = await withScope(user.scope, async (tx) => {
      const r = await recalcPeriod(tx, run.mallIds, run.month);
      await audit(tx, user, { action: "tahakkuk.yeniden_hesapla", entity: "accruals", entityId: run.month, after: { ...r, kaynak: `ai_kosu:${run.id}` } });
      return r;
    });
    lines.push(
      L("{ay} yeniden hesaplandı: {y} yeni taslak, {g} taslak güncellendi, {f} onaylı kayıtta fark (düzeltme kaydı), {d} değişmedi", {
        ay: formatMonth(run.month),
        y: t.olusturuldu,
        g: t.guncellendi,
        f: t.fark,
        d: t.degismedi,
      }),
    );
  } else {
    lines.push(L("Yeniden hesap kira onay yetkisi ister; mevcut kayıtlar okundu."));
  }
  const st = await withScope(user.scope, (tx) =>
    rows<{ status: string; n: number; extra: number; missing: number }>(
      tx,
      sql`select status::text, count(*)::int as n, coalesce(sum(additional_rent),0)::float8 as extra, count(*) filter (where declaration_missing)::int as missing
          from accruals where kind = 'aylik' and period_start = ${run.month} and ${mallIn("mall_id", run.mallIds)} group by status`,
    ),
  );
  const by = (s: string) => st.find((x) => x.status === s);
  const total = st.reduce((a, x) => a + x.n, 0);
  const missing = st.reduce((a, x) => a + x.missing, 0);
  lines.push(
    L("{n} aylık tahakkuk: {t} taslak, {o} onaylı, {a} ERP'ye aktarılmış", { n: total, t: by("taslak")?.n ?? 0, o: by("onaylandi")?.n ?? 0, a: by("aktarildi")?.n ?? 0 }),
    L("Asgari kira üstü ciro kirası {tl}", { tl: tl(st.filter((x) => x.status !== "iptal").reduce((a, x) => a + x.extra, 0)) }),
  );
  if (missing) lines.push(L("{n} sözleşmede beyan gelmediği için yalnız asgari kira tahakkuk etti", { n: missing }));
  if (by("taslak")?.n) lines.push(L("Taslak kayıtların onayı Finans'ta; koşu onay vermez."));
  return { status: missing ? "uyari" : "tamam", count: total, href: "/ciro-kirasi", lines };
}

async function analiz(c: Ctx): Promise<Out> {
  const { user, run } = c;
  const [prev, last] = await withScope(user.scope, async (tx) => [
    await latestRun(tx, user.orgId),
    (
      await rows<{ at: string | null }>(
        tx,
        sql`select greatest((select max(submitted_at) from declarations), (select max(created_at) from evidence), (select max(created_at) from audit_documents))::text as at`,
      )
    )[0]?.at ?? null,
  ] as const);
  const prevRef = prev ? { toMonth: prev.toMonth, finishedAt: prev.finishedAt ? new Date(prev.finishedAt).toISOString() : null } : null;
  const stale = analysisIsStale(prevRef, run.month, last ? new Date(last).toISOString() : null);
  const lines: AiRunLine[] = [];
  let runId = prev?.id ?? null;
  let stats = prev?.stats as Record<string, unknown> | null | undefined;

  if (stale || can(user.role, "analiz.calistir")) {
    const today = todayIstanbul();
    const orgMalls = (await withScope(user.scope, (tx) => tx.execute(sql`select app.org_mall_ids(${user.orgId}) as ids`)))[0]?.ids as number[];
    const t0 = Date.now();
    const r = await withScope({ orgId: user.orgId, userId: user.id, mallIds: orgMalls, tenantIds: "*", unitIds: "*" }, async (tx) => {
      const out = await runAndStoreAnalysis(tx, user.orgId, { fromMonth: addMonths(run.month, -17), toMonth: run.month, lastDataDate: addDays(today, -1), triggeredBy: user.id });
      await audit(tx, user, { action: "analiz.calistir", entity: "analysis_runs", entityId: out.runId, after: { bulgu: out.findings, sureMs: Date.now() - t0, kaynak: `ai_kosu:${run.id}` } });
      return out;
    });
    runId = r.runId;
    stats = r.stats as unknown as Record<string, unknown>;
    lines.push(
      L(stale ? "Yeni veri geldiği için analiz yeniden çalıştı (#{id}, {s} sn)" : "Analiz yeniden çalıştı (#{id}, {s} sn)", { id: r.runId, s: sec(Date.now() - t0) }),
      L("{r} mağaza-ay risk skoru, {f} kural bulgusu", { r: r.risks, f: r.findings }),
    );
  } else if (prev) {
    lines.push(L("Son analiz güncel (#{id}); analizden sonra yeni beyan ya da belge gelmedi.", { id: prev.id }));
  }
  if (!runId) return { status: "hata", abort: true, lines: [L("Analiz çalıştırılamadı.")] };

  const tests = (stats?.testler ?? {}) as Record<string, Record<string, number>>;
  const codes = Object.keys(tests).filter((k): k is StatTestCode => k in STAT_TESTS);
  const susp = codes.reduce((a, k) => a + (tests[k].supheli ?? 0), 0);
  const watch = codes.reduce((a, k) => a + (tests[k].izle ?? 0), 0);
  lines.push(L("{n} istatistik testi: {s} şüpheli, {i} izlenecek sonuç", { n: codes.length, s: susp, i: watch }));
  for (const k of codes.filter((x) => (tests[x].supheli ?? 0) > 0)) lines.push(L("{test}: {n} şüpheli", { test: STAT_TESTS[k].label, n: tests[k].supheli }));
  const reg = stats?.regresyon as { dogrulama?: { mape?: number } } | undefined;
  if (reg?.dogrulama?.mape != null) lines.push(L("Regresyon modeli ortalama sapma %{m}", { m: formatNumber(reg.dogrulama.mape * 100, 1) }));
  return {
    status: susp ? "uyari" : "tamam",
    count: codes.length,
    href: screen(user, [["denetim.gor", "/denetim"]]) ?? wizardStep(c, "analiz"),
    lines,
    patch: { analysisRunId: runId },
  };
}

async function kontroller(c: Ctx): Promise<Out> {
  const f = await getPortfolioFacts(c.user, c.run.mallIds);
  const g = f.grades;
  const lines = [
    L("{n} mağaza tüm kontrollerden geçti; karne notları A {a} · B {b} · C {c} · D {d} · E {e}", { n: f.stores.length, a: g.A ?? 0, b: g.B ?? 0, c: g.C ?? 0, d: g.D ?? 0, e: g.E ?? 0 }),
    ...f.bySource
      .filter((s) => s.stores > 0)
      .map((s) => (s.rentEffect > 0 ? L("{kaynak}: {n} mağaza, kira etkisi {tl}", { kaynak: s.label, n: s.stores, tl: tl(s.rentEffect) }) : L("{kaynak}: {n} mağaza", { kaynak: s.label, n: s.stores }))),
    L("Kesin bulgu {c} mağaza-ay, işaretli {f}; tahmini kira etkisi {tl}", { c: f.kpi.certain, f: f.kpi.flagged, tl: tl(f.totals.rentEffect) }),
  ];
  return {
    status: f.kpi.certain || (g.E ?? 0) ? "uyari" : "tamam",
    count: f.stores.length,
    href: screen(c.user, [["karne.gor", "/kiraci-karnesi"]]) ?? wizardStep(c, "analiz"),
    lines,
  };
}

const CASE_LIMIT = 25;

/**
 * Kesin bulgu kuyruğu mağaza-ay düzeyindedir; koşu mağaza başına tek vaka açar ve vaka kesin bulgulu ayları
 * kapsar (çok aylı vaka). Aralık başka bir vakayla kesişiyorsa yalnız son ay için vaka açılır.
 */
async function vaka(c: Ctx): Promise<Out> {
  const { user } = c;
  const f = await getPortfolioFacts(user, c.run.mallIds);
  const byUnit = new Map<number, { brand: string; code: string; months: string[]; loss: number }>();
  for (const q of f.certainQueue) {
    const u = byUnit.get(q.unit_id) ?? { brand: q.brand, code: q.unit_code, months: [], loss: 0 };
    u.months.push(q.month);
    u.loss += q.rent_loss;
    byUnit.set(q.unit_id, u);
  }
  const units = [...byUnit.entries()].sort((a, b) => b[1].loss - a[1].loss);
  const monthsTotal = f.certainQueue.length;
  if (!units.length) return { status: "tamam", count: 0, href: screen(user, [["denetim.gor", "/vakalar"]]), lines: [L("Vakası açılmamış kesin bulgu yok.")] };
  if (!can(user.role, "vaka.yonet")) {
    return {
      status: "atlandi",
      count: units.length,
      href: screen(user, [["denetim.gor", "/denetim"]]),
      lines: [L("Vaka açma denetçi yetkisi ister; {n} mağazada {m} mağaza-ay kesin bulgu denetçinin listesinde.", { n: units.length, m: monthsTotal })],
    };
  }
  const picked = units.slice(0, CASE_LIMIT);
  const res = await withScope(user.scope, async (tx) => {
    let opened = 0;
    let existing = 0;
    let skipped = 0;
    const names: string[] = [];
    for (const [unitId, u] of picked) {
      const months = [...u.months].sort();
      const first = months[0];
      const last = months[months.length - 1];
      const note = `AI denetim koşusu #${c.run.id}: kesin bulgu (${months.length === 1 ? formatMonth(first) : `${formatMonth(first)} – ${formatMonth(last)}, ${months.length} ay`}).`;
      // Dönem sözleşme devrine denk gelirse yalnız son ay için vaka açılır; o da belirlenemiyorsa mağaza atlanır.
      const tryOpen = async (from: string, to?: string) => {
        try {
          return await openCaseTx(tx, user, unitId, from, "risk_skoru", { monthTo: to, note });
        } catch (e) {
          if (e instanceof CaseScopeError) return null;
          throw e;
        }
      };
      let r = await tryOpen(first, last);
      if ((!r || !r.created) && first !== last) r = await tryOpen(last);
      if (!r) {
        skipped++;
        continue;
      }
      if (r.created) {
        opened++;
        if (names.length < 5) names.push(`${u.brand} ${u.code}`);
      } else existing++;
    }
    return { opened, existing, skipped, names };
  });
  const lines = [L("{n} mağazada {m} mağaza-ay kesin bulgu: {o} vaka açıldı (mağaza başına tek vaka)", { n: units.length, m: monthsTotal, o: res.opened })];
  if (res.existing) lines.push(L("{e} mağazanın bu dönemi kapsayan vakası zaten vardı", { e: res.existing }));
  if (res.skipped) lines.push(L("{s} mağazada dönem sözleşme devrine denk geldiği için vaka açılmadı; denetçi sözleşme bazında açmalı", { s: res.skipped }));
  if (res.names.length) lines.push(L("Yeni vakalar: {list}", { list: res.names.join(", ") }));
  if (units.length > CASE_LIMIT) lines.push(L("{n} mağaza daha Denetim masasında bekliyor (koşu en çok {k} vaka açar)", { n: units.length - CASE_LIMIT, k: CASE_LIMIT }));
  lines.push(L("Kiracıya belge talebi otomatik gitmez; vakadan siz gönderirsiniz."));
  return { status: "tamam", count: res.opened, href: "/vakalar", lines };
}

async function plan(c: Ctx): Promise<Out> {
  const f = await getPortfolioFacts(c.user, c.run.mallIds);
  const p = buildPlan(f.stores);
  const q = [1, 2, 3, 4].map((n) => p.lines.filter((l) => l.quarter === n).length);
  const lines = [
    L("{n} mağaza için denetim önerisi: {d} adam-gün, beklenen geri kazanım {tl}", { n: p.lines.length, d: formatNumber(p.totalDays, 1), tl: tl(p.expected) }),
    L("Çeyreklere dağılım: {a} · {b} · {c} · {d}", { a: q[0], b: q[1], c: q[2], d: q[3] }),
    ...p.lines.slice(0, 4).map((l) => L("{magaza}: {eylem}", { magaza: storeName(l.store), eylem: l.label })),
    L("Plan onayı AVM yönetiminde; koşu planı dondurmaz."),
  ];
  return { status: "tamam", count: p.lines.length, href: screen(c.user, [["plan.gor", "/denetim-plani"]]) ?? wizardStep(c, "plan"), lines };
}

async function hukuk(c: Ctx): Promise<Out> {
  const { user } = c;
  if (!can(user.role, "hukuk.gor")) return { status: "atlandi", lines: [L("Hukuki takip bu rolün yetkisi dışında; adım Finans, denetçi ve AVM yönetimi için çalışır.")] };
  const o = await getLegalOverview(user, c.run.mallIds);
  const kinds = Object.keys(LEGAL_KIND_INFO) as (keyof typeof LEGAL_KIND_INFO)[];
  const lines = [L("{n} ihtar adayı, anapara ve ceza toplamı {tl}", { n: o.candidates.length, tl: tl(o.candidates.reduce((a, x) => a + x.amount, 0)) })];
  for (const k of kinds) {
    const xs = o.candidates.filter((x) => x.kind === k);
    if (xs.length) lines.push(L("{tur}: {n} mağaza, {tl}", { tur: LEGAL_KIND_INFO[k].short, n: xs.length, tl: tl(xs.reduce((a, x) => a + x.amount, 0)) }));
  }
  lines.push(L("Açık hukuki dosya: {n}", { n: o.files.filter((x) => OPEN_STATUSES.includes(x.status)).length }));
  lines.push(L("Hukuki dosya kendiliğinden açılmaz; ihtar kararı ve avukat kontrolü sizde."));
  return { status: o.candidates.length ? "uyari" : "tamam", count: o.candidates.length, href: wizardStep(c, "hukuk") ?? "/hukuki", lines };
}

async function rapor(c: Ctx): Promise<Out> {
  const kinds = ["rapor_docx", "sunum_pptx", "calisma_xlsx"] as const;
  const lines: AiRunLine[] = [];
  let made = 0;
  for (const k of kinds) {
    const file = await buildFile(c.user, c.run.mallIds, k);
    if (!file) continue;
    made++;
    lines.push(L("{ad} · {kb} KB", { ad: file.filename, kb: formatNumber(file.buf.length / 1024, 0) }));
  }
  return { status: made === kinds.length ? "tamam" : "uyari", count: made, href: wizardStep(c, "rapor") ?? `/sihirbaz/otomatik?kosu=${c.run.id}#belgeler`, lines };
}

async function eposta(c: Ctx): Promise<Out> {
  const { user, run } = c;
  const status = c.persona.canApprove ? "taslak" : "onay_bekliyor";
  // Önceki koşuların gönderilmemiş taslakları bu koşununkiyle değişir (onay kutusunda iki benzer taslak birikmesin).
  const old = await withScope(user.scope, async (tx) => {
    const prev = await tx
      .select({ id: aiDrafts.id })
      .from(aiDrafts)
      .innerJoin(aiRuns, eq(aiRuns.draftId, aiDrafts.id))
      .where(and(eq(aiRuns.startedBy, user.id), eq(aiDrafts.createdBy, user.id), inArray(aiDrafts.status, ["taslak", "onay_bekliyor"])));
    if (!prev.length) return [];
    const ids = prev.map((p) => p.id);
    await tx.update(aiDrafts).set({ status: "iptal", updatedBy: user.id, updatedAt: new Date() }).where(inArray(aiDrafts.id, ids));
    for (const id of ids) await audit(tx, user, { action: "sihirbaz.taslak_iptal", entity: "ai_drafts", entityId: id, after: { neden: `ai_kosu:${run.id} yeni taslak hazırladı` } });
    return ids;
  });
  const id = await buildAndInsertDraft(user, run.mallIds, "yonetim_ozeti", null, { status, origin: `ai_kosu:${run.id}` });
  const [d] = await withScope(user.scope, (tx) => tx.select({ subject: aiDrafts.subject, recipients: aiDrafts.recipients, attachments: aiDrafts.attachments }).from(aiDrafts).where(eq(aiDrafts.id, id)));
  const lines = [
    L("Taslak #{id}: {konu}", { id, konu: d?.subject ?? "" }),
    L("Alıcı: {list}", { list: d?.recipients.length ? d.recipients.join(", ") : "-" }),
    L(status === "taslak" ? "E-posta gönderilmedi; metni ve alıcıları gözden geçirip siz onaylayınca gider." : "E-posta gönderilmedi; onay yetkisi olan kullanıcıya sunuldu."),
  ];
  if (old.length) lines.push(L("Önceki koşunun gönderilmemiş {n} taslağı bununla değiştirildi", { n: old.length }));
  return { status: "tamam", count: 1, href: `/sihirbaz?adim=onay&taslak=${id}`, lines, patch: { draftId: id } };
}

async function ozet(c: Ctx): Promise<Out> {
  const f = await getPortfolioFacts(c.user, c.run.mallIds);
  const sum = executiveSummary(f);
  const n = await portfolioNarration(c.user, f);
  const actions = portfolioActions(f).slice(0, 4);
  const lines = [L(sum.headline), ...actions.map((a) => (a.amount > 0 ? L("{baslik}: {n} kayıt, {tl}", { baslik: a.title, n: a.count, tl: tl(a.amount) }) : L("{baslik}: {n} kayıt", { baslik: a.title, n: a.count })))];
  return {
    status: "tamam",
    href: screen(c.user, [["panel.gor", "/panel"]]),
    lines,
    patch: { summary: { headline: sum.headline, paragraphs: n.paragraphs.length ? n.paragraphs : sum.paragraphs, bullets: sum.bullets } },
  };
}

const EXEC: Record<AutoStepKey, (c: Ctx) => Promise<Out>> = { veri, tahakkuk, analiz, kontroller, vaka, plan, hukuk, rapor, eposta, ozet };

/**
 * Tek adımı çalıştırır ve koşu kaydına ekler. Hata adımı "Çalışmadı" olarak yazar; veri yoksa ya da analiz
 * kurulamadıysa koşu yarıda kalır. Son adımdan sonra koşu tamamlanır.
 */
export async function executeAutoStep(user: AuthUser, persona: Persona, run: RunRow, key: AutoStepKey): Promise<{ step: AiRunStep; finished: boolean }> {
  const meta = AUTO_STEPS.find((s) => s.key === key)!;
  const t0 = Date.now();
  let out: Out;
  try {
    out = await EXEC[key]({ user, run, persona });
  } catch (e) {
    console.error(`ai_kosu ${run.id} ${key}`, e);
    out = { status: "hata", lines: [L("Adım çalışırken hata oluştu; diğer adımlar sürüyor.")] };
  }
  const step: AiRunStep = { key, status: out.status, title: meta.title, lines: out.lines, count: out.count ?? null, href: out.href ?? null, ms: Date.now() - t0, at: new Date().toISOString() };
  const last = key === AUTO_STEPS[AUTO_STEPS.length - 1].key;
  const finished = last || !!out.abort;
  await withScope(user.scope, async (tx) => {
    await tx
      .update(aiRuns)
      .set({
        steps: sql`${aiRuns.steps} || ${JSON.stringify([step])}::jsonb`,
        ...(out.patch?.analysisRunId ? { analysisRunId: out.patch.analysisRunId } : {}),
        ...(out.patch?.draftId ? { draftId: out.patch.draftId } : {}),
        ...(out.patch?.summary ? { summary: out.patch.summary } : {}),
        ...(finished ? { status: out.abort ? "hata" : "tamamlandi", finishedAt: new Date() } : {}),
      })
      .where(eq(aiRuns.id, run.id));
    if (finished) {
      await audit(tx, user, {
        action: "sihirbaz.otomatik_bitir",
        entity: "ai_runs",
        entityId: run.id,
        after: { durum: out.abort ? "hata" : "tamamlandi", adimlar: [...run.steps, step].map((s) => `${s.key}:${s.status}`) },
      });
    }
  });
  return { step, finished };
}
