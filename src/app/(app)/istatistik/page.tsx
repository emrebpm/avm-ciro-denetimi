import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getStatOverview, type TestRow } from "@/server/queries/audit-tests";
import { formatDateTime, formatMonth, formatNumber, formatPercent } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { STAT_TEST_CODES, STAT_TESTS, statusRank, type StatTestCode, type TestStatus } from "@/domain/stat-tests/types";
import type { RegressionSummary } from "@/domain/forecast/regression";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { TestStatusBadge, TestStatusCell } from "@/components/domain/audit-tests";

export const metadata = { title: "İstatistiksel testler" };

export default async function StatisticsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const sp = await searchParams;
  const tab = (param(sp, "test") ?? "ozet") as StatTestCode | "ozet";
  const showAll = param(sp, "hepsi") === "1";
  const { ids } = await getSelectedMallIds(user);
  const data = await getStatOverview(user, ids);
  if (!data) {
    return (
      <>
        <PageHeader title="İstatistiksel testler" />
        <Card>
          <EmptyState title="Henüz analiz çalıştırılmadı">Testler analiz çalıştırmasıyla birlikte hesaplanır.</EmptyState>
        </Card>
      </>
    );
  }
  const { run, model, results } = data;
  const count = (code: StatTestCode, st: TestStatus) => results.filter((r) => r.test_code === code && r.status === st).length;
  const suspicious = results.filter((r) => r.status === "supheli").length;
  const watch = results.filter((r) => r.status === "izle").length;

  return (
    <>
      <PageHeader
        title="İstatistiksel testler"
        description="Her analiz çalıştırmasında mağaza başına sekiz istatistiksel test. Sonuçlar kanıt değil yönlendiricidir: şüpheli çıkan mağazada belge istenir veya saha testi yapılır."
        meta={
          <>
            <span>Analiz #{run.id}</span>
            <span>·</span>
            <span>
              {formatMonth(run.fromMonth)} – {formatMonth(run.toMonth)}
            </span>
            {run.finishedAt ? (
              <>
                <span>·</span>
                <span>{formatDateTime(run.finishedAt)}</span>
              </>
            ) : null}
          </>
        }
      />

      <StatGrid className="mb-4">
        <Stat label="Regresyon hatası (MAPE)" value={model?.dogrulama.mape != null ? formatPercent(model.dogrulama.mape) : "—"} hint={`${formatNumber(model?.dogrulama.tahminSayisi ?? 0)} örneklem dışı tahmin`} />
        <Stat label="%95 aralık kapsaması" value={model?.dogrulama.kapsama95 != null ? formatPercent(model.dogrulama.kapsama95) : "—"} hint="Beyanların aralık içinde kalma oranı (hedef %95)" />
        <Stat label="Şüpheli sonuç" value={String(suspicious)} tone={suspicious ? "alarm" : undefined} hint={`${new Set(results.filter((r) => r.status === "supheli").map((r) => r.unit_id)).size} mağazada`} />
        <Stat label="İzlenecek sonuç" value={String(watch)} hint={`${results.length} test sonucu`} />
      </StatGrid>

      <LinkTabs
        active={tab}
        items={[
          { key: "ozet", label: "Özet", href: "?test=ozet" },
          ...STAT_TEST_CODES.map((c) => ({ key: c, label: STAT_TESTS[c].short, href: `?test=${c}`, count: count(c, "supheli") + count(c, "izle") || undefined })),
        ]}
      />

      {tab === "ozet" ? <Overview results={results} model={model} showAll={showAll} /> : <TestTab code={tab} results={results.filter((r) => r.test_code === tab)} />}
    </>
  );
}

