import Link from "next/link";
import { Download, FileSearch } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { BREAKDOWN_LABELS, getPeriodReport, periodOptions, REPORT_GRANULARITIES, type Breakdown } from "@/server/queries/reports";
import { formatNumber, formatPeriod, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { GRANULARITY_LABELS, type Granularity } from "@/lib/dates";
import { param, type SearchParams, cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Segmented } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Tx } from "@/components/ui/tx";
import { TrendChart } from "@/components/charts/trend-chart";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";

export const metadata = { title: "Dönem raporları" };

const GRANS: Granularity[] = REPORT_GRANULARITIES;
const BYS: Breakdown[] = ["magaza", "kategori", "avm", "kat"];

export default async function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("rapor.gor");
  const sp = await searchParams;
  const g = (GRANS.includes(param(sp, "g") as Granularity) ? param(sp, "g") : "ay") as Granularity;
  const by = (BYS.includes(param(sp, "kirilim") as Breakdown) ? param(sp, "kirilim") : "kategori") as Breakdown;
  const { ids } = await getSelectedMallIds(user);
  const malls = await getUserMalls(user);
  const r = await getPeriodReport(user, ids, g, param(sp, "p"), by);
  // Genel bakıştaki yıllık değişim tüm mağazalarınki, buradaki karşılaştırılabilir mağazalarınki: iki kartta aynı kapsam
  // satırı, sayfa başında da AVM kapsamı yazılır ki iki oran arasındaki farkın nedeni ilk bakışta görülsün.
  const mallScope = ids.length === malls.length && malls.length > 1 ? "Tüm AVM'ler" : malls.filter((m) => ids.includes(m.id)).map((m) => m.name).join(", ");
  const lflLine = `${formatNumber(r.coverage.lflUnits)} karşılaştırılabilir mağaza · ${r.period.label}`;
  const qs = (o: Record<string, string>) => "?" + new URLSearchParams({ g, p: r.period.key, kirilim: by, ...o }).toString();

  return (
    <>
      <PageHeader
        title="Dönem raporları"
        actions={
          <>
            {/* Yalnız sözleşme ve son 24 ayın beyanlarıyla: pilot öncesi "48 saatte ön tarama" raporu (A4, PDF). */}
            <LinkButton href="/on-tarama" prefetch={false}>
              <FileSearch className="size-4" aria-hidden /> <Tx>Ön tarama raporu</Tx>
            </LinkButton>
            <LinkButton href={`/api/rapor${qs({})}`} prefetch={false}>
              <Download className="size-4" aria-hidden /> Excel&apos;e aktar
            </LinkButton>
          </>
        }
      />
      <FilterBar>
        <Segmented active={g} items={GRANS.map((x) => ({ key: x, label: GRANULARITY_LABELS[x], href: `?g=${x}&kirilim=${by}` }))} />
        <ParamSelect name="p" label="Dönem" value={r.period.key} options={periodOptions(g)} />
        <ParamSelect name="kirilim" label="Kırılım" value={by} options={BYS.map((b) => ({ value: b, label: BREAKDOWN_LABELS[b] }))} />
      </FilterBar>
      <p className="-mt-2 mb-4 text-[12.5px] text-ink-3">
        <span className="font-medium text-ink-2">{mallScope}</span> · {formatPeriod(r.from, r.to)} aylık beyanları{r.ongoing ? " · dönem devam ediyor, son beyan edilen aya kadar" : ""} · karşılaştırma: {formatPeriod(r.ly.from, r.ly.to)} · büyüme oranları yalnız iki dönemde de açık olan mağazalarla
      </p>

      <StatGrid cols={5}>
        <Stat label="Net ciro (KDV hariç)" value={formatTLCompact(r.totals.net)} delta={r.totals.change} deltaLabel={`nominal · ${lflLine}`} />
        <Stat label="Reel değişim" value={formatPercent(r.totals.realChange, 1, true)} hint={`kategori TÜFE'siyle arındırılmış · ${lflLine}`} />
        <Stat
          label="Beyan kapsamı"
          value={`${formatNumber(r.coverage.declared)} / ${formatNumber(r.coverage.expected)}`}
          hint={r.coverage.expected > r.coverage.declared ? `${formatNumber(r.coverage.expected - r.coverage.declared)} aylık beyan eksik` : "Beklenen tüm aylık beyanlar verildi"}
        />
        <Stat label="m² verimi (aylık)" value={formatTL(r.totals.perM2)} hint="Net ciro / kiralanan net m², ay başına" />
        <Stat label="Ortalama sepet" value={formatTL(r.totals.basket)} hint={`${formatNumber(r.totals.receipts)} fiş`} />
      </StatGrid>

      <Card className="mt-4">
        <CardHeader title={`${GRANULARITY_LABELS[g]} net ciro eğilimi`} />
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
        <CardHeader
          title={`${BREAKDOWN_LABELS[by]} kırılımı`}
          description={`${r.period.label} · ${r.list.length} satır${r.coverage.missingRows ? ` · ${r.coverage.missingRows} satırda eksik beyan` : ""}`}
        />
        <TableWrap label="Dönem raporu" sortable>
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
                <TH numeric>Beyan</TH>
                <TH numeric title="Kapanmış vakalarda doğrulanan ek ciro" className="leading-tight whitespace-normal">Denetimle doğrulanan</TH>
              </tr>
            </THead>
            <tbody>
              {r.list.map((x) => (
                <TR key={x.key}>
                  <TD className="min-w-[200px]">
                    {x.unitId ? (
                      <Link href={`/magazalar/${x.unitId}`} className="font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
                        {x.label}
                      </Link>
                    ) : (
                      <span className="font-medium">{x.label}</span>
                    )}
                    {x.sub ? <p className="text-[12px] text-ink-3">{x.sub}</p> : null}
                  </TD>
                  <TD numeric className="font-medium">
                    {x.net == null ? <Badge tone="critical">Beyan yok</Badge> : formatTL(x.net)}
                    {x.net === 0 ? <p className="text-[11.5px] font-normal text-ink-3">sıfır beyan</p> : null}
                  </TD>
                  <TD numeric>
                    {x.share == null ? (
                      "—"
                    ) : (
                      <div className="flex items-center justify-end gap-2">
                        <div className="h-1.5 w-14 rounded-full bg-[#eff2f5]" aria-hidden>
                          <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${Math.min(100, x.share * 100 * (by === "magaza" ? 4 : 1))}%` }} />
                        </div>
                        {formatPercent(x.share)}
                      </div>
                    )}
                  </TD>
                  <TD numeric>{x.netLy ? formatTL(x.netLy) : "—"}</TD>
                  <TD numeric className={cn(x.change != null && x.change < 0 && "text-critical")}>{formatPercent(x.change, 1, true)}</TD>
                  <TD numeric className={cn(x.realChange != null && x.realChange < 0 && "text-critical")}>{formatPercent(x.realChange, 1, true)}</TD>
                  <TD numeric>{formatTL(x.perM2)}</TD>
                  <TD numeric className={cn(x.status !== "tam" && "text-critical")}>
                    {x.declared} / {x.expected}
                  </TD>
                  <TD numeric>{x.verified ? formatTL(x.verified) : "—"}</TD>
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
                <TD numeric>
                  {formatNumber(r.coverage.declared)} / {formatNumber(r.coverage.expected)}
                </TD>
                <TD numeric>{r.coverage.verified ? formatTL(r.coverage.verified) : "—"}</TD>
              </TR>
            </tbody>
          </Table>
        </TableWrap>
      </Card>
      <p className="mt-3 text-[12px] text-ink-3">
        Değişim oranları, iki dönemin tüm aylarını beyan etmiş mağazalarla (karşılaştırılabilir kapsam) hesaplanır; yeni açılan ve eksik beyanlı mağazalar değişime girmez. Reel değişimde her mağaza kendi kategori TÜFE&apos;siyle arındırılır; AVM ve kat kırılımında da aynı yöntem kullanıldığı için portföy reel değişimi her kırılımda aynıdır. Çok aylı vakanın doğrulanan ek cirosu aylara eşit dağıtılır, dönemde yalnız seçili aylara düşen pay görünür. &quot;Beyan yok&quot; satırında sözleşmesi süren ama dönemde hiç beyan vermemiş mağaza gösterilir; geçerli sıfır beyan &quot;sıfır beyan&quot; notuyla ayrılır. Beyan sütunu verilen / beklenen aylık beyan sayısıdır. Tutarlar beyan edilen net ciroya göredir; denetimle doğrulanan ek ciro ayrı sütundadır.
      </p>
    </>
  );
}
