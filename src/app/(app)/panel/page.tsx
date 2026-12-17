import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { getDashboard, type PriorityOrder } from "@/server/queries/dashboard";
import { formatDate, formatDateTime, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { RISK_COLOR, RiskBadge } from "@/components/ui/badge";
import { RiskMeter } from "@/components/ui/meter";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { TrendChart } from "@/components/charts/trend-chart";
import { BarList } from "@/components/charts/bar-list";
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

const EVENT_DOT: Record<string, string> = { karar: "bg-good", kiraci_yaniti: "bg-[#2b5fd9]", belge_talebi: "bg-ink-3", olusturuldu: "bg-ink" };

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
        {can(user.role, "sihirbaz.kullan") ? <AiAuditBanner user={user} hasData={false} /> : null}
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
  const todo = [
    canAudit && d.certainQueue.length
      ? { key: "kesin", label: `Vakası açılmamış kesin bulgu · ${queueUnits} mağaza, ${d.certainQueue.length} mağaza-ay`, n: d.certainQueue.length, amount: queueLoss, amountLabel: "tahmini kira etkisi · tüm aylar (mağaza-ay başına bir kez)", href: "#kesin-bulgular", cta: "Listeyi gör", alarm: true }
      : null,
    missingDecl > 0 && can(user.role, "beyan.takip") ? { key: "eksik", label: `${formatMonth(d.month)} beyanı gelmeyen mağaza`, n: missingDecl, amount: null, amountLabel: "", href: "/beyanlar", cta: "Beyan takibi", alarm: true } : null,
    // İş listesinde yalnız rolün yapabileceği işler: düzeltme onayı ve tahakkuk onayı finansın işidir.
    d.pending && d.pending.corrections > 0 && can(user.role, "duzeltme.onayla") ? { key: "duzeltme", label: "Onay bekleyen düzeltme talebi", n: d.pending.corrections, amount: null, amountLabel: "", href: "/beyanlar?sekme=duzeltme", cta: "İncele", alarm: false } : null,
    can(user.role, "kira.onayla") && d.pending && d.pending.drafts > 0 ? { key: "tahakkuk", label: "Onay bekleyen tahakkuk", n: d.pending.drafts, amount: null, amountLabel: "", href: "/ciro-kirasi", cta: "Ciro kirası", alarm: false } : null,
    canAudit && d.zMissing.length > 0
      ? { key: "zyok", label: `Belge protokolü olduğu hâlde ${formatMonth(d.month)} Z raporu gelmeyen mağaza`, n: d.zMissing.length, amount: null, amountLabel: "", href: "#z-gelmeyen", cta: "Listeyi gör", alarm: false }
      : null,
    canAudit && d.kpi.openCases > 0 ? { key: "vaka", label: "Açık vaka", n: d.kpi.openCases, amount: null, amountLabel: "", href: "/vakalar", cta: "Vakalar", alarm: false } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <>
      <PageHeader
        title="Genel bakış"
        description={`${scopeLabel} · Son tamamlanan ay: ${formatMonth(d.month)}`}
        meta={
          d.run ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-3" title={`Model ${d.run.modelVersion.replace(/^mvp-/, "")}`}>
              <span aria-hidden className="size-1.5 rounded-full bg-good" />
              Son analiz {formatDateTime(d.run.finishedAt)}
            </span>
          ) : null
        }
        actions={
          <>
            <LinkButton href="/raporlar" variant="secondary">Dönem raporları</LinkButton>
            {canAudit ? (
              <LinkButton href="/denetim" variant="primary">
                Denetim masası <ArrowRight aria-hidden />
              </LinkButton>
            ) : null}
          </>
        }
      />

      {can(user.role, "sihirbaz.kullan") ? <AiAuditBanner user={user} hasData /> : null}

      <StatGrid>
        <Stat
          label={`${formatMonth(d.month)} net ciro`}
          value={formatTLCompact(d.kpi.monthNet)}
          delta={d.kpi.monthYoy}
          deltaLabel="tüm mağazalar, geçen yılın aynı ayına göre"
          explain={
            d.kpi.monthYoy != null ? (
              <HowCalc
                topic="yillik_degisim"
                rows={[
                  { label: "Bu dönem", value: formatTL(d.kpi.monthNet) },
                  { label: "Geçen yılın aynı ayı", value: formatTL(d.kpi.monthNet / (1 + d.kpi.monthYoy)) },
                  { label: "Değişim", value: formatPercent(d.kpi.monthYoy, 1, true), strong: true },
                ]}
              />
            ) : undefined
          }
        />
        <Stat
          label={`${formatMonth(d.month)} aylık beyanları`}
          value={`${d.kpi.declared} / ${d.kpi.expected}`}
          hint={`${d.kpi.expected - d.kpi.declared} eksik · ${d.kpi.late} geç · son gün sözleşmeye göre (genel ${formatDate(d.kpi.dueDate)})`}
        />
        <Stat
          label="Z raporu olan ciro payı"
          value={formatPercent(d.kpi.evidence.zShare)}
          hint={<EvidenceSplit e={d.kpi.evidence} />}
        />
        <Stat
          label="Zamanında beyan oranı"
          value={formatPercent(d.kpi.onTimeShare)}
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
          hint={`${d.kpi.onTime} / ${d.kpi.expected} yükümlü mağaza · hedef %95${d.kpi.onTimeShare != null && d.kpi.onTimeShare < 0.95 ? " (altında)" : ""}`}
        />
      </StatGrid>

      {todo.length ? (
        <Card className="mt-4">
          <CardHeader title="Yapılacaklar" description="Bekleyen işler, en acil olan üstte" />
          <ul className="divide-y divide-line">
            {todo.map((t) => (
              <li key={t.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 sm:px-5">
                <span className={`num w-10 text-[18px] font-semibold ${t.alarm ? "text-critical" : "text-ink"}`}>{t.n}</span>
                <span className="min-w-0 flex-1 text-[13.5px] text-ink">
                  {t.label}
                  {t.amount ? <span className="ml-2 text-[12.5px] text-ink-3">{formatTL(t.amount)} {t.amountLabel}</span> : null}
                </span>
                <LinkButton href={t.href} size="sm">{t.cta}</LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {canAudit && d.zMissing.length ? (
        <Card className="mt-4" id="z-gelmeyen">
          <CardHeader
            title="Z raporu gelmeyen mağazalar"
            description={`${formatMonth(d.month)} · sözleşmede belge protokolü var, ayın hiçbir günü için Z raporu yok. Yalnız POS kaydı olanlarda nakit satış doğrulanamaz.`}
          />
          <ul className="flex flex-wrap gap-1.5 px-4 py-3 sm:px-5">
            {d.zMissing.map((z) => (
              <li key={z.unit_id}>
                <Link
                  href={`/magazalar/${z.unit_id}?ay=${d.month}`}
                  title={`${z.mall}${z.declared ? "" : " · beyan da yok"}`}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-line bg-surface px-2 py-1 text-[12.5px] text-ink hover:border-line-strong hover:bg-hover-soft"
                >
                  <span className="font-medium">{z.brand}</span>
                  <span className="text-ink-3">{z.code}</span>
                  {z.has_pos ? (
                    <span className="rounded-[3px] bg-hover px-1 text-[11px] text-ink-2">yalnız POS</span>
                  ) : (
                    <span className="rounded-[3px] bg-warn-bg px-1 text-[11px] text-warn">belge yok</span>
                  )}
                  {z.declared ? null : <span className="rounded-[3px] bg-critical-bg px-1 text-[11px] text-critical">beyan yok</span>}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Aylık net ciro" description={`${d.today.slice(0, 4)} / ${Number(d.today.slice(0, 4)) - 1} · KDV hariç`} />
          <CardBody>
            <TrendChart
              data={d.trend}
              height={280}
              series={[
                { key: "current", label: d.today.slice(0, 4), slot: 0 },
                { key: "previous", label: String(Number(d.today.slice(0, 4)) - 1), slot: 1 },
              ]}
            />
          </CardBody>
        </Card>
        <Card className="flex flex-col">
          <CardHeader
            title="Denetim durumu"
            description={`${formatMonth(d.month)} · ${totalUnits} mağaza`}
          />
          <div className="grid grid-cols-3 border-b border-line">
            {[
              { label: "İncelenecek", value: String(d.kpi.flagged), sub: `${d.kpi.certain} mağazada kesin bulgu`, alarm: d.kpi.certain > 0, title: "Risk puanı 30 ve üstü" },
              { label: `Kira etkisi (${formatMonth(d.month)})`, value: formatTLCompact(d.kpi.flaggedRentLoss), sub: `incelenecek ${d.kpi.flagged} mağaza · tüm mağazalar ${formatTLCompact(d.kpi.estRentLoss)}`, title: `Model tahmini: yalnız ${formatMonth(d.month)} ayı. "Yapılacaklar"daki tutar ise vakası açılmamış kesin bulguların tüm aylardaki toplamıdır.` },
              { label: "Açık vaka", value: String(d.kpi.openCases), sub: "talep, denetim, karar" },
            ].map((k, i) => (
              <div key={k.label} title={"title" in k ? k.title : undefined} className={i ? "border-l border-line px-4 py-3.5 sm:px-5" : "px-4 py-3.5 sm:px-5"}>
                <p className="text-[12px] text-ink-3">{k.label}</p>
                <p className="num mt-1 text-[22px] leading-none font-semibold text-ink">{k.value}</p>
                <p className={k.alarm ? "mt-1.5 text-[11.5px] font-medium text-critical" : "mt-1.5 text-[11.5px] text-ink-3"}>{k.sub}</p>
              </div>
            ))}
          </div>
          <CardBody className="flex-1 space-y-2.5">
            <p className="text-[12px] font-medium text-ink-3">Risk dağılımı</p>
            {LEVELS.map((l) => {
              const n = d.distribution.find((x) => x.level === l.key)?.n ?? 0;
              return (
                <div key={l.key} className="grid grid-cols-[92px_1fr_32px] items-center gap-3 text-[13px]" title={l.hint}>
                  <span className="flex items-center gap-2 text-ink-2">
                    <span aria-hidden className="size-2 rounded-[2px]" style={{ background: RISK_COLOR[l.key] }} />
                    {l.label}
                  </span>
                  <div className="h-2 rounded-[2px] bg-hover">
                    <div className="h-full rounded-[2px]" style={{ width: `${totalUnits && n > 0 ? Math.max(1.5, (n / totalUnits) * 100) : 0}%`, background: RISK_COLOR[l.key] }} />
                  </div>
                  <span className="num text-right font-semibold text-ink">{n}</span>
                </div>
              );
            })}
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          {canAudit && d.certainQueue.length ? (
            <Card>
              <div id="kesin-bulgular" className="scroll-mt-16" />
              <CardHeader
                title="Vakası açılmamış kesin bulgular"
                description={`Tüm aylar · ${queueUnits} mağaza, ${d.certainQueue.length} mağaza-ay · toplam etki ${formatTL(queueLoss)} · mağaza bazında, etkisi büyük olan üstte`}
              />
              <CertainGroups groups={groups.slice(0, 5)} canOpen={can(user.role, "vaka.yonet")} />
              {groups.length > 5 ? (
                <details className="group border-t border-line">
                  <summary className="disclosure px-4 py-2.5 text-[12.5px] font-medium text-brand-600 hover:bg-brand-50 sm:px-5">
                    <span className="group-open:hidden">Tümünü göster ({groups.length - 5} mağaza daha)</span>
                    <span className="hidden group-open:inline">Kısalt</span>
                  </summary>
                  <CertainGroups groups={groups.slice(5)} canOpen={can(user.role, "vaka.yonet")} />
                </details>
              ) : null}
            </Card>
          ) : null}
          <Card>
            <CardHeader
              title="Öncelikli mağazalar"
              description={`${formatMonth(d.month)} · ${ORDER_HINT[order]}`}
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
                <ul className="divide-y divide-line sm:hidden">
                  {d.topRisks.map((r) => (
                    <li key={r.unit_id} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link href={`/magazalar/${r.unit_id}`} className="font-medium text-ink">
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
                            <Link href={`/magazalar/${r.unit_id}`} className="font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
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
                            <span className="block text-[11.5px] text-ink-3">fark {formatTLCompact(r.est_turnover_gap)}</span>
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

          {activity ? (
            <Card>
              <CardHeader title="Son vaka hareketleri" actions={<LinkButton href="/vakalar" size="sm">Vakalar</LinkButton>} />
              {activity.length ? (
                <ol className="divide-y divide-line">
                  {activity.map((e) => (
                    <li key={e.id}>
                      <Link href={`/vakalar/${e.case_id}`} className="flex gap-3 px-4 py-2.5 transition-colors hover:bg-[#f6f8fa] sm:px-5">
                        <span aria-hidden className={`mt-[6px] size-2 shrink-0 rounded-full ${EVENT_DOT[e.kind] ?? "bg-ink"}`} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                            <span className="font-medium text-ink">{CASE_EVENT_LABELS[e.kind] ?? e.kind}</span>
                            <span className="text-ink-2">
                              {e.brand} <span className="code text-[11.5px] text-ink-3">{e.unit_code}</span>
                            </span>
                            <span className="text-[12px] text-ink-3">· Vaka #{e.case_id}</span>
                          </span>
                          <span className="block truncate text-[12.5px] text-ink-3">{e.body}</span>
                        </span>
                        <span className="num shrink-0 text-right text-[11.5px] leading-tight text-ink-3">
                          {formatDate(e.created_at)}
                          {e.author ? <span className="hidden max-w-[120px] truncate sm:block">{e.author}</span> : null}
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
        </div>

        <Card>
          <CardHeader title="Kategori m² verimliliği" description={`${formatMonth(d.month)} · aylık TL/m², yanında yıllık değişim`} />
          <CardBody>
            <BarList
              dense
              asideLabel="Yıllık"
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
              reference={aydPerM2 ? { value: aydPerM2, label: `AYD ${d.ayd!.region} (${formatMonth(d.ayd!.period)}, farklı ay)` } : undefined}
            />
            <p className="mt-3 text-[11.5px] text-ink-3">Yalnız beyan veren mağazaların cirosu ve alanı. Değişim m² başınadır; yeni açılan mağaza büyümeyi şişirmez.</p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

type CertainRow = { unit_id: number; brand: string; unit_code: string; mall: string; month: string; rule_codes: string[]; message: string; finding_count: number; rent_loss: number; open_case_id: number | null };
type CertainGroup = { unit_id: number; brand: string; unit_code: string; mall: string; months: string[]; rule_codes: string[]; message: string; findings: number; rent_loss: number; top_month: string; open_case_id: number | null };

const RULE_NAMES = new Map(RULE_CATALOG.map((r) => [r.code, r.name]));
const ORDER_HINT: Record<PriorityOrder, string> = {
  oncelik: "sıra: risk puanı × tahmini kira etkisi (beklenen kayıp)",
  risk: "sıra: risk puanı",
  etki: "sıra: tahmini kira etkisi",
};

/** Mağaza-ay satırlarını mağaza başına toplar: aylar, kurallar, toplam etki ve en büyük etkili ayın açıklaması. */
function groupCertain(rows: CertainRow[]): CertainGroup[] {
  const by = new Map<number, CertainGroup>();
  for (const r of rows) {
    const g = by.get(r.unit_id);
    if (!g) {
      by.set(r.unit_id, { unit_id: r.unit_id, brand: r.brand, unit_code: r.unit_code, mall: r.mall, months: [r.month], rule_codes: [...r.rule_codes], message: r.message, findings: r.finding_count, rent_loss: r.rent_loss, top_month: r.month, open_case_id: r.open_case_id });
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

/** Kesin bulgu kuyruğu: mağaza başına tek satır; kural adı kodun yanında yazılır, aylar aralık olarak görünür. */
function CertainGroups({ groups, canOpen }: { groups: CertainGroup[]; canOpen: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {groups.map((g) => (
        <li key={g.unit_id} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-4 py-2.5 sm:flex-nowrap sm:px-5">
          <span className="min-w-0 flex-1">
            <span className="text-[13px] font-medium text-ink">
              {g.brand} <span className="code text-[11.5px] text-ink-3">{g.unit_code}</span>
              <span className="font-normal text-ink-3"> · {g.mall} · {monthSpan(g.months)}</span>
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              {g.rule_codes.map((c) => (
                <span key={c} className="inline-flex items-center gap-1 text-[12px] text-ink-2" title={RULE_NAMES.get(c)}>
                  <span className="code rounded-[3px] border border-critical px-1 text-[11px] text-critical">{c}</span>
                  {RULE_NAMES.get(c) ?? ""}
                </span>
              ))}
            </span>
            <span className="mt-0.5 block text-[12.5px] text-ink-3">
              {formatMonth(g.top_month)}: {g.message}
              {g.findings > 1 ? ` · toplam ${g.findings} bulgu` : ""}
            </span>
          </span>
          {/* Telefonda tutar ve düğme metnin altında sağa yaslı satır olur; geniş ekranda sağ sütun. */}
          <span className="flex basis-full items-center justify-end gap-3 sm:basis-auto">
            <span className="num text-right text-[12.5px] whitespace-nowrap text-ink-2">
              {formatTL(g.rent_loss)}
              {g.months.length > 1 ? <span className="block text-[11px] text-ink-3">{g.months.length} ay toplamı</span> : null}
            </span>
            {g.open_case_id ? (
              <LinkButton href={`/vakalar/${g.open_case_id}`} size="sm" title="Mağazanın açık vakası var; bu aylar o vakaya eklenebilir, ikinci vaka açmayın.">
                Açık vaka #{g.open_case_id}
              </LinkButton>
            ) : (
              <LinkButton href={`/magazalar/${g.unit_id}?ay=${g.months[g.months.length - 1]}`} size="sm">
                {canOpen ? "Vaka aç" : "İncele"}
              </LinkButton>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Belge kapsamı: Z raporu olan, yalnız banka POS'u olan (nakit doğrulanamaz) ve belgesiz ciro; şerit + açıklama. */
function EvidenceSplit({ e }: { e: { zShare: number | null; posShare: number | null; noneShare: number | null; zUnits: number; posUnits: number; noneUnits: number } }) {
  if (e.zShare == null) return <>Bu ay beyan yok</>;
  const seg = [
    { w: e.zShare, cls: "bg-brand-500", label: `Z raporu ${e.zUnits} mağaza` },
    { w: e.posShare ?? 0, cls: "bg-warn", label: `yalnız POS ${e.posUnits} mağaza` },
    { w: e.noneShare ?? 0, cls: "bg-critical", label: `belgesiz ${e.noneUnits} mağaza` },
  ];
  return (
    <span className="block">
      <span className="mt-1 mb-1 flex h-1.5 w-full overflow-hidden rounded-[2px] bg-line" aria-hidden>
        {seg.map((x) => (x.w > 0 ? <span key={x.cls} className={x.cls} style={{ width: `${(x.w * 100).toFixed(1)}%` }} /> : null))}
      </span>
      <span className="block">
        yalnız POS {formatPercent(e.posShare, 1)} ({e.posUnits} mağaza, nakit doğrulanamaz) · belgesiz {formatPercent(e.noneShare, 1)} ({e.noneUnits})
      </span>
    </span>
  );
}
