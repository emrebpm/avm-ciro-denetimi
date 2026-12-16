import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser, requirePermission } from "@/lib/auth/session";
import { getUnitStats, type TestRow } from "@/server/queries/audit-tests";
import { formatMonth, formatNumber, formatPercent, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { STAT_TEST_CODES, STAT_TESTS } from "@/domain/stat-tests/types";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { ForecastChart, type ForecastPoint } from "@/components/charts/forecast-chart";
import { TestStatusBadge } from "@/components/domain/audit-tests";
import { getUnitTitle } from "@/server/queries/units";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const id = toId((await params).id);
  const name = user && id ? await getUnitTitle(user, id).catch(() => null) : null;
  return { title: name ? `${name} · İstatistik testleri` : "Mağaza istatistik testleri" };
}

export default async function UnitStatsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("denetim.gor");
  const unitId = toId((await params).id);
  if (!unitId) notFound();
  const data = await getUnitStats(user, unitId);
  if (!data) notFound();
  const { head, tests, months, counts } = data;
  const byCode = new Map(tests.map((t) => [t.test_code, t]));
  const chart: ForecastPoint[] = months.map((m) => ({
    x: formatMonth(m.month, true),
    xLabel: formatMonth(m.month),
    declared: m.declared > 0 ? m.declared : null,
    expected: m.expected,
    band: m.lower != null && m.upper != null ? [m.lower, m.upper] : null,
    pos: null,
    z: null,
  }));
  const below = months.filter((m) => m.lower != null && m.declared > 0 && m.declared < m.lower);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "İstatistiksel testler", href: "/istatistik" }, { label: `${head.brand} ${head.unit_code}` }]}
        title={`${head.brand} · ${head.unit_code}`}
        description={`${head.tenant} · ${head.category} · ${head.mall}`}
        actions={
          <>
            <Link href={`/magazalar/${unitId}`} className="text-[13px] text-brand-500 hover:underline">
              Mağaza analizi
            </Link>
            <Link href={`/mutabakat/${unitId}`} className="text-[13px] text-brand-500 hover:underline">
              Belge mutabakatı ({counts.belge})
            </Link>
            <Link href={`/saha-testleri?birim=${unitId}`} className="text-[13px] text-brand-500 hover:underline">
              Saha testleri ({counts.ziyaret + counts.gorusme + counts.gozlem})
            </Link>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Beyan ve regresyon tahmini" description="Örneklem dışı tahmin, %95 aralık" />
            <CardBody>
              {chart.some((c) => c.expected != null) ? (
                <ForecastChart data={chart} bandLabel="%95 tahmin aralığı" expectedLabel="Regresyon tahmini" />
              ) : (
                <p className="text-[13px] text-ink-3">Bu mağaza için yeterli geçmiş yok (en az 6 aylık beyan gerekir).</p>
              )}
            </CardBody>
            {below.length ? (
              <p className="border-t border-line px-4 py-2 text-[13px] text-ink-2">
                Aralığın altında kalan aylar:{" "}
                {below.map((m) => (
                  <span key={m.month} className="mr-2 whitespace-nowrap">
                    <strong>{formatMonth(m.month, true)}</strong> <span className="num text-ink-3">(beyan {formatTL(m.declared)}, alt sınır {formatTL(m.lower)})</span>
                  </span>
                ))}
              </p>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Test sonuçları" />
            <ul className="divide-y divide-line">
              {STAT_TEST_CODES.map((c) => {
                const t = byCode.get(c);
                return (
                  <li key={c} className="px-4 py-3 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink">{STAT_TESTS[c].label}</p>
                      {t ? <TestStatusBadge status={t.status} /> : <span className="text-[12px] text-ink-3">sonuç yok</span>}
                    </div>
                    {t ? <p className="mt-1 text-ink-2">{t.message}</p> : null}
                    {t ? <Details t={t} /> : null}
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Testler ne ölçer?" />
            <ul className="divide-y divide-line text-[12.5px]">
              {STAT_TEST_CODES.map((c) => (
                <li key={c} className="px-4 py-2">
                  <p className="font-semibold text-ink">{STAT_TESTS[c].short}</p>
                  <p className="text-ink-3">{STAT_TESTS[c].description}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

/** Testin öne çıkan sayıları (ham metrikler JSON olarak da saklanır). */
function Details({ t }: { t: TestRow }) {
  const m = t.metrics as Record<string, unknown>;
  const n = (k: string) => (typeof m[k] === "number" ? (m[k] as number) : null);
  const rows: { label: string; value: string }[] = [];
  if (t.test_code === "korelasyon") {
    if (n("r") != null) rows.push({ label: "Korelasyon (r)", value: formatNumber(n("r")!, 2) });
    if (n("esneklik") != null) rows.push({ label: "Esneklik", value: formatNumber(n("esneklik")!, 2) });
    if (n("kategoriR") != null) rows.push({ label: "Kategori medyanı (r)", value: formatNumber(n("kategoriR")!, 2) });
  }
  if (t.test_code === "regresyon" && Array.isArray(m.aylar)) {
    const aylar = m.aylar as { ay: string; beyan: number; beklenen: number; alt: number; ust: number }[];
    return (
      <TableWrap className="mt-2">
        <Table>
          <THead>
            <tr>
              <TH>Ay</TH>
              <TH numeric>Beyan</TH>
              <TH numeric>Tahmin</TH>
              <TH numeric>Alt sınır</TH>
              <TH numeric>Beyan / tahmin</TH>
            </tr>
          </THead>
          <tbody>
            {aylar.map((a) => (
              <TR key={a.ay} className={a.beyan < a.alt ? "bg-[#ffebe966]" : undefined}>
                <TD>{formatMonth(a.ay, true)}</TD>
                <TD numeric>{formatTL(a.beyan)}</TD>
                <TD numeric>{formatTL(a.beklenen)}</TD>
                <TD numeric>{formatTL(a.alt)}</TD>
                <TD numeric className={a.beyan < a.alt ? "font-semibold text-critical" : undefined}>
                  {formatPercent(a.beyan / a.beklenen, 0)}
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </TableWrap>
    );
  }
  if (!rows.length) return null;
  return (
    <p className="mt-1 flex flex-wrap gap-x-4 text-[12px] text-ink-3">
      {rows.map((r) => (
        <span key={r.label}>
          {r.label}: <span className="num font-medium text-ink-2">{r.value}</span>
        </span>
      ))}
    </p>
  );
}
