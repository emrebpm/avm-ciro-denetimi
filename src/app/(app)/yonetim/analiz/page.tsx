import { requirePermission } from "@/lib/auth/session";
import { getModelValidation } from "@/server/queries/admin";
import { formatDateTime, formatMonth, formatNumber, formatPercent } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Callout } from "@/components/ui/callout";
import { TrendChart } from "@/components/charts/trend-chart";
import { BarList } from "@/components/charts/bar-list";

export const metadata = { title: "Model doğrulama" };

const MS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

export default async function ModelPage() {
  const user = await requirePermission("kural.gor");
  const { run, runs, byMonth, byCategory, caseHit } = await getModelValidation(user);
  const s = (run?.stats ?? {}) as Record<string, number>;
  const x = (m: string) => `${MS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

  return (
    <>
      <PageHeader
        title="Model doğrulama"
        meta={run ? <Badge>Model {run.modelVersion.replace(/^mvp-/, "")}</Badge> : null}
      />
      <StatGrid>
        <Stat label="Aylık ortalama mutlak hata (MAPE)" value={formatPercent(s.aylikMAPE)} hint={`Bulgusuz tüm mağaza-aylar, eşit ağırlık · medyan ${formatPercent(s.aylikMedyanAPE)} · hedef < %10`} />
        <Stat
          label="%90 aralık kapsaması"
          value={formatPercent(s.aralikKapsamasi)}
          hint={
            s.aralikKapsamasi != null && (s.aralikKapsamasi < 0.88 || s.aralikKapsamasi > 0.92)
              ? `Hedef %88–92 dışında: aralık ${s.aralikKapsamasi > 0.92 ? "gereğinden geniş" : "dar"}, kalibrasyon gerekli`
              : "Hedef %88–92 (kalibrasyon)"
          }
          tone={s.aralikKapsamasi != null && (s.aralikKapsamasi < 0.88 || s.aralikKapsamasi > 0.92) ? "alarm" : undefined}
        />
        <Stat label="Artık dağılımı (q05 / q95)" value={`${formatPercent(s.artikQ05, 1, true)} / ${formatPercent(s.artikQ95, 1, true)}`} hint="log(beyan / tahmin)" />
        <Stat label="Vaka isabeti" value={formatPercent(caseHit?.decided ? caseHit.verified / caseHit.decided : null, 0)} hint={`${caseHit?.verified ?? 0} / ${caseHit?.decided ?? 0} kararda fark doğrulandı`} />
      </StatGrid>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Aylık hata (MAPE)" description="Bulgusuz mağaza-aylar" />
          <CardBody>
            <TrendChart data={byMonth.map((m) => ({ x: x(m.month), xLabel: formatMonth(m.month), mape: m.mape * 100 }))} series={[{ key: "mape", label: "MAPE (%)", slot: 0 }]} valueFormat="pct" height={220} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="%90 aralık kapsaması" />
          <CardBody>
            <TrendChart data={byMonth.map((m) => ({ x: x(m.month), xLabel: formatMonth(m.month), cov: m.coverage * 100 }))} series={[{ key: "cov", label: "Kapsama (%)", slot: 2 }]} valueFormat="pct" height={220} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Model ağırlıkları" />
          <CardBody>
            <TrendChart
              data={byMonth.map((m) => ({ x: x(m.month), xLabel: formatMonth(m.month), peer: m.peer * 100, traffic: m.traffic * 100, regression: m.regression * 100 }))}
              series={[
                { key: "peer", label: "Emsal m²", slot: 0 },
                { key: "traffic", label: "Ziyaretçi zinciri", slot: 1 },
                { key: "regression", label: "Regresyon modeli", slot: 2 },
              ]}
              valueFormat="pct"
              height={220}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Kategoriye göre hata" description="MAPE, tüm aylar; kategori içi ortalama (mağaza-ay başına eşit ağırlık)" />
          <CardBody>
            <BarList items={byCategory.map((c) => ({ label: c.category, sub: `${c.n} mağaza-ay`, value: c.mape * 100 }))} format={(v) => `%${v.toFixed(1).replace(".", ",")}`} reference={{ value: 10, label: "Hedef üst sınır" }} />
          </CardBody>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader title="Analiz çalıştırmaları" />
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>#</TH>
                <TH>Başlangıç</TH>
                <TH>Dönem</TH>
                <TH>Model</TH>
                <TH numeric>Mağaza</TH>
                <TH numeric>Bulgu</TH>
                <TH numeric>MAPE</TH>
                <TH numeric>Kapsama</TH>
                <TH numeric>Süre</TH>
                <TH>Başlatan</TH>
              </tr>
            </THead>
            <tbody>
              {runs.map((r) => (
                <TR key={r.id}>
                  <TD>{r.id}</TD>
                  <TD className="whitespace-nowrap">{formatDateTime(r.started_at)}</TD>
                  <TD className="whitespace-nowrap">
                    {formatMonth(r.from_month, true)} – {formatMonth(r.to_month, true)}
                  </TD>
                  <TD className="text-[12.5px] text-ink-2">{r.model_version.replace(/^mvp-/, "")}</TD>
                  <TD numeric>{r.stats.magaza ?? "—"}</TD>
                  <TD numeric>{r.stats.bulgu ?? "—"}</TD>
                  <TD numeric>{formatPercent(r.stats.aylikMAPE)}</TD>
                  <TD numeric>{formatPercent(r.stats.aralikKapsamasi)}</TD>
                  <TD numeric>{r.stats.sureMs ? `${formatNumber(r.stats.sureMs / 1000, 1)} sn` : "—"}</TD>
                  <TD className="text-ink-2">{r.by ?? "Zamanlanmış görev"}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      </Card>
      <Callout className="mt-4" title="Yöntem">
        Üç model birleştirilir: (1) aynı kategorideki emsal mağazaların m² verimi × AVM etkisi, (2) ziyaretçi × dönüşüm × sepet zinciri (dönüşüm oranı geçen yılın aynı ayından),
        (3) regresyon modeli: mağaza sabit etkili log-log panel; ziyaretçi, AYD m² ciro endeksi, kategori TÜFE’si, takvim (hafta sonu, tatil, kampanya) ve hava değişkenleriyle kurulur, her ayın tahmini yalnız önceki aylardan öğrenilir. Ağırlıklar geriye dönük hatayla ters
        orantılıdır; tahmin aralığı ampirik artık dağılımından gelir.
        90 günden kısa geçmişi olan mağazalarda yalnız belgeye dayalı (kesin) kurallar alarm üretir.
      </Callout>
    </>
  );
}
