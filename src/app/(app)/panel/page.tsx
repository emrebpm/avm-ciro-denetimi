import Link from "next/link";
import { ArrowRight, ChevronRight, Clock3, FileCheck2, ReceiptText, Wallet } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { getDashboard, type PriorityOrder } from "@/server/queries/dashboard";
import { formatDate, formatDateTime, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { RiskBadge } from "@/components/ui/badge";
import { RiskMeter } from "@/components/ui/meter";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { MonthBars } from "@/components/charts/month-bars";
import { BarList } from "@/components/charts/bar-list";
import { RiskDistribution, type RiskPart } from "@/components/charts/risk-distribution";
import { Sparkline } from "@/components/charts/sparkline";
import { FindingItem } from "@/components/domain/finding-card";
import { getT } from "@/lib/i18n/server";
import { Tx } from "@/components/ui/tx";
import type { TFunc } from "@/lib/i18n";
import { EmptyState } from "@/components/ui/callout";
import { RuleCodes, splitCodes } from "@/components/domain/rule-codes";
import { can } from "@/lib/auth/rbac";
import { getRecentCaseActivity } from "@/server/queries/cases";
import { CASE_EVENT_LABELS } from "@/domain/labels";
import { getDataState } from "@/server/queries/setup-state";
import { GettingStarted } from "@/components/domain/getting-started";
import { AiAuditBanner } from "@/components/domain/ai-audit-banner";
import { HowCalc } from "@/components/ui/how-calc";
import { Segmented } from "@/components/ui/tabs";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { param, type SearchParams } from "@/lib/utils";
import { eachMonth } from "@/lib/dates";

export const metadata = { title: "Genel bakış" };

const LEVELS = [
  { key: "kritik", label: "Kritik", hint: "Kesin bulgu (belgeye dayalı)" },
  { key: "yuksek", label: "Yüksek", hint: "Risk puanı 60-89" },
  { key: "orta", label: "Orta", hint: "Risk puanı 30-59" },
  { key: "dusuk", label: "Düşük", hint: "Risk puanı 30'un altında" },
] as const;

const EVENT_DOT: Record<string, string> = { karar: "bg-good", kiraci_yaniti: "bg-[var(--chart-4)]", belge_talebi: "bg-ink-3", olusturuldu: "bg-ink" };

export default async function PanelPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("panel.gor");
  const sira = param(await searchParams, "sira");
  const order: PriorityOrder = sira === "risk" || sira === "etki" ? sira : "oncelik";
  // Yeni ortam: sözleşme yüklenmeden göstergeler anlamsız (hepsi sıfır); kurulum adımları gösterilir.
  const state = await getDataState(user);
  if (state.leases === 0 || state.declarations === 0)
    return (
      <>
        <PageHeader title="Genel bakış" description="Veriler yüklendikçe göstergeler, risk puanları ve beyan takibi burada dolar." />
        {can(user.role, "sihirbaz.kullan") ? <AiAuditBanner user={user} hasData={false} layout="hero" className="mb-5" /> : null}
        <div className="max-w-3xl">
          <GettingStarted state={state} canImport={can(user.role, "sozlesme.yonet")} canUsers={can(user.role, "kullanici.yonet")} />
        </div>
      </>
    );
  const { ids } = await getSelectedMallIds(user);
  const malls = await getUserMalls(user);
  const canAudit = can(user.role, "denetim.gor");
  const [d, activity] = await Promise.all([getDashboard(user, ids, { order }), canAudit ? getRecentCaseActivity(user, ids, 5) : Promise.resolve(null)]);
  const scopeLabel = ids.length === malls.length && malls.length > 1 ? "Portföy (tüm AVM'ler)" : malls.filter((m) => ids.includes(m.id)).map((m) => m.name).join(", ");
  const totalUnits = d.distribution.reduce((s, x) => s + x.n, 0);
  const aydPerM2 = d.ayd?.value;
  const missingDecl = d.kpi.expected - d.kpi.declared;
  const queueLoss = d.certainQueue.reduce((s, q) => s + q.rent_loss, 0);
  const groups = groupCertain(d.certainQueue);
  const queueUnits = groups.length;
  const t = await getT();
  const todo = [
    canAudit && d.certainQueue.length
      ? { key: "kesin", label: t("Vakası açılmamış kesin bulgu · {u} mağaza, {n} mağaza-ay", { u: queueUnits, n: d.certainQueue.length }), n: d.certainQueue.length, amount: queueLoss, amountLabel: t("tahmini kira etkisi, tüm aylar"), href: "#kesin-bulgular", cta: "Listeyi gör", alarm: true }
      : null,
    missingDecl > 0 && can(user.role, "beyan.takip") ? { key: "eksik", label: t("{m} beyanı gelmeyen mağaza", { m: formatMonth(d.month) }), n: missingDecl, amount: null, amountLabel: "", href: "/beyanlar", cta: "Beyan takibi", alarm: true } : null,
    // İş listesinde yalnız rolün yapabileceği işler: düzeltme onayı ve tahakkuk onayı finansın işidir.
    d.pending && d.pending.corrections > 0 && can(user.role, "duzeltme.onayla") ? { key: "duzeltme", label: t("Onay bekleyen düzeltme talebi"), n: d.pending.corrections, amount: null, amountLabel: "", href: "/beyanlar?sekme=duzeltme", cta: "İncele", alarm: false } : null,
    can(user.role, "kira.onayla") && d.pending && d.pending.drafts > 0 ? { key: "tahakkuk", label: t("Onay bekleyen tahakkuk"), n: d.pending.drafts, amount: null, amountLabel: "", href: "/ciro-kirasi", cta: "Ciro kirası", alarm: false } : null,
    canAudit && d.zMissing.length > 0
      ? { key: "zyok", label: t("Belge protokolü olduğu hâlde {m} Z raporu gelmeyen mağaza", { m: formatMonth(d.month) }), n: d.zMissing.length, amount: null, amountLabel: "", href: "#z-gelmeyen", cta: "Listeyi gör", alarm: false }
      : null,
    canAudit && d.kpi.openCases > 0 ? { key: "vaka", label: t("Açık vaka"), n: d.kpi.openCases, amount: null, amountLabel: "", href: "/vakalar", cta: "Vakalar", alarm: false } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  const year = d.today.slice(0, 4);
  const lastYear = String(Number(year) - 1);
  const prevNet = d.kpi.monthYoy != null ? d.kpi.monthNet / (1 + d.kpi.monthYoy) : null;
  const showAi = can(user.role, "sihirbaz.kullan");
  const riskParts: RiskPart[] = LEVELS.map((l) => ({
    key: l.key,
    label: l.label,
    hint: l.hint,
    n: d.distribution.find((x) => x.level === l.key)?.n ?? 0,
    href: `/denetim?${new URLSearchParams({ ay: d.month, duzey: l.key }).toString()}`,
  }));

  // Yüzen kart düzeni: geniş ekranda ana sütun + sağda dar iş sütunu. Daha dar ekranda iki sarmalayıcı "contents" olur,
  // kartlar tek ızgarada order sınıflarıyla şu sırayla dizilir: AI, göstergeler, öncelikli işler, denetim durumu, grafik,
  // kesin bulgular, öncelikli mağazalar, m², vaka hareketleri, Z gelmeyenler (lg'de bazıları yan yana).
  const showCertain = canAudit && d.certainQueue.length > 0;
  const showZ = canAudit && d.zMissing.length > 0;
  return (
    <>
      <PageHeader
        title="Genel bakış"
        description={`${t(scopeLabel)} · ${t("Son tamamlanan ay: {m}", { m: formatMonth(d.month) })}`}
        meta={
          d.run ? (
            <span className="inline-flex items-center gap-1.5" title={`Model ${d.run.modelVersion.replace(/^mvp-/, "")}`}>
              <span aria-hidden className="size-1.5 rounded-full bg-good" />
              {t("Son analiz")} {formatDateTime(d.run.finishedAt)}
            </span>
          ) : null
        }
        actions={
          <>
            <LinkButton href="/raporlar" variant="secondary">Dönem raporları</LinkButton>
            {canAudit ? (
              <LinkButton href="/denetim" variant={showAi ? "secondary" : "primary"}>
                {t("Denetim masası")} <ArrowRight aria-hidden />
              </LinkButton>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
        {/* Ana sütun */}
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-5">
          {showAi ? <AiAuditBanner user={user} hasData layout="hero" className="order-1 lg:col-span-2" /> : null}

          {/* Ana göstergeler: net ciro ekranın odağı, diğer üçü destekleyici kartlar. */}
          <section aria-label={t("Ana göstergeler")} className="order-2 grid gap-4 sm:grid-cols-3 sm:gap-5 lg:col-span-2 min-[1600px]:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]">
            <div className="@container flex min-w-0 flex-col rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)] sm:col-span-3 sm:p-5 xl:p-6 min-[1600px]:col-span-1">
              <div className="flex items-start justify-between gap-3">
                <p className="flex items-center gap-1 text-[13px] font-medium text-ink-3">
                  {t("{m} net ciro", { m: formatMonth(d.month) })}
                  {d.kpi.monthYoy != null ? (
                    <HowCalc
                      topic="yillik_degisim"
                      rows={[
                        { label: "Bu dönem", value: formatTL(d.kpi.monthNet) },
                        { label: "Geçen yılın aynı ayı", value: formatTL(prevNet) },
                        { label: "Değişim", value: formatPercent(d.kpi.monthYoy, 1, true), strong: true },
                      ]}
                    />
                  ) : null}
                </p>
                <span aria-hidden className="-mt-1 -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-50 text-brand-600">
                  <Wallet className="size-[18px]" strokeWidth={1.75} />
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-end gap-x-8 gap-y-3 min-[1600px]:flex-col min-[1600px]:items-stretch">
                <div>
                  <p className="kpi-value text-[34px] leading-[1.05] font-bold text-ink @[260px]:text-[40px]">{formatTLCompact(d.kpi.monthNet)}</p>
                  <p className="mt-2 text-[12.5px] leading-snug text-ink-3">
                    {d.kpi.monthYoy != null ? (
                      <span className={`num mr-1.5 inline-flex items-center rounded-[5px] px-1.5 py-px text-[12px] font-semibold ${d.kpi.monthYoy >= 0 ? "bg-good-bg text-good" : "bg-critical-bg text-critical"}`}>
                        {d.kpi.monthYoy >= 0 ? "▲" : "▼"} {formatPercent(d.kpi.monthYoy, 1, true)}
                      </span>
                    ) : null}
                    {t("geçen yılın aynı ayına göre")}
                    {prevNet != null ? <span className="num whitespace-nowrap"> ({formatTLCompact(prevNet)})</span> : null}
                  </p>
                </div>
                <div className="min-w-[180px] flex-1 sm:ml-auto sm:max-w-[420px] min-[1600px]:mt-auto min-[1600px]:ml-0 min-[1600px]:max-w-none">
                  <Sparkline
                    label={t("{y} ve {ly} aylık net ciro eğilimi", { y: year, ly: lastYear })}
                    current={d.trend.map((p) => (p.current == null ? null : Number(p.current)))}
                    previous={d.trend.map((p) => (p.previous == null ? null : Number(p.previous)))}
                  />
                  <p className="mt-1.5 flex items-center gap-3 text-[11.5px] text-ink-3">
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden className="h-[2px] w-3 rounded-full bg-[var(--chart-1)]" />
                      {year}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden className="w-3 border-t-[1.5px] border-dashed border-[var(--chart-2)]" />
                      {lastYear}
                    </span>
                  </p>
                </div>
              </div>
            </div>
            <Stat
              label={t("{m} aylık beyanları", { m: formatMonth(d.month) })}
              value={`${d.kpi.declared} / ${d.kpi.expected}`}
              icon={<FileCheck2 />}
              hint={t("{a} eksik · {b} geç · son gün sözleşmeye göre (genel {d})", { a: d.kpi.expected - d.kpi.declared, b: d.kpi.late, d: formatDate(d.kpi.dueDate) })}
            />
            <Stat label="Z raporu olan ciro payı" value={formatPercent(d.kpi.evidence.zShare)} icon={<ReceiptText />} hint={<EvidenceSplit e={d.kpi.evidence} t={t} />} />
            <Stat
              label="Zamanında beyan oranı"
              value={formatPercent(d.kpi.onTimeShare)}
              icon={<Clock3 />}
              explain={
                <HowCalc
                  topic="zamaninda_beyan"
                  rows={[
                    { label: "Zamanında verilen", value: String(d.kpi.onTime) },
                    { label: "Beklenen beyan", value: String(d.kpi.expected) },
                    { label: "Oran", value: formatPercent(d.kpi.onTimeShare), strong: true },
                  ]}
                />
              }
              // Hedefin 1 puan altına kadar amber, daha aşağısı kırmızı (W19).
              tone={d.kpi.onTimeShare == null || d.kpi.onTimeShare >= 0.95 ? undefined : d.kpi.onTimeShare >= 0.94 ? "warn" : "alarm"}
              hint={<OnTimeTarget share={d.kpi.onTimeShare} onTime={d.kpi.onTime} expected={d.kpi.expected} t={t} />}
            />
          </section>

          <Card className="order-5 lg:col-span-2">
            <CardHeader title="Aylık net ciro" description={`${year} · ${t("KDV hariç, tüm mağazalar")} · ${t("{m} vurgulu", { m: formatMonth(d.month) })}`} />
            <CardBody>
              <MonthBars
                data={d.trend.map((p) => ({ x: p.x, xLabel: p.xLabel, current: p.current == null ? null : Number(p.current), previous: p.previous == null ? null : Number(p.previous) }))}
                selected={d.month.slice(0, 4) === year ? Number(d.month.slice(5, 7)) - 1 : null}
                currentLabel={year}
                previousLabel={t("{y} aynı ay", { y: lastYear })}
                label={t("{y} ve {ly} aylık net ciro eğilimi", { y: year, ly: lastYear })}
                height={270}
              />
            </CardBody>
          </Card>

          {showCertain ? (
            <Card id="kesin-bulgular-kart" className="order-6 lg:col-span-2">
              <div id="kesin-bulgular" />
              <CardHeader
                title="Vakası açılmamış kesin bulgular"
                description={`Tüm aylar · ${queueUnits} mağaza, ${d.certainQueue.length} mağaza-ay · toplam etki ${formatTL(queueLoss)} · mağaza bazında, etkisi büyük olan üstte`}
              />
              <CertainGroups groups={groups.slice(0, 5)} canOpen={can(user.role, "vaka.yonet")} t={t} />
              {groups.length > 5 ? (
                <details className="group border-t border-line-soft">
                  <summary className="disclosure px-4 py-3 text-[13px] font-semibold text-brand-600 hover:bg-brand-50 sm:px-5">
                    <span className="group-open:hidden">Tümünü göster ({groups.length - 5} mağaza daha)</span>
                    <span className="hidden group-open:inline">Kısalt</span>
                  </summary>
                  <CertainGroups groups={groups.slice(5)} canOpen={can(user.role, "vaka.yonet")} t={t} />
                </details>
              ) : null}
            </Card>
          ) : null}

          <Card className="order-7 lg:col-span-2">
            <CardHeader
              title="Öncelikli mağazalar"
              description={`${formatMonth(d.month)} · ${t(ORDER_HINT[order])}`}
              actions={
                <>
                  <Segmented
                    active={order}
                    items={[
                      { key: "oncelik", label: "Öncelik", href: "?sira=oncelik" },
                      { key: "risk", label: "Risk", href: "?sira=risk" },
                      { key: "etki", label: "Kira etkisi", href: "?sira=etki" },
                    ]}
                  />
                  {canAudit ? <LinkButton href="/denetim" size="sm">Tümü</LinkButton> : null}
                </>
              }
            />
            {d.topRisks.length ? (
              <>
                <ul className="divide-y divide-line-soft sm:hidden">
                  {d.topRisks.map((r) => (
                    <li key={r.unit_id} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link href={`/magazalar/${r.unit_id}`} className="font-semibold text-brand-600">
                            {r.brand}
                          </Link>
                          <p className="truncate text-[12px] text-ink-3">
                            {r.mall} · <span className="code">{r.unit_code}</span>
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <RiskMeter value={r.probability} />
                          <RiskBadge probability={r.probability} />
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <RuleCodes codes={splitCodes(r.rules)} />
                        <span className="num shrink-0 text-[12.5px] text-ink-3">
                          Kira etkisi <span className="font-semibold text-ink">{formatTL(r.est_rent_loss)}</span>
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
                <TableWrap className="hidden sm:block">
                  <Table>
                    <THead>
                      <tr>
                        <TH>Mağaza</TH>
                        <TH>Risk</TH>
                        <TH>Kurallar</TH>
                        <TH numeric>Kira etkisi</TH>
                      </tr>
                    </THead>
                    <tbody>
                      {d.topRisks.map((r) => (
                        <TR key={r.unit_id}>
                          <TD className="max-w-[260px]">
                            <Link href={`/magazalar/${r.unit_id}`} className="font-semibold text-brand-600 hover:underline hover:underline-offset-[3px]">
                              {r.brand}
                            </Link>
                            <p className="truncate text-[12px] text-ink-3" title={`${r.mall} · ${r.unit_code} · ${r.category}`}>
                              {r.mall} · <span className="code">{r.unit_code}</span> · {r.category}
                            </p>
                          </TD>
                          <TD>
                            <div className="flex items-center gap-2">
                              <RiskMeter value={r.probability} />
                              <RiskBadge probability={r.probability} />
                            </div>
                          </TD>
                          <TD>
                            <RuleCodes codes={splitCodes(r.rules)} />
                          </TD>
                          <TD numeric>
                            <span className="font-semibold">{formatTL(r.est_rent_loss)}</span>
                            <span className="block text-[11.5px] text-ink-3">{t("fark {v}", { v: formatTLCompact(r.est_turnover_gap) })}</span>
                          </TD>
                        </TR>
                      ))}
                    </tbody>
                  </Table>
                </TableWrap>
              </>
            ) : (
              <EmptyState title="Bu ay inceleme gerektiren mağaza yok" />
            )}
          </Card>

          <Card className={`order-8 ${activity ? "" : "lg:col-span-2"}`}>
            <CardHeader title="Kategori m² verimliliği" description={`${formatMonth(d.month)} · ${t("aylık TL/m², yanında yıllık değişim")}`} />
            <CardBody>
              <BarList
                dense
                asideLabel={t("Yıllık")}
                valueLabel="TL/m²"
                compare={aydPerM2 ? { above: t("AYD üstünde"), below: t("AYD altında") } : undefined}
                items={d.categories
                  .filter((c) => c.m2 > 0)
                  .map((c) => {
                    const yoy = c.m2_ly && c.net_ly ? c.net / c.m2 / (c.net_ly / c.m2_ly) - 1 : null;
                    return {
                      label: c.category,
                      title: `${c.category} · beyan veren ${c.units} mağaza, ${formatNumber(c.m2)} m² · m² başına geçen yıla göre ${formatPercent(yoy, 1, true)}`,
                      value: c.net / c.m2,
                      aside: <span className={yoy != null && yoy < 0 ? "text-critical" : "text-ink-3"}>{formatPercent(yoy, 0, true)}</span>,
                    };
                  })
                  .sort((a, b) => b.value - a.value)}
                format={(v) => formatTL(v)}
                reference={aydPerM2 ? { value: aydPerM2, label: t("AYD {r} ({m}, farklı ay)", { r: d.ayd!.region, m: formatMonth(d.ayd!.period) }), short: "AYD" } : undefined}
              />
              <p className="mt-4 border-t border-line-soft pt-3 text-[11.5px] leading-relaxed text-ink-3">
                {t("Yalnız beyan veren mağazaların cirosu ve alanı. Değişim m² başınadır; yeni açılan mağaza büyümeyi şişirmez. Kaynak: dönem beyanları ve AYD perakende ciro endeksi.")}
              </p>
            </CardBody>
          </Card>
        </div>

        {/* Sağ sütun: bekleyen işler, denetim durumu, son vaka hareketleri, Z raporu gelmeyenler. */}
        <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-5">
          {todo.length ? (
            <Card className="order-3">
              <CardHeader title="Öncelikli işler" description="Bekleyen işler, en acil olan üstte" />
              <ul className="divide-y divide-line-soft">
                {todo.map((x) => (
                  <li key={x.key}>
                    <Link href={x.href} title={t(x.cta)} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-hover-soft sm:px-5 xl:px-4">
                      <span className={`kpi-value flex h-10 min-w-10 shrink-0 items-center justify-center rounded-[10px] px-2 text-[17px] font-bold ${x.alarm ? "bg-critical-bg text-critical" : "bg-hover text-ink"}`}>{x.n}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] leading-snug font-semibold text-ink">{x.label}</span>
                        {x.amount ? (
                          <span className="mt-0.5 block text-[12px] leading-snug text-ink-3">
                            <span className="num font-semibold text-ink-2">{formatTL(x.amount)}</span> {x.amountLabel}
                          </span>
                        ) : null}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-ink-4 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <Card className={`order-4 flex flex-col ${todo.length ? "" : "lg:col-span-2"}`}>
            <CardHeader title="Denetim durumu" description={`${formatMonth(d.month)} · ${t("{n} mağaza", { n: totalUnits })}`} />
            <dl className="divide-y divide-line-soft border-b border-line-soft">
              {[
                { label: "İncelenecek", value: String(d.kpi.flagged), sub: t("{n} mağazada kesin bulgu", { n: d.kpi.certain }), alarm: d.kpi.certain > 0, title: t("Risk puanı 30 ve üstü") },
                { label: "Kira etkisi", value: formatTLCompact(d.kpi.flaggedRentLoss), sub: `${formatMonth(d.month, true)} · ${t("tüm mağazalar {v}", { v: formatTLCompact(d.kpi.estRentLoss) })}`, title: `Model tahmini: yalnız ${formatMonth(d.month)} ayı, incelenecek ${d.kpi.flagged} mağaza. "Öncelikli işler"deki tutar ise vakası açılmamış kesin bulguların tüm aylardaki toplamıdır.` },
                { label: "Açık vaka", value: String(d.kpi.openCases), sub: t("talep, denetim, karar") },
              ].map((k) => (
                <div key={k.label} title={"title" in k ? k.title : undefined} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5 xl:px-4">
                  <div className="min-w-0">
                    <dt className="text-[13px] font-medium text-ink-2">{t(k.label)}</dt>
                    <dd className={k.alarm ? "mt-0.5 text-[11.5px] leading-snug font-semibold text-critical" : "mt-0.5 text-[11.5px] leading-snug text-ink-3"}>{k.sub}</dd>
                  </div>
                  <dd className="kpi-value shrink-0 text-[22px] leading-none font-bold text-ink">{k.value}</dd>
                </div>
              ))}
            </dl>
            <CardBody className="flex-1 xl:px-4">
              <p className="mb-2.5 text-[13px] font-semibold text-ink" title={t("Düzeye tıklayınca denetim masası süzülür")}>
                {t("Risk dağılımı")}
              </p>
              <RiskDistribution parts={riskParts} total={totalUnits} />
            </CardBody>
          </Card>

          {activity ? (
            <Card className="order-9">
              <CardHeader title="Son vaka hareketleri" actions={<LinkButton href="/vakalar" size="sm">Vakalar</LinkButton>} />
              {activity.length ? (
                <ol className="divide-y divide-line-soft">
                  {activity.map((e) => (
                    <li key={e.id}>
                      <Link href={`/vakalar/${e.case_id}`} className="flex gap-3 px-4 py-3 transition-colors hover:bg-hover-soft sm:px-5 xl:px-4">
                        <span aria-hidden className={`mt-[6px] size-2 shrink-0 rounded-full ${EVENT_DOT[e.kind] ?? "bg-ink"}`} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2 text-[13px]">
                            <span className="truncate font-semibold text-ink">{t(CASE_EVENT_LABELS[e.kind] ?? e.kind)}</span>
                            <span className="num shrink-0 text-[11.5px] text-ink-3" title={e.author ?? undefined}>
                              {formatDate(e.created_at)}
                            </span>
                          </span>
                          <span className="block truncate text-[12.5px] text-ink-2">
                            {e.brand} <span className="code text-[11.5px] text-ink-3">{e.unit_code}</span> <span className="text-ink-3">· {t("Vaka #{id}", { id: e.case_id })}</span>
                          </span>
                          <span className="block truncate text-[12px] text-ink-3">{e.body}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState title="Henüz vaka hareketi yok" />
              )}
            </Card>
          ) : null}

          {showZ ? (
            <Card id="z-gelmeyen" className="order-10 lg:col-span-2">
              <CardHeader title="Z raporu gelmeyen mağazalar" description={`${formatMonth(d.month)} · ${t("{n} mağaza", { n: d.zMissing.length })}`} />
              {/* Dar sütunda etiket yığını yerine satır listesi; iki sütunlu ara genişlikte iki kolona akar. */}
              <ul className="gap-0 lg:columns-2 xl:columns-1">
                {d.zMissing.map((z) => (
                  <li key={z.unit_id} className="break-inside-avoid border-b border-line-soft">
                    <Link
                      href={`/magazalar/${z.unit_id}?ay=${d.month}`}
                      title={`${z.mall}${z.declared ? "" : " · beyan da yok"}`}
                      className="flex items-center gap-2 px-4 py-2 text-[13px] transition-colors hover:bg-hover-soft sm:px-5 xl:px-4"
                    >
                      <span className="min-w-0 flex-1 leading-snug">
                        <span className="font-semibold text-ink">{z.brand}</span> <span className="code text-[11.5px] whitespace-nowrap text-ink-3">{z.code}</span>
                      </span>
                      {z.declared ? null : <span className="shrink-0 rounded-[4px] bg-critical-bg px-1.5 text-[11px] leading-[18px] font-medium text-critical">{t("beyan yok")}</span>}
                      {z.has_pos ? (
                        <span className="shrink-0 rounded-[4px] bg-hover px-1.5 text-[11px] leading-[18px] text-ink-2">{t("yalnız POS")}</span>
                      ) : (
                        <span className="shrink-0 rounded-[4px] bg-warn-bg px-1.5 text-[11px] leading-[18px] text-warn">{t("belge yok")}</span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="px-4 pt-3 pb-4 text-[11.5px] leading-relaxed text-ink-3 sm:px-5 xl:px-4">
                {t("Sözleşmede belge protokolü var, ayın hiçbir günü için Z raporu yok. Yalnız POS kaydı olanlarda nakit satış doğrulanamaz.")}
              </p>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** Zamanında beyan kartının alt satırı: oran ve hedef çizgisini gösteren ince çubuk, altında adetler. */
function OnTimeTarget({ share, onTime, expected, t }: { share: number | null; onTime: number; expected: number; t: TFunc }) {
  if (share == null) return <Tx>Bu ay beyan yok</Tx>;
  return (
    <span className="block">
      <span className="relative mt-1 mb-1.5 block h-1.5 w-full rounded-full bg-hover" aria-hidden>
        <span className="block h-full rounded-full" style={{ width: `${Math.min(100, share * 100).toFixed(1)}%`, background: share >= 0.95 ? "var(--color-good)" : share >= 0.94 ? "var(--color-risk-yuksek)" : "var(--color-critical)" }} />
        <span className="absolute -top-1 -bottom-1 w-0 border-l-2 border-ink-2" style={{ left: "95%" }} />
      </span>
      <span className="block">
        {t("{a} / {b} yükümlü mağaza · hedef %95", { a: onTime, b: expected })}
        {share < 0.95 ? ` ${t("(altında)")}` : ""}
      </span>
    </span>
  );
}

type CertainRow = { unit_id: number; lease_id: number; brand: string; unit_code: string; mall: string; month: string; rule_codes: string[]; message: string; finding_count: number; rent_loss: number; open_case_id: number | null };
type CertainGroup = { unit_id: number; lease_id: number; brand: string; unit_code: string; mall: string; months: string[]; rule_codes: string[]; message: string; findings: number; rent_loss: number; top_month: string; open_case_id: number | null };

const RULE_NAMES = new Map(RULE_CATALOG.map((r) => [r.code, r.name]));
const ORDER_HINT: Record<PriorityOrder, string> = {
  oncelik: "sıra: risk puanı × tahmini kira etkisi (beklenen kayıp)",
  risk: "sıra: risk puanı",
  etki: "sıra: tahmini kira etkisi",
};

/**
 * Sözleşme-ay satırlarını sözleşme başına toplar: aylar, kurallar, toplam etki ve en büyük etkili ayın açıklaması. Devir
 * ayında aynı mağazanın iki kiracısı ayrı kart olur (K07).
 */
function groupCertain(rows: CertainRow[]): CertainGroup[] {
  const by = new Map<number, CertainGroup>();
  for (const r of rows) {
    const g = by.get(r.lease_id);
    if (!g) {
      by.set(r.lease_id, { unit_id: r.unit_id, lease_id: r.lease_id, brand: r.brand, unit_code: r.unit_code, mall: r.mall, months: [r.month], rule_codes: [...r.rule_codes], message: r.message, findings: r.finding_count, rent_loss: r.rent_loss, top_month: r.month, open_case_id: r.open_case_id });
      continue;
    }
    g.months.push(r.month);
    g.findings += r.finding_count;
    for (const c of r.rule_codes) if (!g.rule_codes.includes(c)) g.rule_codes.push(c);
    // Satırlar etkiye göre sıralı gelir: ilk satırın açıklaması en büyük etkili aydır.
    g.rent_loss += r.rent_loss;
  }
  for (const g of by.values()) {
    g.months.sort();
    g.rule_codes.sort();
  }
  return [...by.values()].sort((a, b) => b.rent_loss - a.rent_loss);
}

/** Aylar aralıksa "5 ay", boşluk varsa "5 aylık aralıkta 4 ay" (W6): okuyan aralığı bulgu sayısıyla karıştırmaz. */
const monthSpan = (months: string[]) => {
  if (months.length === 1) return formatMonth(months[0]);
  const range = eachMonth(months[0], months[months.length - 1]).length;
  const count = range === months.length ? `${months.length} ay` : `${range} aylık aralıkta ${months.length} ay`;
  return `${count} · ${formatMonth(months[0], true)} – ${formatMonth(months[months.length - 1], true)}`;
};

/** Kesin bulgu kuyruğu: mağaza başına bir bulgu kartı (ortak standart: etiket, mağaza, AVM · birim · dönem, kural adı, açıklama, etki). */
function CertainGroups({ groups, canOpen, t }: { groups: CertainGroup[]; canOpen: boolean; t: TFunc }) {
  return (
    <ul className="divide-y divide-line-soft">
      {groups.map((g) => (
        <FindingItem
          key={g.lease_id}
          tourKey={`kesin-magaza-${g.unit_id}`}
          certainty="kesin"
          codes={g.rule_codes.map((c) => ({ code: c, name: RULE_NAMES.get(c) }))}
          store={
            <>
              {g.brand} <span className="code text-[12.5px] font-semibold text-ink-3">{g.unit_code}</span>
            </>
          }
          meta={`${g.mall} · ${monthSpan(g.months)}${g.findings > 1 ? ` · ${g.findings} bulgu` : ""}`}
          title={g.rule_codes.map((c) => RULE_NAMES.get(c) ?? c).join(" · ")}
          message={`${formatMonth(g.top_month)}: ${g.message}`}
          amount={g.rent_loss}
          amountNote={g.months.length > 1 ? t("tahmini kira etkisi · {n} ay toplamı", { n: g.months.length }) : t("tahmini kira etkisi")}
          action={
            g.open_case_id ? (
              <LinkButton href={`/vakalar/${g.open_case_id}`} size="sm" title="Bu sözleşmenin açık vakası var; bu aylar o vakaya eklenebilir, ikinci vaka açmayın.">
                Açık vaka #{g.open_case_id}
              </LinkButton>
            ) : (
              <LinkButton href={`/magazalar/${g.unit_id}?ay=${g.months[g.months.length - 1]}`} size="sm" variant={canOpen ? "primary" : "secondary"} arrow>
                {canOpen ? "Vaka aç" : "İncele"}
              </LinkButton>
            )
          }
        />
      ))}
    </ul>
  );
}

/** Belge kapsamı: Z raporu olan, yalnız banka POS'u olan (nakit doğrulanamaz) ve belgesiz ciro; şerit + açıklama. */
function EvidenceSplit({ e, t }: { t: TFunc; e: { zShare: number | null; posShare: number | null; noneShare: number | null; zUnits: number; partialUnits: number; posUnits: number; noneUnits: number } }) {
  if (e.zShare == null) return <>{t("Bu ay beyan yok")}</>;
  const seg = [
    { w: e.zShare, cls: "bg-brand-500", label: `Z raporu ${e.zUnits} mağaza tam, ${e.partialUnits} kısmi` },
    { w: e.posShare ?? 0, cls: "bg-risk-yuksek", label: `yalnız POS ${e.posUnits} mağaza` },
    { w: e.noneShare ?? 0, cls: "bg-critical", label: `belgesiz ${e.noneUnits} mağaza` },
  ];
  return (
    <span className="block">
      <span className="mt-1 mb-1.5 flex h-1.5 w-full gap-[2px] overflow-hidden rounded-full bg-hover" aria-hidden>
        {seg.map((x) => (x.w > 0 ? <span key={x.cls} className={x.cls} style={{ width: `${(x.w * 100).toFixed(1)}%` }} /> : null))}
      </span>
      <span className="block">
        {t("yalnız POS {p} ({n} mağaza, nakit doğrulanamaz) · belgesiz {q} ({m})", { p: formatPercent(e.posShare, 1), n: e.posUnits, q: formatPercent(e.noneShare, 1), m: e.noneUnits })}
        {e.partialUnits ? <> · {t("{k} mağazada Z yalnız bazı günler için var", { k: e.partialUnits })}</> : null}
      </span>
    </span>
  );
}
