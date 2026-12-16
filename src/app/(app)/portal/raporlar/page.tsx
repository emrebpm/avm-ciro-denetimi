import { requirePermission } from "@/lib/auth/session";
import { getPeriodReport, periodOptions } from "@/server/queries/reports";
import { formatDate, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { GRANULARITY_LABELS, type Granularity } from "@/lib/dates";
import { param, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { Segmented } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { TrendChart } from "@/components/charts/trend-chart";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";

export const metadata = { title: "Raporlarım" };

const GRANS: Granularity[] = ["gun", "hafta", "ay", "ceyrek", "yil"];

export default async function TenantReports({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("portal.gor");
  const sp = await searchParams;
  const g = (GRANS.includes(param(sp, "g") as Granularity) ? param(sp, "g") : "ay") as Granularity;
  const r = await getPeriodReport(user, user.mallIds, g, param(sp, "p"), "magaza");
  return (
    <>
      <PageHeader title="Raporlarım" description="Beyanlarınızdan türetilen günlük, haftalık, aylık, çeyreklik ve yıllık ciro; geçen yılın aynı dönemiyle (364 gün hizalı) karşılaştırma." />
      <FilterBar>
        <Segmented active={g} items={GRANS.map((x) => ({ key: x, label: GRANULARITY_LABELS[x], href: `?g=${x}` }))} />
        <ParamSelect name="p" label="Dönem" value={r.period.key} options={periodOptions(g)} />
      </FilterBar>
      <p className="-mt-2 mb-4 text-[12.5px] text-ink-3">
        {formatDate(r.from)} – {formatDate(r.to)}
        {r.ongoing ? " · dönem devam ediyor" : ""}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Net ciro" value={formatTLCompact(r.totals.net)} delta={r.totals.change} deltaLabel="geçen yıla göre" />
        <Stat label="Reel değişim" value={formatPercent(r.totals.realChange, 1, true)} hint={`TÜFE ${formatPercent(r.totals.cpiChange, 1, true)}`} />
        <Stat label="Ortalama sepet" value={formatTL(r.totals.basket)} hint={`${formatNumber(r.totals.receipts)} fiş`} />
      </div>
      <Card className="mt-4">
        <CardHeader title="Eğilim" />
        <CardBody>
          <TrendChart data={r.trend} series={[{ key: "current", label: "Bu dönem", slot: 0 }, { key: "previous", label: "Geçen yıl", slot: 1 }]} height={220} />
        </CardBody>
      </Card>
      <Card className="mt-4">
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>Mağaza</TH>
                <TH numeric>Net ciro</TH>
                <TH numeric>Geçen yıl</TH>
                <TH numeric>Değişim</TH>
                <TH numeric>m² verimi (aylık)</TH>
              </tr>
            </THead>
            <tbody>
              {r.list.map((x) => (
                <TR key={x.key}>
                  <TD>
                    <span className="font-medium">{x.label}</span>
                    <p className="text-[12px] text-ink-3">{x.sub}</p>
                  </TD>
                  <TD numeric className="font-medium">{formatTL(x.net)}</TD>
                  <TD numeric>{formatTL(x.netLy)}</TD>
                  <TD numeric>{formatPercent(x.change, 1, true)}</TD>
                  <TD numeric>{formatTL(x.perM2)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      </Card>
    </>
  );
}
