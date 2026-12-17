import Link from "next/link";
import { FileDown } from "lucide-react";
import { Tx } from "@/components/ui/tx";
import { notFound } from "next/navigation";
import { getCurrentUser, requirePermission } from "@/lib/auth/session";
import { getScorecard } from "@/server/queries/scorecard";
import { addMonths, diffDays } from "@/lib/dates";
import { formatDate, formatMonth, formatNumber, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { SIGNAL_ACTION_LABELS, SIGNAL_SOURCE_LABELS } from "@/domain/signals/types";
import { PageHeader, HeaderLinks } from "@/components/ui/page-header";
import { SectionNav } from "@/components/ui/section-nav";
import { buttonClass } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CertaintyBadge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { TrendChart } from "@/components/charts/trend-chart";
import { ScorecardSheet, TONE_LABEL, ToneLegend, ToneMark, TonePill } from "@/components/domain/scorecard";
import { ocrThreshold } from "@/domain/scorecard";
import { getLeaseTitle } from "@/server/queries/units";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const id = toId((await params).id);
  const name = user && id ? await getLeaseTitle(user, id).catch(() => null) : null;
  return { title: name ? `${name} · Kiracı karnesi` : "Kiracı karnesi" };
}

export default async function ScorecardPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("karne.gor");
  const id = toId((await params).id);
  if (!id) notFound();
  const data = await getScorecard(user, id);
  if (!data) notFound();
  const { lease, card, input, monthly, payments, window, rank, peers } = data;

  const byMonth = new Map(monthly.map((m) => [m.month, m]));
  const chart = Array.from({ length: 12 }, (_, i) => addMonths(window.from12, i)).map((m) => ({
    x: formatMonth(m, true),
    xLabel: formatMonth(m),
    ciro: byMonth.get(m)?.net ?? null,
    gecen: byMonth.get(addMonths(m, -12))?.net ?? null,
  }));
  const ocrChart = Array.from({ length: 12 }, (_, i) => addMonths(window.from12, i)).map((m) => {
    const r = byMonth.get(m);
    return { x: formatMonth(m, true), xLabel: formatMonth(m), oran: r?.rent && r.net ? Math.round((r.rent / r.net) * 1000) / 10 : null };
  });

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Kiracı karnesi", href: "/kiraci-karnesi" }, { label: `${lease.brand} · ${lease.unit_code}` }]}
        title={`${lease.brand} · ${lease.unit_code}`}
        description={`${lease.tenant} · ${lease.mall} · ${lease.category_name} · ${formatNumber(lease.net_m2)} m² · Sözleşme ${lease.contract_no}, bitiş ${formatDate(lease.end_date)}`}
        actions={
          <>
            <HeaderLinks
              links={[
                { href: `/magazalar/${lease.unit_id}`, label: "Mağaza analizi" },
                { href: `/sozlesmeler/${lease.lease_id}`, label: "Sözleşme" },
              ]}
            />
            {/* Yeni sekmede tam sayfa yükleme: kâğıt görünümü uygulama kabuğu ve koyu tema olmadan açılır. */}
            <a
              href={`/kiraci-karnesi/${lease.lease_id}/pdf?yazdir=1`}
              target="_blank"
              rel="noopener"
              className={buttonClass("secondary")}
            >
              <FileDown className="size-4" aria-hidden />
              <Tx>PDF (tek sayfa)</Tx>
            </a>
          </>
        }
      />

      <SectionNav
        items={[
          { id: "ozet", label: "Karne" },
          { id: "oneriler", label: "Karar önerileri", count: card.recommendations.length },
          { id: "sapmalar", label: "Sapmalar", count: card.deviations.length },
          { id: "kontroller", label: "Kontrol işaretleri ve ödemeler", count: card.compliance.groups.length },
          { id: "grafikler", label: "Ciro ve kira oranı" },
        ]}
      />

      <div data-print="karne" className="space-y-4">
        <div id="ozet">
          <ScorecardSheet card={card} rank={rank} peers={peers} />
        </div>

        <Card id="oneriler">
          <CardHeader title="Karar önerileri" description="Öncelik sırasıyla" />
          <ul className="divide-y divide-line">
            {card.recommendations.map((r, i) => (
              <li key={i} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
                <span className="num w-4 pt-0.5 text-ink-3">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <TonePill tone={r.tone} href={r.href}>
                    <strong>{r.label}</strong>
                  </TonePill>
                  <p className="mt-1 text-ink-2">{r.reason}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card id="sapmalar">
          <CardHeader title="Sapmalar" description={`Kıyas: aynı kategorideki kiracıların medyanı, ${formatMonth(window.from12)} – ${formatMonth(window.last)}`} />
          <ul className="divide-y divide-line md:hidden">
            {card.deviations.map((d) => (
              <li key={d.key} className="px-4 py-2.5 text-[13px]">
                <div className="flex items-baseline justify-between gap-3">
                  <ToneMark tone={d.tone} label={<span className="font-medium text-ink">{d.label}</span>} />
                  <span className="num font-semibold">{d.value}</span>
                </div>
                <p className="mt-0.5 text-[12px] text-ink-3">
                  {d.benchmark}
                  {d.delta !== "—" ? ` · sapma ${d.delta}` : ""}
                </p>
              </li>
            ))}
          </ul>
          <TableWrap className="hidden md:block">
            <Table>
              <THead>
                <tr>
                  <TH>Gösterge</TH>
                  <TH numeric>Değer</TH>
                  <TH>Kıyas</TH>
                  <TH numeric>Sapma</TH>
                  <TH>Durum</TH>
                  <TH className="hidden lg:table-cell">Neden önemli</TH>
                </tr>
              </THead>
              <tbody>
                {card.deviations.map((d) => (
                  <TR key={d.key}>
                    <TD className="font-medium">{d.label}</TD>
                    <TD numeric>{d.value}</TD>
                    <TD className="text-ink-3">{d.benchmark}</TD>
                    <TD numeric>{d.delta}</TD>
                    <TD>
                      <ToneMark tone={d.tone} label={<span className="text-[12px] text-ink-2">{TONE_LABEL[d.tone]}</span>} />
                    </TD>
                    <TD className="hidden text-[12px] text-ink-3 lg:table-cell">{d.note}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Card>
      </div>

      <div id="kontroller" className="mt-4 grid gap-4 xl:grid-cols-[1fr_460px]">
        <Card>
          <CardHeader title="Kontrol işaretleri" description="Kural motoru ve diğer denetim modüllerinden, son 12 ay" />
          {card.compliance.groups.length === 0 ? (
            <EmptyState title="İşaret yok">Bu sözleşme için son 12 ayda hiçbir kontrol işaret üretmedi.</EmptyState>
          ) : (
            <>
            <ul className="divide-y divide-line md:hidden">
              {card.compliance.groups.map((g) => (
                <li key={`${g.source}-${g.code}`} className="space-y-1 px-4 py-2.5 text-[13px]">
                  <div className="flex items-start justify-between gap-2">
                    {g.href ? (
                      <Link href={g.href} className="font-semibold text-brand-500 hover:underline">
                        {g.code} · {g.title}
                      </Link>
                    ) : (
                      <span className="font-semibold">
                        {g.code} · {g.title}
                      </span>
                    )}
                    <CertaintyBadge certainty={g.certainty} />
                  </div>
                  <p className="text-[12px] text-ink-3">
                    {SIGNAL_SOURCE_LABELS[g.source]} · {g.months} ay · şiddet {Math.round(g.severity * 100)}
                    {g.turnoverEffect > 0 ? ` · tahmini fark ${formatTL(g.turnoverEffect)}` : ""} · {SIGNAL_ACTION_LABELS[g.action]}
                  </p>
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Kontrol</TH>
                    <TH>Kesinlik</TH>
                    <TH numeric>Ay</TH>
                    <TH numeric>Şiddet</TH>
                    <TH numeric>Tahmini fark</TH>
                    <TH>Önerilen</TH>
                  </tr>
                </THead>
                <tbody>
                  {card.compliance.groups.map((g) => (
                    <TR key={`${g.source}-${g.code}`}>
                      <TD>
                        {g.href ? (
                          <Link href={g.href} className="font-semibold text-brand-500 hover:underline">
                            {g.code} · {g.title}
                          </Link>
                        ) : (
                          <span className="font-semibold">
                            {g.code} · {g.title}
                          </span>
                        )}
                        <span className="block text-[12px] text-ink-3">
                          {SIGNAL_SOURCE_LABELS[g.source]} · son {formatMonth(g.lastPeriod)} · {g.message}
                        </span>
                      </TD>
                      <TD>
                        <CertaintyBadge certainty={g.certainty} />
                      </TD>
                      <TD numeric>{g.months}</TD>
                      <TD numeric>{Math.round(g.severity * 100)}</TD>
                      <TD numeric>{g.turnoverEffect > 0 ? formatTL(g.turnoverEffect) : "—"}</TD>
                      <TD className="text-[12px] whitespace-nowrap">{SIGNAL_ACTION_LABELS[g.action]}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            </>
          )}
        </Card>

        <Card>
          <CardHeader title="Kira ödemeleri" description="Son 12 fatura" />
          {payments.length === 0 ? (
            <EmptyState title="Fatura kaydı yok" />
          ) : (
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Dönem</TH>
                    <TH>Vade</TH>
                    <TH numeric>Tutar</TH>
                    <TH>Ödeme</TH>
                  </tr>
                </THead>
                <tbody>
                  {payments.map((p) => {
                    const open = p.amount - p.paid_amount > 0.01;
                    const late = Math.max(0, diffDays(p.paid_at ?? window.today, p.due_date));
                    const overdue = open && p.due_date < window.today;
                    const tone = overdue ? (late > 30 ? "critical" : "serious") : late > 10 ? "warn" : late > 0 ? "neutral" : "good";
                    return (
                      <TR key={p.period_start}>
                        <TD className="whitespace-nowrap">{formatMonth(p.period_start, true)}</TD>
                        <TD className="text-ink-3 whitespace-nowrap">{formatDate(p.due_date)}</TD>
                        <TD numeric>{formatTL(p.amount)}</TD>
                        <TD className="text-[12px]">
                          <ToneMark
                            tone={tone}
                            className="whitespace-normal"
                            label={
                              overdue
                                ? `${p.paid_amount > 0 ? `kısmi, kalan ${formatTL(p.amount - p.paid_amount)}` : "ödenmedi"} · ${late} gün`
                                : open
                                  ? "vadesi gelmedi"
                                  : late > 0
                                    ? `${late} gün geç`
                                    : "zamanında"
                            }
                          />
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          )}
        </Card>
      </div>

      <div id="grafikler" className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Aylık ciro" description="Net, KDV hariç; geçen yılın aynı ayıyla" />
          <CardBody>
            <TrendChart
              data={chart}
              series={[
                { key: "ciro", label: "Bu dönem", slot: 0 },
                { key: "gecen", label: "Geçen yıl", slot: 1, dashed: true },
              ]}
              height={220}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Kira / ciro oranı" description={`Aylık; sağlıklı üst sınır %${Math.round(ocrThreshold(lease.category).healthy * 100)}`} />
          <CardBody>
            <TrendChart data={ocrChart} series={[{ key: "oran", label: "Kira / ciro", slot: 0 }]} height={220} valueFormat="pct" />
          </CardBody>
        </Card>
      </div>

      <div className="mt-3 space-y-1">
        <ToneLegend />
        <p className="text-[12px] text-ink-3">
          Son 12 ayda {input.monthsDeclared} aylık beyan, {input.lateDeclarations} geç, {input.missingDeclarations} verilmemiş. Ayrılma olasılığı kurala dayalı bir başlangıç modelidir; pilot AVM&apos;nin geçmiş ayrılmalarıyla kalibre edilir.
        </p>
      </div>
    </>
  );
}