function Overview({ results, model, showAll }: { results: TestRow[]; model: RegressionSummary | undefined; showAll: boolean }) {
  const byUnit = new Map<number, { head: TestRow; tests: Map<StatTestCode, TestRow> }>();
  for (const r of results) {
    const u = byUnit.get(r.unit_id) ?? { head: r, tests: new Map() };
    u.tests.set(r.test_code, r);
    byUnit.set(r.unit_id, u);
  }
  const rank = (u: { tests: Map<StatTestCode, TestRow> }) => [...u.tests.values()].reduce((a, t) => a + (t.status === "supheli" ? 10 : t.status === "izle" ? 1 : 0), 0);
  const units = [...byUnit.values()].sort((a, b) => rank(b) - rank(a) || a.head.brand.localeCompare(b.head.brand, "tr"));
  const flagged = units.filter((u) => rank(u) > 0);
  const shown = showAll ? units : flagged;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Mağaza × test"
          description={`${flagged.length} mağazada en az bir şüpheli veya izlenecek sonuç`}
          actions={
            <Link href={showAll ? "?test=ozet" : "?test=ozet&hepsi=1"} className="text-[13px] text-brand-500 hover:underline">
              {showAll ? "Yalnız işaretlileri göster" : `Tüm mağazalar (${units.length})`}
            </Link>
          }
        />
        {shown.length ? (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  {STAT_TEST_CODES.map((c) => (
                    <TH key={c} className="text-center">
                      <Link href={`?test=${c}`} className="hover:underline">
                        {STAT_TESTS[c].short}
                      </Link>
                    </TH>
                  ))}
                </tr>
              </THead>
              <tbody>
                {shown.map((u) => (
                  <TR key={u.head.unit_id}>
                    <TD className="whitespace-nowrap">
                      <Link href={`/istatistik/${u.head.unit_id}`} className="font-semibold text-brand-500 hover:underline">
                        {u.head.brand}
                      </Link>{" "}
                      <span className="font-mono text-[12px] text-ink-3">{u.head.unit_code}</span>
                      <span className="block text-[12px] text-ink-3">{u.head.category}</span>
                    </TD>
                    {STAT_TEST_CODES.map((c) => (
                      <TD key={c} className="text-center">
                        <TestStatusCell status={u.tests.get(c)?.status} title={u.tests.get(c)?.message} />
                      </TD>
                    ))}
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <EmptyState title="İşaretli mağaza yok" />
        )}
      </Card>

      {model ? <ModelCard model={model} /> : null}
    </div>
  );
}

function ModelCard({ model }: { model: RegressionSummary }) {
  return (
    <Card>
      <CardHeader title="Regresyon modeli" description={model.yontem} />
      <CardBody className="space-y-2 text-[13px] text-ink-2">
        <p>
          Bağımlı değişken mağazanın aylık net beyanının logaritmasıdır. Mağaza sabit etkisi (her mağazanın kendi düzeyi) ve kategori × takvim ayı mevsim etkisi modelde
          yer alır; katsayılar mağaza içi değişimden tahmin edilir. Log-log modelde katsayı esneklik olarak okunur: ziyaretçi %1 artınca ciro yaklaşık β% artar. Her ay için
          model yalnız o aydan önceki verilerle kurulur (örneklem dışı); tahmin aralığı geçmiş örneklem dışı hataların büyüklüğüyle kalibre edilir.
        </p>
        <p className="text-[12px] text-ink-3">
          {formatNumber(model.gozlem)} gözlem · {model.magaza} mağaza · serbestlik derecesi {model.serbestlikDerecesi} · mağaza içi R² {model.r2MagazaIci != null ? formatNumber(model.r2MagazaIci, 2) : "—"} ·
          artık sapma {model.artikSapma != null ? formatNumber(model.artikSapma, 2) : "—"} · aralık kalibrasyonu ×{formatNumber(model.dogrulama.kalibrasyon ?? 1, 2)} · medyan hata{" "}
          {model.dogrulama.medyanApe != null ? formatPercent(model.dogrulama.medyanApe) : "—"}
        </p>
      </CardBody>
      <TableWrap>
        <Table>
          <THead>
            <tr>
              <TH>Değişken</TH>
              <TH numeric>Katsayı (β)</TH>
              <TH numeric>Std. hata</TH>
              <TH numeric>t</TH>
              <TH numeric>p</TH>
              <TH>Anlamı</TH>
            </tr>
          </THead>
          <tbody>
            {model.katsayilar.map((k) => (
              <TR key={k.anahtar}>
                <TD className="whitespace-nowrap font-semibold">{k.etiket}</TD>
                <TD numeric>{formatNumber(k.beta, 2)}</TD>
                <TD numeric className="text-ink-3">
                  {formatNumber(k.se, 2)}
                </TD>
                <TD numeric className="text-ink-3">
                  {formatNumber(k.t, 1)}
                </TD>
                <TD numeric className={k.p < 0.05 ? "font-semibold" : "text-ink-3"}>
                  {k.p < 0.001 ? "<0,001" : formatNumber(k.p, 2)}
                </TD>
                <TD className="min-w-[260px] text-[12px] text-ink-2">{k.aciklama}</TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </TableWrap>
    </Card>
  );
}

function TestTab({ code, results }: { code: StatTestCode; results: TestRow[] }) {
  const sorted = [...results].sort((a, b) => statusRank(b.status) - statusRank(a.status) || b.score - a.score);
  return (
    <Card>
      <CardHeader title={STAT_TESTS[code].label} description={`${results.filter((r) => r.status === "supheli").length} şüpheli · ${results.filter((r) => r.status === "izle").length} izle`} />
      <p className="border-b border-line px-4 py-2.5 text-[13px] text-ink-2">{STAT_TESTS[code].description}</p>
      {sorted.length ? (
        <>
          <TableWrap className="hidden md:block">
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Sonuç</TH>
                  <TH>Dönem</TH>
                  <TH>Açıklama</TH>
                </tr>
              </THead>
              <tbody>
                {sorted.map((r) => (
                  <TR key={r.unit_id}>
                    <TD className="whitespace-nowrap">
                      <Link href={`/istatistik/${r.unit_id}`} className="font-semibold text-brand-500 hover:underline">
                        {r.brand}
                      </Link>{" "}
                      <span className="font-mono text-[12px] text-ink-3">{r.unit_code}</span>
                      <span className="block text-[12px] text-ink-3">{r.mall}</span>
                    </TD>
                    <TD>
                      <TestStatusBadge status={r.status} />
                    </TD>
                    <TD className="text-[12px] whitespace-nowrap text-ink-3">{r.period_start ? `${formatMonth(r.period_start, true)} – ${formatMonth(r.period_end, true)}` : "—"}</TD>
                    <TD className="text-[13px] text-ink-2">{r.message}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <ul className="divide-y divide-line md:hidden">
            {sorted.map((r) => (
              <li key={r.unit_id} className="space-y-1 px-4 py-3 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <Link href={`/istatistik/${r.unit_id}`} className="font-semibold text-brand-500">
                    {r.brand} <span className="font-mono text-[12px] text-ink-3">{r.unit_code}</span>
                  </Link>
                  <TestStatusBadge status={r.status} />
                </div>
                <p className="text-ink-2">{r.message}</p>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState title="Bu test için sonuç yok" />
      )}
    </Card>
  );
}
