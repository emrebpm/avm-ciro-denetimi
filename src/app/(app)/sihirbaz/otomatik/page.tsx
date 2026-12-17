import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { aiDrafts, aiRuns, users } from "@/db/schema";
import { withScope } from "@/db/scoped";
import { requirePermission, type AuthUser } from "@/lib/auth/session";
import { can, PRIVILEGED_ROLES, ROLE_LABELS, type Permission, type Role } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { latestRun, rows } from "@/server/queries/common";
import { getPortfolioFacts } from "@/server/wizard/facts";
import { wizardMode, wizardModel } from "@/server/wizard/ai";
import { AUTO_STATUS, AUTO_STEPS, RUN_STATUS, isResumable, lineText } from "@/domain/wizard/autopilot";
import { dataQuality } from "@/domain/wizard/facts";
import { DRAFT_STATUS, personaFor, type Persona } from "@/domain/wizard/personas";
import { formatDateTime, formatMonth, formatNumber } from "@/lib/format";
import { monthEnd } from "@/lib/dates";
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
import { EvidenceImportPanel } from "@/components/forms/evidence-import-panel";
import { BankImportPanel, type BankUnitOption } from "@/components/forms/bank-import-panel";
import { UploadTabs } from "@/components/wizard/upload-tabs";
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

/** İzni olan kurum içi roller (sistem yöneticisi en sonda) ve o rollerdeki etkin kullanıcılar: "kim yükler" notu. */
async function uploaders(user: AuthUser, perm: Permission): Promise<string> {
  const roles = PRIVILEGED_ROLES.filter((r) => can(r, perm)).sort((a, b) => Number(a === "sistem_yoneticisi") - Number(b === "sistem_yoneticisi"));
  const people = await withScope(user.scope, (tx) =>
    tx
      .select({ name: users.name, role: users.role })
      .from(users)
      .where(and(eq(users.orgId, user.orgId), eq(users.isActive, true), inArray(users.role, roles)))
      .orderBy(users.name),
  );
  const t = await getT();
  return roles
    .map((r: Role) => {
      const names = people.filter((p) => p.role === r).map((p) => p.name);
      const shown = names.slice(0, 2).join(", ") + (names.length > 2 ? ` +${names.length - 2}` : "");
      return names.length ? `${t(ROLE_LABELS[r])} (${shown})` : t(ROLE_LABELS[r]);
    })
    .join(` ${t("ya da")} `);
}

type UploadInfo = { z: number; zUnits: number; pos: number; posUnits: number; bank: number; bankUnits: number; units: BankUnitOption[] };

/** Dönemde yüklenmiş Z raporu, POS gün sonu ve banka ekstresi sayıları; ekstre için mağaza listesi. */
async function uploadInfo(user: AuthUser, mallIds: number[], month: string | null): Promise<UploadInfo> {
  const ids = sql.raw(`array[${mallIds.join(",") || 0}]::int[]`);
  return withScope(user.scope, async (tx) => {
    const [c] = month
      ? await rows<{ z: number; z_units: number; pos: number; pos_units: number; bank: number; bank_units: number }>(
          tx,
          sql`select count(*) filter (where e.kind = 'z_raporu')::int as z, count(distinct e.unit_id) filter (where e.kind = 'z_raporu')::int as z_units,
                     count(*) filter (where e.kind = 'pos_gun_sonu')::int as pos, count(distinct e.unit_id) filter (where e.kind = 'pos_gun_sonu')::int as pos_units,
                     (select count(*)::int from audit_documents a where a.kind = 'banka_ekstresi' and a.mall_id = any(${ids}) and a.period_start <= ${monthEnd(month)} and a.period_end >= ${month}) as bank,
                     (select count(distinct a.unit_id)::int from audit_documents a where a.kind = 'banka_ekstresi' and a.mall_id = any(${ids}) and a.period_start <= ${monthEnd(month)} and a.period_end >= ${month}) as bank_units
              from evidence e where e.mall_id = any(${ids}) and e.business_date between ${month} and ${monthEnd(month)}`,
        )
      : [];
    const list = await rows<{ id: number; mall: string; code: string; brand: string }>(
      tx,
      sql`select distinct on (u.id) u.id, m.code as mall, u.code, b.name as brand
          from units u join malls m on m.id = u.mall_id join leases l on l.unit_id = u.id join brands b on b.id = l.brand_id
          where u.mall_id = any(${ids}) and l.end_date >= current_date - interval '18 months'
          order by u.id, l.start_date desc`,
    );
    const multi = new Set(list.map((u) => u.mall)).size > 1;
    const units = list
      .sort((a, b) => a.mall.localeCompare(b.mall) || a.code.localeCompare(b.code, "tr", { numeric: true }))
      .map((u) => ({ id: u.id, label: `${multi ? `${u.mall} · ` : ""}${u.code} · ${u.brand}` }));
    return { z: c?.z ?? 0, zUnits: c?.z_units ?? 0, pos: c?.pos ?? 0, posUnits: c?.pos_units ?? 0, bank: c?.bank ?? 0, bankUnits: c?.bank_units ?? 0, units };
  });
}

