import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { getDashboard } from "@/server/queries/dashboard";
import { formatDate, formatDateTime, formatMonth, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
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

export const metadata = { title: "Genel bakış" };

const LEVELS = [
  { key: "kritik", label: "Kritik", hint: "Kesin bulgu (belgeye dayalı)" },
  { key: "yuksek", label: "Yüksek", hint: "Olasılık 60-89" },
  { key: "orta", label: "Orta", hint: "Olasılık 30-59" },
  { key: "dusuk", label: "Düşük", hint: "Olasılık < 30" },
] as const;

export default async function PanelPage() {
  const user = await requirePermission("panel.gor");
  const { ids } = await getSelectedMallIds(user);
  const malls = await getUserMalls(user);
  const d = await getDashboard(user, ids);
  const scopeLabel = ids.length === malls.length && malls.length > 1 ? "Portföy (tüm AVM'ler)" : malls.filter((m) => ids.includes(m.id)).map((m) => m.name).join(", ");
  const totalUnits = d.distribution.reduce((s, x) => s + x.n, 0);
  const aydPerM2 = d.ayd?.value;

  return (
    <>
      <PageHeader
        title="Genel bakış"
        description={`${scopeLabel} · Son tamamlanan ay: ${formatMonth(d.month)}`}
        meta={
          d.run ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-3">
              <span aria-hidden className="size-1.5 rounded-full bg-good" />
              Son analiz {formatDateTime(d.run.finishedAt)} · model {d.run.modelVersion}
            </span>
          ) : null
        }
        actions={
          <>
            <LinkButton href="/raporlar" variant="secondary">Dönem raporları</LinkButton>
            <LinkButton href="/denetim" variant="primary">
              Denetim masası <ArrowRight aria-hidden />
            </LinkButton>
          </>
        }
      />

      <StatGrid>
        <Stat label={`${formatMonth(d.month)} net ciro`} value={formatTLCompact(d.kpi.monthNet)} delta={d.kpi.monthYoy} deltaLabel="geçen yılın aynı dönemine göre" />
        <Stat label="Bu ay (bugüne kadar)" value={formatTLCompact(d.kpi.mtdNet)} delta={d.kpi.mtdYoy} deltaLabel={`${formatDate(d.lastDay)} itibarıyla`} />
        <Stat label="Belgeyle eşleşen ciro payı" value={formatPercent(d.kpi.evidenceShare)} hint="Z raporu veya banka POS ile doğrulanan" />
        <Stat label="Zamanında beyan oranı" value={formatPercent(d.kpi.onTimeShare)} hint="Hedef %95 · ertesi gün 12:00" />
      </StatGrid>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Aylık net ciro" description={`${d.today.slice(0, 4)} ile ${Number(d.today.slice(0, 4)) - 1} karşılaştırması · KDV hariç, nominal`} />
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
              { label: "İncelenecek", value: String(d.kpi.flagged), sub: `${d.kpi.certain} kesin bulgu`, alarm: d.kpi.certain > 0 },
              { label: "Tahmini kira kaybı", value: formatTLCompact(d.kpi.estRentLoss), sub: "aylık, risk ağırlıklı" },
              { label: "Açık vaka", value: String(d.kpi.openCases), sub: "talep, denetim, karar" },
            ].map((k, i) => (
              <div key={k.label} className={i ? "border-l border-line px-4 py-3.5 sm:px-5" : "px-4 py-3.5 sm:px-5"}>
                <p className="text-[12px] text-ink-3">{k.label}</p>
                <p className="num mt-1 font-display text-[22px] leading-none font-semibold tracking-[-0.025em] text-ink">{k.value}</p>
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
                  <div className="h-2 rounded-[2px] bg-[#f0f2f4]">
                    <div className="h-full rounded-[2px]" style={{ width: `${totalUnits && n > 0 ? Math.max(1.5, (n / totalUnits) * 100) : 0}%`, background: RISK_COLOR[l.key] }} />
                  </div>
                  <span className="num text-right font-semibold text-ink">{n}</span>
                </div>
              );
            })}
            <p className="pt-1.5 text-[11.5px] leading-relaxed text-ink-3">Kesin bulgu skoru 90&apos;ın üstüne taşır. İstatistik yalnız önceliklendirir; ek kira tahakkuku belge veya yerinde denetimle yapılır.</p>
          </CardBody>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader
            title="Öncelikli mağazalar"
            description="Denetim önceliği = bulgu olasılığı × tahmini kira kaybı"
            actions={<LinkButton href="/denetim" size="sm">Tümü</LinkButton>}
          />
          {d.topRisks.length ? (
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>Risk</TH>
                    <TH>Kurallar</TH>
                    <TH numeric>Tahmini fark</TH>
                    <TH numeric>Kira kaybı</TH>
                  </tr>
                </THead>
                <tbody>
                  {d.topRisks.map((r) => (
                    <TR key={r.unit_id}>
                      <TD className="min-w-[220px]">
                        <Link href={`/magazalar/${r.unit_id}`} className="font-medium text-ink hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                          {r.brand}
                        </Link>
                        <p className="text-[12px] text-ink-3">
                          {r.mall} · <span className="code">{r.unit_code}</span> · {r.category}
                        </p>
                      </TD>
                      <TD>
                        <div className="flex items-center gap-2">
                          <RiskMeter value={r.probability} />
                          <RiskBadge probability={r.probability} />
                        </div>
                      </TD>
                      <TD className="text-[12.5px] whitespace-nowrap text-ink-2">{r.rules}</TD>
                      <TD numeric>{formatTL(r.est_turnover_gap)}</TD>
                      <TD numeric className="font-medium">{formatTL(r.est_rent_loss)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          ) : (
            <EmptyState title="Bu ay inceleme gerektiren mağaza yok" />
          )}
        </Card>
        <Card>
          <CardHeader title="Kategori m² verimliliği" description={`${formatMonth(d.month)} · net ciro / kiralanan net m²`} />
          <CardBody>
            <BarList
              items={d.categories
                .filter((c) => c.m2 > 0)
                .map((c) => ({ label: c.category, value: c.net / c.m2, sub: `Geçen yıla göre ${formatPercent(c.net_ly ? c.net / c.net_ly - 1 : null, 1, true)}` }))
                .sort((a, b) => b.value - a.value)}
              format={(v) => formatTL(v)}
              reference={aydPerM2 ? { value: aydPerM2, label: `AYD Türkiye ortalaması (${formatMonth(d.ayd!.period)})` } : undefined}
            />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
