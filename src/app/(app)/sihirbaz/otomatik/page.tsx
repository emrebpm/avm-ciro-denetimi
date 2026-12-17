import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, sql } from "drizzle-orm";
import { aiDrafts, aiRuns, users } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission, type AuthUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { latestRun } from "@/server/queries/common";
import { getPortfolioFacts } from "@/server/wizard/facts";
import { wizardMode, wizardModel } from "@/server/wizard/ai";
import { AUTO_STATUS, AUTO_STEPS, RUN_STATUS, isResumable, lineText } from "@/domain/wizard/autopilot";
import { dataQuality } from "@/domain/wizard/facts";
import { DRAFT_STATUS, personaFor, type Persona } from "@/domain/wizard/personas";
import { formatDateTime, formatMonth, formatNumber } from "@/lib/format";
import { param, toId, type SearchParams } from "@/lib/utils";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Callout, EmptyState } from "@/components/ui/callout";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { ImportPanel } from "@/components/forms/import-panel";
import { AutoRunner, type RunnerStep } from "@/components/wizard/auto-runner";
import { DownloadLink, stepHref } from "../_adimlar/ortak";

export const metadata = { title: "AI ile denetim" };

type RunRow = typeof aiRuns.$inferSelect & { starter: string | null };

/** Adımın bu rolde nasıl çalışacağı (başlamadan önce gösterilir). */
function stepNote(user: AuthUser, persona: Persona, key: (typeof AUTO_STEPS)[number]["key"]): string | null {
  switch (key) {
    case "tahakkuk":
      return !can(user.role, "kira.gor") ? "Bu rolde atlanır" : can(user.role, "kira.onayla") ? null : "Bu rolde yalnız okunur, yeniden hesaplanmaz";
    case "analiz":
      return can(user.role, "analiz.calistir") ? null : "Yeni beyan ya da belge geldiyse analiz yeniden çalışır";
    case "vaka":
      return can(user.role, "vaka.yonet") ? null : "Bu rolde vaka açılmaz, kesin bulgular sayılır";
    case "hukuk":
      return can(user.role, "hukuk.gor") ? null : "Bu rolde atlanır";
    case "eposta":
      return persona.canApprove ? "Gönderim sizin onayınızla" : "Onay yetkisi olan kullanıcıya sunulur";
    default:
      return null;
  }
}

const durationOf = (r: Pick<RunRow, "startedAt" | "finishedAt">) => (r.finishedAt ? (new Date(r.finishedAt).getTime() - new Date(r.startedAt).getTime()) / 1000 : null);

async function loadRun(user: AuthUser, id: number): Promise<RunRow | null> {
  const [r] = await withScope(user.scope, (tx) =>
    tx
      .select({ run: aiRuns, starter: users.name })
      .from(aiRuns)
      .leftJoin(users, eq(users.id, aiRuns.startedBy))
      .where(eq(aiRuns.id, id))
      .limit(1),
  );
  return r ? { ...r.run, starter: r.starter } : null;
}

async function recentRuns(user: AuthUser): Promise<RunRow[]> {
  const list = await withScope(user.scope, (tx) =>
    tx
      .select({ run: aiRuns, starter: users.name })
      .from(aiRuns)
      .leftJoin(users, eq(users.id, aiRuns.startedBy))
      .where(eq(aiRuns.orgId, user.orgId))
      .orderBy(desc(aiRuns.id))
      .limit(8),
  );
  return list.map((r) => ({ ...r.run, starter: r.starter }));
}

/**
 * "AI ile yap": veriler toplu yüklenir, sihirbaz tüm denetim adımlarını sırayla çalıştırıp ekranları doldurur
 * ve sonuca (özet, rapor, sunum, onaya bağlı e-posta taslağı) ulaşır. ?kosu=ID koşunun sonuç sayfasıdır.
 */
