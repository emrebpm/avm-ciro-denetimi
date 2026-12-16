import Link from "next/link";
import { AlertOctagon, AlertTriangle, ArrowRight, CheckCircle2, FileCheck2, FolderSearch, ShieldAlert, Timer } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { getDashboard } from "@/server/queries/dashboard";
import { formatDate, formatDateTime, formatMonth, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { Badge, RiskBadge } from "@/components/ui/badge";
import { RiskMeter } from "@/components/ui/meter";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { TrendChart } from "@/components/charts/trend-chart";
import { BarList } from "@/components/charts/bar-list";
import { EmptyState } from "@/components/ui/callout";

export const metadata = { title: "Genel bakış" };

const LEVELS = [
  { key: "kritik", label: "Kritik", hint: "Kesin bulgu (belgeye dayalı)", color: "#dc3c3d", icon: AlertOctagon },
  { key: "yuksek", label: "Yüksek", hint: "Olasılık 60-89", color: "#f18a59", icon: ShieldAlert },
  { key: "orta", label: "Orta", hint: "Olasılık 30-59", color: "#fbb315", icon: AlertTriangle },
  { key: "dusuk", label: "Düşük", hint: "Olasılık < 30", color: "#b9c0cc", icon: CheckCircle2 },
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
            <Badge tone="neutral" className="whitespace-normal" icon={<Timer className="size-3.5" aria-hidden />}>
              Son analiz {formatDateTime(d.run.finishedAt)} · model {d.run.modelVersion}
            </Badge>
          ) : null
        }
        actions={
          <>
            <LinkButton href="/raporlar" variant="secondary">Dönem raporları</LinkButton>
            <LinkButton href="/denetim" variant="primary">
              Denetim masası <ArrowRight className="size-4" aria-hidden />
            </LinkButton>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label={`${formatMonth(d.month)} net ciro`} value={formatTLCompact(d.kpi.monthNet)} delta={d.kpi.monthYoy} deltaLabel="geçen yılın aynı dönemine göre (364 gün)" />
        <Stat label="Bu ay (bugüne kadar)" value={formatTLCompact(d.kpi.mtdNet)} delta={d.kpi.mtdYoy} deltaLabel={`${formatDate(d.lastDay)} itibarıyla`} />
        <Stat
          label="Belgeyle eşleşen ciro payı"
          value={formatPercent(d.kpi.evidenceShare)}
          hint="Z raporu veya banka POS ile doğrulanan ciro"
          icon={<FileCheck2 className="size-4" aria-hidden />}
        />
        <Stat label="Zamanında beyan oranı" value={formatPercent(d.kpi.onTimeShare)} hint="Hedef %95 · ertesi gün 12:00" icon={<Timer className="size-4" aria-hidden />} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:grid-cols-3 sm:gap-4">
        <Stat label="İncelenmesi önerilen mağaza" value={String(d.kpi.flagged)} hint={`${d.kpi.certain} tanesinde belgeye dayalı kesin bulgu`} icon={<ShieldAlert className="size-4" aria-hidden />} />
        <Stat label="Tahmini aylık kira kaybı" value={formatTLCompact(d.kpi.estRentLoss)} hint={`${formatMonth(d.month)}, tüm risk skorları toplamı`} />
        <Stat label="Açık vaka" value={String(d.kpi.openCases)} hint="Belge talebi, yerinde denetim ve karar aşamaları" icon={<FolderSearch className="size-4" aria-hidden />} />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Aylık net ciro" description={`${d.today.slice(0, 4)} ile ${Number(d.today.slice(0, 4)) - 1} karşılaştırması (KDV hariç, nominal)`} />
          <CardBody>
            <TrendChart
              data={d.trend}
              series={[
                { key: "current", label: d.today.slice(0, 4), slot: 0 },
                { key: "previous", label: String(Number(d.today.slice(0, 4)) - 1), slot: 1 },
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Risk dağılımı" description={`${formatMonth(d.month)} · ${totalUnits} mağaza`} />
          <CardBody className="space-y-3">
            {LEVELS.map((l) => {
              const n = d.distribution.find((x) => x.level === l.key)?.n ?? 0;
              const Icon = l.icon;
              return (
                <div key={l.key} className="grid grid-cols-[120px_1fr_40px] items-center gap-3 text-[13px]">
                  <span className="flex items-center gap-1.5 font-medium text-ink">
                    <Icon className="size-4" style={{ color: l.color }} aria-hidden />
                    {l.label}
                  </span>
                  <div className="h-3.5 rounded-r-[4px]" style={{ width: `${totalUnits && n > 0 ? Math.max(2, (n / totalUnits) * 100) : 0}%`, background: l.color }} title={l.hint} />
                  <span className="num text-right font-medium">{n}</span>
                </div>
              );
            })}
            <p className="pt-1 text-[12.5px] text-ink-3">
              Kesin bulgu skoru doğrudan 90&apos;ın üstüne taşır. İstatistik yalnız önceliklendirir; ek kira tahakkuku belge veya yerinde denetimle yapılır.
            </p>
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
                        <Link href={`/magazalar/${r.unit_id}`} className="font-medium text-ink hover:text-brand-600">
                          {r.brand}
                        </Link>
                        <p className="text-[12px] text-ink-3">
                          {r.mall} · {r.unit_code} · {r.category}
                        </p>
                      </TD>
                      <TD>
                        <div className="flex items-center gap-2">
                          <RiskMeter value={r.probability} />
                          <RiskBadge probability={r.probability} />
                        </div>
                      </TD>
                      <TD className="text-[12.5px] text-ink-2">{r.rules}</TD>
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
