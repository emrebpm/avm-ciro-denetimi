import Link from "next/link";
import { Download } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { BREAKDOWN_LABELS, getPeriodReport, periodOptions, type Breakdown } from "@/server/queries/reports";
import { formatDate, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { GRANULARITY_LABELS, type Granularity } from "@/lib/dates";
import { param, type SearchParams, cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Segmented } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { TrendChart } from "@/components/charts/trend-chart";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";

export const metadata = { title: "Dönem raporları" };

const GRANS: Granularity[] = ["gun", "hafta", "ay", "ceyrek", "yil"];
const BYS: Breakdown[] = ["magaza", "kategori", "avm", "kat"];

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("rapor.gor");
  const sp = await searchParams;
  const g = (GRANS.includes(param(sp, "g") as Granularity) ? param(sp, "g") : "ay") as Granularity;
  const by = (BYS.includes(param(sp, "kirilim") as Breakdown) ? param(sp, "kirilim") : "kategori") as Breakdown;
  const { ids } = await getSelectedMallIds(user);
  const r = await getPeriodReport(user, ids, g, param(sp, "p"), by);
  const qs = (o: Record<string, string>) => "?" + new URLSearchParams({ g, p: r.period.key, kirilim: by, ...o }).toString();

  return (
    <>
      <PageHeader
        title="Dönem raporları"
        description="Günlük beyanlardan türetilen ciro raporu. Geçen yıl kıyası gün hizalıdır (364 gün önce, aynı haftanın günleri); reel değişim TÜFE ile arındırılır."
        actions={
          <LinkButton href={`/api/rapor${qs({})}`} prefetch={false}>
            <Download className="size-4" aria-hidden /> Excel&apos;e aktar
          </LinkButton>
        }
      />
      <FilterBar>
        <Segmented active={g} items={GRANS.map((x) => ({ key: x, label: GRANULARITY_LABELS[x], href: `?g=${x}&kirilim=${by}` }))} />
        <ParamSelect name="p" label="Dönem" value={r.period.key} options={periodOptions(g)} />
        <ParamSelect name="kirilim" label="Kırılım" value={by} options={BYS.map((b) => ({ value: b, label: BREAKDOWN_LABELS[b] }))} />
      </FilterBar>
      <p className="-mt-2 mb-4 text-[12.5px] text-ink-3">
        {formatDate(r.from)} – {formatDate(r.to)} ({r.days} gün){r.ongoing ? " · dönem devam ediyor, dün itibarıyla" : ""} · karşılaştırma: {formatDate(r.ly.from)} – {formatDate(r.ly.to)}
      </p>

      <StatGrid>
        <Stat label="Net ciro (KDV hariç)" value={formatTLCompact(r.totals.net)} delta={r.totals.change} deltaLabel="nominal, geçen yıla göre" />
        <Stat label="Reel değişim" value={formatPercent(r.totals.realChange, 1, true)} hint={`TÜFE değişimi ${formatPercent(r.totals.cpiChange, 1, true)}`} />
        <Stat label="m² verimi (aylık)" value={formatTL(r.totals.perM2)} hint="Net ciro / kiralanan net m², 30,4 güne ölçeklenmiş" />
        <Stat label="Ortalama sepet" value={formatTL(r.totals.basket)} hint={`${formatNumber(r.totals.receipts)} fiş`} />
      </StatGrid>

      <Card className="mt-4">
        <CardHeader title={`${GRANULARITY_LABELS[g]} net ciro eğilimi`} description="Bu dönem ve geçen yılın gün hizalı aynı dönemi" />
        <CardBody>
          <TrendChart
            data={r.trend}
            series={[
              { key: "current", label: "Bu dönem", slot: 0 },
              { key: "previous", label: "Geçen yıl", slot: 1 },
            ]}
            height={240}
          />
        </CardBody>
      </Card>

      <Card className="mt-4">
        <CardHeader title={`${BREAKDOWN_LABELS[by]} kırılımı`} description={`${r.period.label} · ${r.list.length} satır`} />
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>{BREAKDOWN_LABELS[by]}</TH>
                <TH numeric>Net ciro</TH>
                <TH numeric>Pay</TH>
                <TH numeric>Geçen yıl</TH>
                <TH numeric>Nominal</TH>
                <TH numeric>Reel</TH>
                <TH numeric>m² verimi (aylık)</TH>
              </tr>
            </THead>
            <tbody>
              {r.list.map((x) => (
                <TR key={x.key}>
                  <TD className="min-w-[200px]">
                    {x.unitId ? (
                      <Link href={`/magazalar/${x.unitId}`} className="font-medium hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                        {x.label}
                      </Link>
                    ) : (
                      <span className="font-medium">{x.label}</span>
                    )}
                    {x.sub ? <p className="text-[12px] text-ink-3">{x.sub}</p> : null}
                  </TD>
                  <TD numeric className="font-medium">{formatTL(x.net)}</TD>
                  <TD numeric>
                    <div className="flex items-center justify-end gap-2">
                      <div className="h-1.5 w-14 rounded-full bg-[#eef0f2]" aria-hidden>
                        <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, x.share * 100 * (by === "magaza" ? 4 : 1))}%` }} />
                      </div>
                      {formatPercent(x.share)}
                    </div>
                  </TD>
                  <TD numeric>{x.netLy ? formatTL(x.netLy) : "—"}</TD>
                  <TD numeric className={cn(x.change != null && x.change < 0 && "text-critical")}>{formatPercent(x.change, 1, true)}</TD>
                  <TD numeric className={cn(x.realChange != null && x.realChange < 0 && "text-critical")}>{formatPercent(x.realChange, 1, true)}</TD>
                  <TD numeric>{formatTL(x.perM2)}</TD>
                </TR>
              ))}
              <TR className="bg-surface-2 font-semibold">
                <TD>Toplam</TD>
                <TD numeric>{formatTL(r.totals.net)}</TD>
                <TD numeric>%100</TD>
                <TD numeric>{formatTL(r.totals.netLy)}</TD>
                <TD numeric>{formatPercent(r.totals.change, 1, true)}</TD>
                <TD numeric>{formatPercent(r.totals.realChange, 1, true)}</TD>
                <TD numeric>{formatTL(r.totals.perM2)}</TD>
              </TR>
            </tbody>
          </Table>
        </TableWrap>
      </Card>
      <p className="mt-3 text-[12px] text-ink-3">Yeni açılan mağazalarda geçen yıl verisi olmadığı için değişim gösterilmez. Tutarlar sözleşme matrahına göre değil, beyan edilen net ciroya göredir.</p>
    </>
  );
}