export default async function AutoPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("sihirbaz.kullan");
  const persona = personaFor(user.role);
  if (!persona) redirect("/");
  const sp = await searchParams;
  const runId = toId(param(sp, "kosu") ?? "");
  const t = await getT();
  const mode = wizardMode();
  const steps: RunnerStep[] = AUTO_STEPS.map((s) => ({ key: s.key, title: s.title, desc: s.desc, note: stepNote(user, persona, s.key) }));
  const modeBadge = (
    <Badge tone="neutral" title={mode === "claude" ? wizardModel() : undefined}>
      {mode === "claude" ? t("Metin: Claude") : t("Metin: kural tabanlı (demo)")}
    </Badge>
  );

  if (runId) {
    const run = await loadRun(user, runId);
    if (!run) {
      return (
        <>
          <PageHeader title="AI ile denetim" breadcrumbs={[{ label: "Denetim sihirbazı", href: "/sihirbaz" }, { label: "AI ile yap" }]} />
          <Card>
            <EmptyState title="Koşu bulunamadı">
              <Link href="/sihirbaz/otomatik" className="font-medium text-brand-500 hover:underline">
                {t("Yeni koşu başlat")}
              </Link>
            </EmptyState>
          </Card>
        </>
      );
    }
    return <RunResult user={user} persona={persona} run={run} steps={steps} modeBadge={modeBadge} />;
  }

  const { ids } = await getSelectedMallIds(user);
  const [f, prev, runs] = await Promise.all([getPortfolioFacts(user, ids), withScope(user.scope, (tx) => latestRun(tx, user.orgId)), recentRuns(user)]);
  const q = f.hasData ? dataQuality(f) : null;
  const canImport = can(user.role, "sozlesme.yonet");
  const open = runs.find((r) => r.startedBy === user.id && isResumable(r));

  return (
    <>
      <PageHeader
        title="AI ile denetim"
        description="Verileri toplu yükleyin; sihirbaz tüm denetim testlerini, adımları ve panelleri sırayla çalıştırır, ekranları doldurur ve sonuca ulaşır."
        breadcrumbs={[{ label: "Denetim sihirbazı", href: "/sihirbaz" }, { label: "AI ile yap" }]}
        meta={
          <>
            <Badge tone="brand">{t("Görünüm")}: {t(persona.label)}</Badge>
            {modeBadge}
            {f.hasData ? (
              <span>
                {t("Dönem")} {formatMonth(f.month)} · {f.mallNames.join(", ")}
              </span>
            ) : null}
          </>
        }
        actions={<LinkButton href={stepHref(persona.steps[0])}>{t("Kendim yapacağım")}</LinkButton>}
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="1. Verileri toplu yükleyin" description={f.hasData ? "Sistemde veri var; yeni dosya yüklemeden de çalıştırabilirsiniz" : "Önce veri gerekli"} />
            <CardBody className="space-y-3">
              {f.hasData ? (
                <StatGrid cols={4}>
                  <Stat label="Sözleşme" value={formatNumber(f.totals.leases)} hint={f.mallNames.join(", ")} />
                  <Stat label="Aylık beyan" value={`${f.kpi.declared} / ${f.kpi.expected}`} hint={formatMonth(f.month)} />
                  <Stat label="Veri kalitesi" value={`${q?.score ?? 0} / 100`} hint={t("Beyan, belge, sözleşme, dış veri")} />
                  <Stat label="Son analiz" value={prev ? `#${prev.id}` : "-"} hint={prev?.finishedAt ? formatDateTime(prev.finishedAt) : t("Henüz yok")} />
                </StatGrid>
              ) : (
                <Callout tone="warn" title="Henüz denetlenecek veri yok">
                  {t("Sözleşmeler ve aylık beyanlar içe aktarıldığında sihirbaz analizleri çalıştırır.")}
                </Callout>
              )}
              {canImport ? (
                <details open={!f.hasData} className="rounded-[var(--radius-card)] border border-line">
                  <summary className="cursor-pointer px-3 py-2 text-[13px] font-medium text-ink-2">
                    {t("Excel ile toplu aktarım")} · {t("AVM, mağaza, kiracı, sözleşme ve beyanlar tek dosyada")}
                  </summary>
                  <div className="border-t border-line p-3">
                    <p className="mb-3 text-[12.5px] text-ink-3">
                      {t("Şablon")}:{" "}
                      <a href="/api/veri-aktarimi/sablon" className="font-medium text-brand-500 hover:underline">
                        {t("Şablonu indir")}
                      </a>
                      . {t("Dosya önce kontrol edilir, onaylayınca kaydedilir; kayıtlar güncellenir, silinmez.")}
                    </p>
                    <ImportPanel />
                  </div>
                </details>
              ) : (
                <p className="text-[12.5px] text-ink-3">
                  {t("Toplu yükleme Finans ve sistem yöneticisi rolündedir; kiracılar beyanlarını portaldan, POS ve Z raporları entegrasyondan gelir.")}{" "}
                  <Link href="/veri-yukleme" className="font-medium text-brand-500 hover:underline">
                    {t("Veri yükleme rehberi")}
                  </Link>
                </p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="2. AI denetimi çalıştırın" description={t("{n} adım, sırayla; ekranlar dolar", { n: AUTO_STEPS.length })} />
            <AutoRunner steps={steps} resume={open ? { runId: open.id, steps: open.steps } : null} disabled={f.hasData ? null : "Önce verileri yükleyin"} />
          </Card>
        </div>
        <aside className="space-y-4">
          <Card>
            <CardHeader title="Sizin onayınız olmadan" />
            <CardBody>
              <ul className="list-disc space-y-1 pl-4 text-[12.5px] text-ink-2">
                <li>{t("E-posta gönderilmez; yönetime giden taslak onay kutusuna düşer.")}</li>
                <li>{t("Kiracıya belge talebi ya da ihtar gitmez, hukuki dosya açılmaz.")}</li>
                <li>{t("Tahakkuk onaylanmaz, ERP'ye aktarılmaz; denetim planı dondurulmaz.")}</li>
                <li>{t("Rakamlar platformda hesaplanır; Claude'a kiracı adı yerine takma ad gider.")}</li>
              </ul>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Kendim yapacağım" />
            <CardBody className="space-y-2 text-[12.5px] text-ink-2">
              <p>{t("Normal akış: adımları sırayla siz yürütürsünüz.")}</p>
              <p className="flex flex-col gap-1">
                <Link href={stepHref(persona.steps[0])} className="font-medium text-brand-500 hover:underline">
                  {t("Sihirbazla adım adım")} →
                </Link>
                <Link href="/veri-yukleme" className="font-medium text-brand-500 hover:underline">
                  {t("Menüdeki 5 adımlı denetim akışı")} →
                </Link>
              </p>
            </CardBody>
          </Card>
          <RunList runs={runs} />
        </aside>
      </div>
    </>
  );
}

async function RunList({ runs }: { runs: RunRow[] }) {
  const t = await getT();
  if (!runs.length) return null;
  return (
    <Card>
      <CardHeader title="Son koşular" />
      <TableWrap label="Son koşular">
        <Table>
          <THead>
            <TR>
              <TH>{t("Koşu")}</TH>
              <TH>{t("Durum")}</TH>
              <TH numeric>{t("Adım")}</TH>
            </TR>
          </THead>
          <tbody>
            {runs.map((r) => {
              const st = RUN_STATUS[r.status as keyof typeof RUN_STATUS] ?? RUN_STATUS.hata;
              return (
                <TR key={r.id}>
                  <TD>
                    <Link href={`/sihirbaz/otomatik?kosu=${r.id}`} className="font-medium text-brand-500 hover:underline">
                      #{r.id}
                    </Link>
                    <span className="block text-[11.5px] text-ink-3">
                      {formatDateTime(r.startedAt)} · {r.starter ?? "-"}
                    </span>
                  </TD>
                  <TD>
                    <Badge tone={st.tone}>{t(st.label)}</Badge>
                  </TD>
                  <TD numeric>
                    {r.steps.length} / {AUTO_STEPS.length}
                  </TD>
                </TR>
              );
            })}
          </tbody>
        </Table>
      </TableWrap>
    </Card>
  );
}

async function RunResult({ user, persona, run, steps, modeBadge }: { user: AuthUser; persona: Persona; run: RunRow; steps: RunnerStep[]; modeBadge: React.ReactNode }) {
  const t = await getT();
  const st = RUN_STATUS[run.status as keyof typeof RUN_STATUS] ?? RUN_STATUS.hata;
  const mine = run.startedBy === user.id;
  const live = mine && isResumable(run);
  const by = new Map(run.steps.map((s) => [s.key, s]));
  const count = (k: string) => by.get(k)?.count ?? null;
  const warn = run.steps.filter((s) => s.status === "uyari" || s.status === "hata").length;
  const [draft] = run.draftId
    ? await withScope(user.scope, (tx) => tx.select({ id: aiDrafts.id, status: aiDrafts.status, subject: aiDrafts.subject, recipients: aiDrafts.recipients }).from(aiDrafts).where(eq(aiDrafts.id, run.draftId!)).limit(1))
    : [];
  const draftStatus = draft ? (DRAFT_STATUS[draft.status as keyof typeof DRAFT_STATUS] ?? { label: draft.status, tone: "neutral" as const }) : null;
  const secs = durationOf(run);
  const malls = run.mallIds.length
    ? await withScope(user.scope, (tx) => tx.execute(sql`select string_agg(name, ', ' order by name) as names from malls where id = any(${sql.raw(`array[${run.mallIds.map(Number).join(",")}]::int[]`)})`))
    : [];
  const mallNames = (malls[0]?.names as string | null) ?? "";

  return (
    <>
      <PageHeader
        title={t("AI denetim koşusu #{id}", { id: run.id })}
        breadcrumbs={[{ label: "Denetim sihirbazı", href: "/sihirbaz" }, { label: "AI ile yap", href: "/sihirbaz/otomatik" }, { label: `#${run.id}` }]}
        meta={
          <>
            <Badge tone={st.tone}>{t(st.label)}</Badge>
            {modeBadge}
            <span>
              {t("Dönem")} {formatMonth(run.month)} · {mallNames}
            </span>
            <span>
              {formatDateTime(run.startedAt)} · {run.starter ?? "-"}
              {secs != null ? ` · ${t("{s} sn", { s: formatNumber(secs, 0) })}` : ""}
            </span>
          </>
        }
        actions={
          <>
            <LinkButton href="/sihirbaz/otomatik" variant="primary">
              {t("Yeniden çalıştır")}
            </LinkButton>
            <LinkButton href={stepHref(persona.steps[0])}>{t("Kendim devam edeceğim")}</LinkButton>
          </>
        }
      />
      {live ? (
        <Card className="mb-4">
          <CardHeader title="Koşu yarıda" description="Kaldığı adımdan sürdürebilirsiniz" />
          <AutoRunner steps={steps} resume={{ runId: run.id, steps: run.steps }} />
        </Card>
      ) : null}
      {run.status === "hata" && !live ? (
        <Callout tone="critical" title="Koşu yarıda kaldı" className="mb-4">
          {t("Çalışmayan adımın nedenini aşağıda görebilirsiniz. Veriyi tamamlayıp yeniden çalıştırın.")}
        </Callout>
      ) : null}
      <StatGrid cols={5} className="mb-4">
        <Stat label="Tamamlanan adım" value={`${run.steps.length} / ${AUTO_STEPS.length}`} hint={warn ? t("{n} adımda dikkat", { n: warn }) : t("Uyarı yok")} />
        <Stat label="Analiz" value={run.analysisRunId ? `#${run.analysisRunId}` : "-"} hint={t("{n} istatistik testi", { n: count("analiz") ?? 0 })} />
        <Stat label="Açılan vaka" value={by.get("vaka")?.status === "atlandi" ? "-" : formatNumber(count("vaka") ?? 0)} hint={by.get("vaka")?.status === "atlandi" ? t("Bu rolde vaka açılmaz") : undefined} />
        <Stat label="İhtar adayı" value={by.get("hukuk")?.status === "atlandi" ? "-" : formatNumber(count("hukuk") ?? 0)} />
        <Stat label="E-posta taslağı" value={draft ? `#${draft.id}` : "-"} hint={draftStatus ? t(draftStatus.label) : undefined} />
      </StatGrid>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {run.summary ? (
            <Card>
              <CardHeader title="Sonuç: yönetici özeti" description={run.generator === "demo" ? t("Kural tabanlı metin") : t("Claude ile yazıldı; rakamlar platformdan")} />
              <CardBody className="space-y-2 text-[13.5px] text-ink-2">
                <p className="text-[14px] font-semibold text-ink">{run.summary.headline}</p>
                {run.summary.paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                {run.summary.bullets.length ? (
                  <ul className="list-disc space-y-0.5 pl-5">
                    {run.summary.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                ) : null}
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Adımlar ve doldurulan ekranlar" />
            <ol className="divide-y divide-line md:hidden">
              {AUTO_STEPS.map((m, i) => {
                const s = by.get(m.key);
                const meta = s ? AUTO_STATUS[s.status] : null;
                return (
                  <li key={m.key} className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="num text-[12px] text-ink-3">{i + 1}.</span>
                      <span className="text-[13.5px] font-semibold text-ink">{t(m.title)}</span>
                      {meta ? <Badge tone={meta.tone}>{meta.mark} {t(meta.label)}</Badge> : <Badge tone="neutral">{t("Çalışmadı")}</Badge>}
                    </div>
                    {s ? (
                      <ul className="mt-1 space-y-0.5 text-[12.5px] text-ink-2">
                        {s.lines.map((l, j) => (
                          <li key={j}>{lineText(t, l)}</li>
                        ))}
                      </ul>
                    ) : null}
                    {s?.href ? (
                      <Link href={s.href} className="mt-1 inline-block text-[12.5px] font-medium text-brand-500 hover:underline">
                        {t("Ekranı aç")} →
                      </Link>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <TableWrap label="Koşu adımları" className="hidden md:block">
              <Table>
                <THead>
                  <TR>
                    <TH className="w-8">#</TH>
                    <TH>{t("Adım")}</TH>
                    <TH>{t("Durum")}</TH>
                    <TH>{t("Sonuç")}</TH>
                    <TH numeric>{t("Süre")}</TH>
                  </TR>
                </THead>
                <tbody>
                  {AUTO_STEPS.map((m, i) => {
                    const s = by.get(m.key);
                    const meta = s ? AUTO_STATUS[s.status] : null;
                    return (
                      <TR key={m.key} className="[&>td]:align-top">
                        <TD className="num text-ink-3">{i + 1}</TD>
                        <TD className="min-w-40">
                          <span className="font-medium text-ink">{t(m.title)}</span>
                          {s?.href ? (
                            <Link href={s.href} className="block text-[12px] font-medium text-brand-500 hover:underline">
                              {t("Ekranı aç")} →
                            </Link>
                          ) : null}
                        </TD>
                        <TD>{meta ? <Badge tone={meta.tone}>{meta.mark} {t(meta.label)}</Badge> : <Badge tone="neutral">{t("Çalışmadı")}</Badge>}</TD>
                        <TD className="min-w-64 text-[12.5px] text-ink-2">
                          {s ? (
                            <ul className="space-y-0.5">
                              {s.lines.map((l, j) => (
                                <li key={j}>{lineText(t, l)}</li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-ink-3">{t(m.desc)}</span>
                          )}
                        </TD>
                        <TD numeric className="text-ink-3">
                          {s ? formatNumber(s.ms / 1000, 1) : ""}
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
        </div>
        <aside className="space-y-4">
          <Card id="belgeler">
            <CardHeader title="Rapor ve sunum" />
            <CardBody className="flex flex-col items-stretch gap-2">
              <DownloadLink href="/api/sihirbaz/rapor.docx" label="Denetim raporu (Word)" primary />
              <DownloadLink href="/api/sihirbaz/rapor.docx?hedef=yonetim" label="Yönetim raporu (Word)" note="Kiracı ayrıntısı kısaltılmış sürüm" />
              <DownloadLink href="/api/sihirbaz/sunum.pptx" label="Yönetim sunumu (PowerPoint)" />
              <DownloadLink href="/api/sihirbaz/calisma.xlsx" label="Çalışma kâğıdı (Excel)" />
              <p className="text-[11.5px] text-ink-3">{t("Belgeler indirildiği anın verisiyle yeniden üretilir.")}</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Yönetime e-posta" />
            <CardBody className="space-y-2 text-[12.5px] text-ink-2">
              {draft && draftStatus ? (
                <>
                  <p className="flex flex-wrap items-center gap-2">
                    <Badge tone={draftStatus.tone}>{t(draftStatus.label)}</Badge>
                    <span className="font-medium text-ink">#{draft.id}</span>
                  </p>
                  <p className="text-ink">{draft.subject}</p>
                  <p className="text-ink-3">{draft.recipients.join(", ") || t("Alıcı seçilmedi")}</p>
                  <LinkButton href={stepHref("onay", { taslak: draft.id })} variant="primary" className="w-full justify-center">
                    {draft.status === "taslak" ? t("Gözden geçir ve onayla") : t("Taslağı aç")}
                  </LinkButton>
                  <p className="text-[11.5px] text-ink-3">{persona.canApprove ? t("E-posta yalnız siz onaylayınca gider.") : t("Onay yetkisi olan kullanıcı gönderir.")}</p>
                </>
              ) : (
                <p className="text-ink-3">{t("Bu koşuda e-posta taslağı hazırlanmadı.")}</p>
              )}
            </CardBody>
          </Card>
        </aside>
      </div>
    </>
  );
}