/** Bir yükleme sekmesinin içeriği: ne yüklenir, kim yükler, dönem durumu; yetki varsa form, yoksa kimin yaptığı. */
async function UploadPanel({
  desc,
  who,
  status,
  allowed,
  template,
  extra,
  children,
}: {
  desc: string;
  who: string;
  status: string | null;
  allowed: boolean;
  template?: string;
  extra?: string;
  children: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <dl className="grid min-w-0 flex-1 grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 text-[12.5px]">
          <dt className="text-ink-3">{t("Ne yüklenir")}</dt>
          <dd className="text-ink">{t(desc)}</dd>
          <dt className="text-ink-3">{t("Kim yükler")}</dt>
          <dd className="text-ink">{who}</dd>
          {status ? (
            <>
              <dt className="text-ink-3">{t("Bu dönem")}</dt>
              <dd className="text-ink">{status}</dd>
            </>
          ) : null}
        </dl>
        {allowed && template ? <DownloadLink href={template} label="Şablonu indir" /> : null}
      </div>
      {allowed ? (
        children
      ) : (
        <Callout tone="info" title="Bu yükleme sizin rolünüzde yapılmaz">
          {t("Dosyayı yukarıdaki kişilere iletin; yüklendikten sonra AI denetimini buradan çalıştırabilirsiniz.")}
          {extra ? ` ${t(extra)}` : null}{" "}
          <Link href="/veri-yukleme" className="font-medium text-brand-500 underline">
            {t("Veri yükleme rehberi")}
          </Link>
        </Callout>
      )}
    </div>
  );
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
  const canEvidence = can(user.role, "mutabakat.yonet");
  const [info, whoImport, whoEvidence] = await Promise.all([uploadInfo(user, ids, f.hasData ? f.month : null), uploaders(user, "sozlesme.yonet"), uploaders(user, "mutabakat.yonet")]);
  const open = runs.find((r) => r.startedBy === user.id && isResumable(r));
  const period = f.hasData ? formatMonth(f.month) : null;
  const n = (v: number) => formatNumber(v);
  const evidenceStatus = period
    ? info.z || info.pos
      ? `${period}: ${t("{n} Z raporu ({u} mağaza)", { n: n(info.z), u: n(info.zUnits) })} · ${t("{n} POS gün sonu ({u} mağaza)", { n: n(info.pos), u: n(info.posUnits) })}`
      : `${period}: ${t("henüz Z raporu ya da POS gün sonu yok")}`
    : null;
  const bankStatus = period ? (info.bank ? `${period}: ${t("{n} ekstre ({u} mağaza)", { n: n(info.bank), u: n(info.bankUnits) })}` : `${period}: ${t("henüz banka ekstresi yok")}`) : null;
  const initialTab = canImport && !f.hasData ? "excel" : canEvidence ? "kanit" : "excel";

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
            <CardHeader title="1. Verileri toplu yükleyin" description={f.hasData ? "Sistemde veri var; yeni dosya yüklemeden de çalıştırabilirsiniz" : "Önce kira ve beyan verisi gerekli"} />
            <CardBody className="space-y-4">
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
              <UploadTabs
                initial={initialTab}
                tabs={[
                  {
                    key: "excel",
                    label: "Kira ve beyan (Excel)",
                    count: f.hasData ? `${n(f.kpi.declared)}/${n(f.kpi.expected)}` : null,
                    locked: !canImport,
                    children: (
                      <UploadPanel
                        desc="AVM, mağaza, kiracı, sözleşme ve aylık ciro beyanları tek Excel dosyasında. Kayıtlar güncellenir, silinmez."
                        who={whoImport}
                        status={period ? `${period}: ${t("{d} / {e} aylık beyan", { d: n(f.kpi.declared), e: n(f.kpi.expected) })}` : null}
                        allowed={canImport}
                        template="/api/veri-aktarimi/sablon"
                        extra="Kiracılar beyanlarını portaldan da girebilir."
                      >
                        <ImportPanel />
                      </UploadPanel>
                    ),
                  },
                  {
                    key: "kanit",
                    label: "Z raporu ve POS",
                    count: info.z + info.pos ? n(info.z + info.pos) : null,
                    locked: !canEvidence,
                    children: (
                      <UploadPanel
                        desc="Günlük ÖKC Z raporları ve banka POS gün sonları (.xlsx ya da .csv). Kayıt, cihazın kayıtlı olduğu mağazaya ve kiracıya yazılır."
                        who={whoEvidence}
                        status={evidenceStatus}
                        allowed={canEvidence}
                        template="/api/veri-aktarimi/kanit/sablon"
                        extra="Entegre mağazaların Z ve POS kayıtları API'den kendiliğinden gelir."
                      >
                        <EvidenceImportPanel />
                      </UploadPanel>
                    ),
                  },
                  {
                    key: "banka",
                    label: "Banka ekstresi",
                    count: info.bank ? n(info.bank) : null,
                    locked: !canEvidence,
                    children: (
                      <UploadPanel
                        desc="Kiracının banka hesap ekstresi (MT940 ya da CSV). Birden çok dosya seçilebilir; POS blokaj çözümü, nakit yatırma ve komisyon satırları ayrılır."
                        who={whoEvidence}
                        status={bankStatus}
                        allowed={canEvidence}
                      >
                        <BankImportPanel units={info.units} />
                      </UploadPanel>
                    ),
                  },
                ]}
              />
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
              <div className="flex flex-col items-start gap-2 pt-1">
                <LinkButton href={stepHref(persona.steps[0])} size="sm" arrow>
                  {t("Sihirbazla adım adım")}
                </LinkButton>
                <LinkButton href="/veri-yukleme" size="sm" arrow>
                  {t("Menüdeki 5 adımlı denetim akışı")}
                </LinkButton>
              </div>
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
                      <LinkButton href={s.href} size="sm" className="mt-1.5" arrow>
                        {t("Ekranı aç")}
                      </LinkButton>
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
                            <LinkButton href={s.href} size="sm" className="mt-1 flex w-fit" arrow>
                              {t("Ekranı aç")}
                            </LinkButton>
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
