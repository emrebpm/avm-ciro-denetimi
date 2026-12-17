import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Dices, FileCheck2, FolderOpen, Info } from "lucide-react";
import { getCurrentUser, requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getUnitDetail, getUnitTitle } from "@/server/queries/units";
import { openCase } from "@/server/actions/cases";
import { formatDate, formatDateTime, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact, formatTaxId } from "@/lib/format";
import { PERIOD_LABELS, periodLabel } from "@/domain/periods";
import { param, toId, type SearchParams } from "@/lib/utils";
import { breakpoint } from "@/domain/rent";
import { CASE_DECISION_LABELS, CASE_STATUS_LABELS, CLOSURE_REASON_LABELS, LOCATION_LABELS, floorLabel, type CaseDecision, type CaseStatus } from "@/domain/labels";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { SectionNav } from "@/components/ui/section-nav";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, CertaintyBadge, RiskBadge } from "@/components/ui/badge";
import { RiskMeter } from "@/components/ui/meter";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Button, buttonClass } from "@/components/ui/button";
import { Callout, EmptyState } from "@/components/ui/callout";
import { ForecastChart, type ForecastPoint } from "@/components/charts/forecast-chart";
import { BAND } from "@/components/charts/theme";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { HowCalc } from "@/components/ui/how-calc";
import { tx } from "@/components/ui/tx-node";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const id = toId((await params).id);
  const title = user && id ? await getUnitTitle(user, id) : null;
  return { title: title ?? "Mağaza" };
}

const RULES = new Map(RULE_CATALOG.map((r) => [r.code, r]));
const MS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

export default async function UnitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const user = await requirePermission("magaza.gor");
  const { id } = await params;
  const sp = await searchParams;
  const unitId = toId(id);
  if (!unitId) notFound();
  const d = await getUnitDetail(user, unitId, param(sp, "ay"));
  if (!d) notFound();
  const h = d.header;
  const cur = d.monthly.find((m) => m.month === d.month);
  const vatRatio = cur?.declared ? cur.vat / cur.declared : 0.1;
  const term = [...d.terms].reverse().find((t) => t.valid_from <= d.month) ?? d.terms.at(-1);

  const monthlyPoints: ForecastPoint[] = d.monthly.map((m) => {
    const v = m.declared ? m.vat / m.declared : vatRatio;
    return {
      x: `${MS[Number(m.month.slice(5, 7)) - 1]} ${m.month.slice(2, 4)}`,
      xLabel: formatMonth(m.month),
      declared: m.declared,
      expected: m.expected,
      band: m.lower != null && m.upper != null ? [m.lower, m.upper] : null,
      z: m.z_days >= m.days * 0.8 ? m.z_net : null,
      pos: m.pos_card != null && m.pos_days >= m.days * 0.8 ? m.pos_card / (1 + v) : null,
    };
  });
  // Aynı kural birden çok ayda tekrar ettiğinde tek satırda toplanır: önce bu ayın bulguları, sonra en yeni ay.
  const groupMap = new Map<string, typeof d.findings>();
  for (const f of [...d.findings].sort((a, b) => b.month.localeCompare(a.month))) {
    groupMap.set(f.rule_code, [...(groupMap.get(f.rule_code) ?? []), f]);
  }
  const certaintyRank = { kesin: 0, guclu: 1, zayif: 2 } as const;
  const findingGroups = [...groupMap.entries()]
    .map(([code, items]) => ({ code, items }))
    .sort(
      (a, b) =>
        Number(b.items[0].month === d.month) - Number(a.items[0].month === d.month) ||
        certaintyRank[a.items[0].certainty] - certaintyRank[b.items[0].certainty] ||
        b.items.length - a.items.length,
    );
  const deviation = cur?.expected && cur.declared != null ? cur.declared / cur.expected - 1 : null;
  // "Nasıl hesaplandı?" açıklamaları: bu ayın gerçek rakamlarıyla.
  const fmtOrDash = (v: number | null | undefined) => (v != null ? formatTL(v) : "—");
  const explainExpected = cur?.weights ? (
    <HowCalc
      topic="tahmini_ciro"
      rows={[
        { label: "Emsal m² modeli", value: `${fmtOrDash(cur.peer)} × ${formatPercent(cur.weights.peer, 0)}` },
        { label: "Ziyaretçi zinciri", value: `${fmtOrDash(cur.traffic)} × ${formatPercent(cur.weights.traffic, 0)}` },
        { label: "Regresyon modeli", value: `${fmtOrDash(cur.regression)} × ${formatPercent(cur.weights.regression, 0)}` },
        { label: "Beklenen ciro", value: fmtOrDash(cur.expected), strong: true },
        ...(cur.lower != null && cur.upper != null ? [{ label: "%90 tahmin aralığı", value: `${formatTLCompact(cur.lower)} – ${formatTLCompact(cur.upper)}` }] : []),
      ]}
    />
  ) : null;
  const explainDeviation =
    deviation != null ? (
      <HowCalc
        topic="sapma"
        rows={[
          { label: "Beyan (net)", value: fmtOrDash(cur?.declared) },
          { label: "Beklenen ciro", value: fmtOrDash(cur?.expected) },
          { label: "Sapma", value: formatPercent(deviation, 1, true), strong: true },
        ]}
      />
    ) : null;
  const explainLoss = d.risk ? (
    <HowCalc
      topic="kira_kaybi"
      rows={[
        { label: "Beyan (net)", value: fmtOrDash(cur?.declared) },
        { label: "Tahmini ciro farkı", value: formatTL(d.risk.est_turnover_gap) },
        { label: "Tahmini kira kaybı", value: formatTL(d.risk.est_rent_loss), strong: true },
      ]}
    />
  ) : null;
  const declStatus = !cur || cur.declared == null ? "Verilmedi" : `${cur.late ? "Geç" : "Zamanında"}${cur.submitted_at ? ` · ${formatDateTime(cur.submitted_at)}` : ""}${cur.version && cur.version > 1 ? ` · v${cur.version}` : ""}`;
  const canCase = can(user.role, "vaka.yonet");
  const openForMonth = d.cases.find((c) => c.month <= d.month && c.month_to >= d.month);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Mağazalar", href: "/magazalar" }, { label: `${h.brand ?? "Boş birim"} · ${h.unit_code}` }]}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {h.brand ?? "Boş birim"}
            {d.risk ? <RiskBadge probability={d.risk.probability} /> : null}
            {d.risk?.in_random_sample ? (
              <Badge tone="brand" icon={<Dices className="size-3.5" aria-hidden />}>
                Rastgele örneklem
              </Badge>
            ) : null}
          </span>
        }
        description={`${h.mall} · ${h.unit_code} · ${floorLabel(h.floor)} · ${formatNumber(h.net_m2)} m² net · ${LOCATION_LABELS[h.location_type] ?? h.location_type} · ${h.category ?? ""}`}
        meta={h.tenant ? <span className="text-[13px] text-ink-3">Kiracı: {h.tenant} · {formatTaxId(h.tax_no)}</span> : null}
        actions={
          canCase && d.risk ? (
            openForMonth ? (
              <Link href={`/vakalar/${openForMonth.id}`} className={buttonClass("secondary")}>
                <FolderOpen className="size-4" aria-hidden /> Vaka #{openForMonth.id} ({openForMonth.month === openForMonth.month_to ? formatMonth(openForMonth.month) : `${formatMonth(openForMonth.month)}–${formatMonth(openForMonth.month_to)}`})
              </Link>
            ) : (
              <form action={openCase}>
                <input type="hidden" name="unitId" value={unitId} />
                <input type="hidden" name="month" value={d.month} />
                <input type="hidden" name="origin" value={d.risk.probability >= 30 ? "risk_skoru" : d.risk.in_random_sample ? "rastgele_orneklem" : "manuel"} />
                <Button>{formatMonth(d.month)} için vaka aç</Button>
              </form>
            )
          ) : null
        }
      />

      <FilterBar>
        <ParamSelect name="ay" label="Ay" value={d.month} options={[...d.months].reverse().map((m) => ({ value: m, label: formatMonth(m) }))} />
      </FilterBar>

      <SectionNav
        items={[
          { id: "ciro", label: "Ciro ve belgeler" },
          { id: "bulgular", label: "Bulgular", count: d.findings.length },
          ...(d.periods.length ? [{ id: "donem-beyanlari", label: "Dönem beyanları", count: d.periods.length }] : []),
          { id: "aylik-ozet", label: "Aylık özet" },
        ]}
      />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card id="ciro">
            <CardHeader title="Aylık beyan, beklenen ciro ve belgeler" description="Son 18 ay" />
            <CardBody>
              <ForecastChart data={monthlyPoints} height={360} />
            </CardBody>
          </Card>
          <Card className="xl:hidden">
            <CardHeader title={formatMonth(d.month)} />
            <CardBody className="space-y-3 text-[13px]">
              <div>
                <p className="text-[12px] text-ink-3">Beyan (net, KDV hariç)</p>
                <p className="num mt-0.5 text-[24px] leading-none font-semibold text-ink">{formatTL(cur?.declared)}</p>
                {cur?.lower != null && cur.upper != null && cur.expected != null && cur.declared != null ? (
                  <RangeStrip lower={cur.lower} upper={cur.upper} expected={cur.expected} declared={cur.declared} />
                ) : null}
              </div>
              <Row label="Beklenen ciro" value={formatTL(cur?.expected)} explain={explainExpected} />
              <Row label="Beklenenden sapma" value={formatPercent(deviation, 1, true)} explain={explainDeviation} />
              <Row label="Aylık beyan" value={declStatus} />
              <p className="pt-1 text-[12px] text-ink-3">Belge kapsamı (gün)</p>
              <div className="-mt-2 grid grid-cols-3 gap-px overflow-hidden rounded-[6px] border border-line bg-line text-center">
                {[
                  { k: "Takvim", v: cur?.days },
                  { k: "Z raporu", v: cur?.z_days },
                  { k: "POS", v: cur?.pos_days },
                ].map((x) => (
                  <div key={x.k} className="bg-surface px-1 py-2">
                    <p className="num text-[15px] font-semibold text-ink">{x.v ?? "—"}</p>
                    <p className="text-[11px] text-ink-3">{x.k}</p>
                  </div>
                ))}
              </div>
              {d.risk ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-3">Risk puanı</span>
                    <RiskMeter value={d.risk.probability} />
                  </div>
                  <Row label="Tahmini ciro farkı" value={formatTL(d.risk.est_turnover_gap)} />
                  <Row label="Tahmini kira etkisi" value={formatTL(d.risk.est_rent_loss)} strong explain={explainLoss} />
                </div>
              ) : null}
            </CardBody>
          </Card>
          <Card id="bulgular">
            <CardHeader
              title="Bulgular"
              description={`${formatMonth(d.month)} ve önceki 5 ay`}
              actions={findingGroups.length ? <span className="text-[12px] text-ink-3">{findingGroups.length} kural · {d.findings.length} bulgu</span> : null}
            />
            {findingGroups.length === 0 ? (
              <EmptyState title="Bulgu yok" icon={<FileCheck2 className="size-6" aria-hidden />}>
                Beyan, belgeler ve tahmin aralığıyla tutarlı.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {findingGroups.map((g) => {
                  const rule = RULES.get(g.code);
                  const latest = g.items[0];
                  return (
                    <li key={g.code} className="px-4 py-3.5 sm:px-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <CertaintyBadge certainty={latest.certainty} />
                        <span className="text-[13px] font-semibold text-ink">
                          <span className="code font-medium text-ink-3">{g.code}</span> {rule?.name}
                        </span>
                        {g.items.every((f) => f.suppressed) ? <Badge>Bastırıldı</Badge> : null}
                      </div>
                      <p className="mt-1 text-[13px] text-ink-2">{latest.message}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1">
                        <span className="mr-1 text-[11.5px] text-ink-3">Görülen aylar</span>
                        {g.items.map((f) => (
                          <Link
                            key={f.id}
                            href={`?ay=${f.month}`}
                            title={f.suppressed ? `Bastırıldı: ${f.suppression_reason ?? ""}` : f.message}
                            className={`rounded-[4px] px-1.5 py-px text-[11.5px] leading-[16px] ring-1 ring-inset ${
                              f.month === d.month ? "bg-ink text-white ring-ink" : f.suppressed ? "text-ink-3 line-through ring-line" : "text-ink-2 ring-line-strong hover:bg-surface-2"
                            }`}
                          >
                            {formatMonth(f.month, true)}
                          </Link>
                        ))}
                      </div>
                      <p className="mt-1.5 text-[12px] text-ink-3">
                        Önerilen işlem: {rule?.action} · Veri: {rule?.dataSources}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
          {d.periods.length ? (
            <Card id="donem-beyanlari">
              <CardHeader title="Dönem beyanları" description="3 aylık ve yıllık beyan, aynı dönemin aylık beyanlarının toplamıyla" />
              <TableWrap>
                <Table className="[&_td]:px-3 [&_th]:px-3">
                  <THead>
                    <tr>
                      <TH>Dönem</TH>
                      <TH numeric>Dönem beyanı</TH>
                      <TH numeric className="hidden sm:table-cell">Aylıkların toplamı</TH>
                      <TH numeric>Fark</TH>
                      <TH className="hidden sm:table-cell">Verildi</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {d.periods.map((p) => {
                      const diff = p.monthly_sum ? p.net / p.monthly_sum - 1 : null;
                      const off = diff != null && Math.abs(diff) > 0.005;
                      return (
                        <TR key={p.id}>
                          <TD className="whitespace-nowrap">
                            {periodLabel(p.period_type, p.period_start)}
                            <span className="ml-1.5 text-[11.5px] text-ink-3">{PERIOD_LABELS[p.period_type]}</span>
                            {p.note ? <p className="text-[11.5px] text-ink-3">{p.note}</p> : null}
                          </TD>
                          <TD numeric className="font-medium">{formatTL(p.net)}</TD>
                          <TD numeric className="hidden sm:table-cell">
                            {formatTL(p.monthly_sum)}
                            <span className="ml-1 text-[11px] text-ink-3">{p.months} ay</span>
                          </TD>
                          <TD numeric className={off ? "font-semibold text-critical" : "text-ink-3"}>
                            {diff != null ? (
                              <>
                                {formatTL(p.net - (p.monthly_sum ?? 0))}
                                <span className="block text-[11.5px] sm:ml-1 sm:inline sm:text-[length:inherit]">({formatPercent(diff, 1, true)})</span>
                              </>
                            ) : (
                              "—"
                            )}
                          </TD>
                          <TD className="hidden whitespace-nowrap text-[12.5px] text-ink-3 sm:table-cell">
                            {formatDate(new Date(p.submitted_at))}
                            {p.is_late ? <span className="ml-1 text-warn">geç</span> : null}
                          </TD>
                        </TR>
                      );
                    })}
                  </tbody>
                </Table>
              </TableWrap>
            </Card>
          ) : null}
          <Card id="aylik-ozet">
            <CardHeader title="Aylık özet" />
            <TableWrap>
              <Table className="[&_td]:px-3 [&_th]:px-3">
                <THead>
                  <tr>
                    <TH>Ay</TH>
                    <TH numeric>Beyan</TH>
                    <TH numeric className="hidden sm:table-cell">Beklenen</TH>
                    <TH numeric>Sapma</TH>
                    <TH numeric className="hidden sm:table-cell">Z raporu</TH>
                    <TH numeric className="hidden sm:table-cell">POS kart</TH>
                    <TH numeric className="hidden md:table-cell">m² verimi</TH>
                    <TH numeric>Risk</TH>
                  </tr>
                </THead>
                <tbody>
                  {[...d.monthly].reverse().map((m) => {
                    const v = m.declared ? m.vat / m.declared : vatRatio;
                    const r = d.riskHistory.find((x) => x.month === m.month);
                    return (
                      <TR key={m.month} className={m.month === d.month ? "bg-brand-50/60" : undefined}>
                        <TD className="whitespace-nowrap">
                          <Link href={`?ay=${m.month}`} className="hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                            {formatMonth(m.month)}
                          </Link>
                        </TD>
                        <TD numeric className="font-medium">
                          {m.declared != null ? formatTL(m.declared) : <span className="text-critical">Verilmedi</span>}
                          {m.late ? <span className="ml-1 text-[11px] text-warn">geç</span> : null}
                        </TD>
                        <TD numeric className="hidden sm:table-cell">{formatTL(m.expected)}</TD>
                        <TD numeric>{m.expected && m.declared != null ? formatPercent(m.declared / m.expected - 1, 1, true) : "—"}</TD>
                        <TD numeric className="hidden sm:table-cell">{m.z_net != null ? formatTL(m.z_net) : "—"}</TD>
                        <TD numeric className="hidden sm:table-cell">{m.pos_card != null ? formatTL(m.pos_card / (1 + v)) : "—"}</TD>
                        <TD numeric className="hidden md:table-cell">{h.net_m2 && m.declared != null ? formatTL(m.declared / h.net_m2) : "—"}</TD>
                        <TD numeric>{r ? Math.round(r.probability) : "—"}</TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
          <p className="-mt-1 flex items-center gap-1.5 text-[12px] text-ink-3">
            <Info className="size-3.5" aria-hidden /> Tutarlar KDV hariç nettir. POS kart tahsilatı nakit satışları içermez; beyanın altında kalması olağandır.
          </p>
        </div>

        <div className="space-y-4">
          <Card className="hidden xl:block">
            <CardHeader title={formatMonth(d.month)} />
            <CardBody className="space-y-3 text-[13px]">
              <div>
                <p className="text-[12px] text-ink-3">Beyan (net, KDV hariç)</p>
                <p className="num mt-0.5 text-[24px] leading-none font-semibold text-ink">{formatTL(cur?.declared)}</p>
                {cur?.lower != null && cur.upper != null && cur.expected != null && cur.declared != null ? (
                  <RangeStrip lower={cur.lower} upper={cur.upper} expected={cur.expected} declared={cur.declared} />
                ) : null}
              </div>
              <Row label="Beklenen ciro" value={formatTL(cur?.expected)} explain={explainExpected} />
              <Row label="Beklenenden sapma" value={formatPercent(deviation, 1, true)} explain={explainDeviation} />
              <Row label="Aylık beyan" value={declStatus} />
              <p className="pt-1 text-[12px] text-ink-3">Belge kapsamı (gün)</p>
              <div className="-mt-2 grid grid-cols-3 gap-px overflow-hidden rounded-[6px] border border-line bg-line text-center">
                {[
                  { k: "Takvim", v: cur?.days },
                  { k: "Z raporu", v: cur?.z_days },
                  { k: "POS", v: cur?.pos_days },
                ].map((x) => (
                  <div key={x.k} className="bg-surface px-1 py-2">
                    <p className="num text-[15px] font-semibold text-ink">{x.v ?? "—"}</p>
                    <p className="text-[11px] text-ink-3">{x.k}</p>
                  </div>
                ))}
              </div>
              {d.risk ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-3">Risk puanı</span>
                    <RiskMeter value={d.risk.probability} />
                  </div>
                  <Row label="Tahmini ciro farkı" value={formatTL(d.risk.est_turnover_gap)} />
                  <Row label="Tahmini kira etkisi" value={formatTL(d.risk.est_rent_loss)} strong explain={explainLoss} />
                </div>
              ) : null}
            </CardBody>
          </Card>
          {cur?.weights ? (
            <Card>
              <CardHeader title="Tahmin bileşenleri" description={cur.cold_start ? "3 aydan kısa beyan geçmişi" : undefined} />
              <CardBody className="space-y-2.5 text-[13px]">
                <Component label="Emsal m² modeli" value={cur.peer} weight={cur.weights.peer} />
                <Component label="Ziyaretçi zinciri" hint="trafik × dönüşüm × sepet" value={cur.traffic} weight={cur.weights.traffic} />
                <Component label="Regresyon modeli" hint="ziyaretçi, AYD endeksi, TÜFE, takvim ve hava" value={cur.regression} weight={cur.weights.regression} />
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="Sözleşme" description={h.contract_no ?? "Sözleşme yok"} />
            {h.lease_id ? (
              <CardBody className="space-y-2.5 text-[13px]">
                <Row label="Süre" value={`${formatDate(h.start_date)} – ${formatDate(h.end_date)}`} />
                <Row label="Mutabakat" value={h.reconciliation === "yillik" ? "Yıllık (yıl sonu)" : "Aylık"} />
                <Row label="Asgari kira (aylık)" value={formatTL(term?.min_rent_monthly)} strong />
                <div>
                  <p className="text-ink-3">Ciro kirası kademeleri</p>
                  <ul className="mt-1 space-y-0.5">
                    {term?.tiers.map((t, i) => (
                      <li key={i} className="flex justify-between">
                        <span className="text-ink-2">{t.from === 0 ? "İlk tutar" : `${formatTL(t.from)} üzeri`}</span>
                        <span className="num font-medium">{formatPercent(t.rate)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {term ? (
                  <Row
                    label="Ciro kirası eşiği"
                    value={formatTL(breakpoint(term.min_rent_monthly, term.tiers))}
                    explain={
                      <HowCalc
                        topic="esik_ciro"
                        rows={[
                          { label: "Asgari kira (aylık)", value: formatTL(term.min_rent_monthly) },
                          ...term.tiers.map((tier) => ({ label: `≥ ${formatTL(tier.from)}`, value: formatPercent(tier.rate, 1) })),
                          { label: "Eşik ciro", value: formatTL(breakpoint(term.min_rent_monthly, term.tiers)), strong: true },
                        ]}
                      />
                    }
                  />
                ) : null}
                <Row label="Belge protokolü (Z/POS)" value={h.document_protocol ? "Var" : "Yok"} />
                <Row label="Aylık beyan süresi" value={`İzleyen ayın ${h.declaration_due_day ?? 10}. günü`} />
                <Link href={`/sozlesmeler/${h.lease_id}`} className="inline-block pt-1 text-[13px] font-medium text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
                  Sözleşme ayrıntısı
                </Link>
              </CardBody>
            ) : null}
          </Card>
          {d.cases.length ? (
            <Card>
              <CardHeader title="Vakalar" />
              <ul className="divide-y divide-line text-[13px]">
                {d.cases.map((c) => (
                  <li key={c.id} className="px-5 py-3">
                    <Link href={`/vakalar/${c.id}`} className="font-medium text-ink hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                      {formatMonth(c.month)} · {CASE_STATUS_LABELS[c.status as CaseStatus]}
                    </Link>
                    {c.decision ? (
                      <p className="text-[12px] text-ink-3">
                        {CASE_DECISION_LABELS[c.decision as CaseDecision]}
                        {c.additional_rent ? ` · ek kira ${formatTL(c.additional_rent)}` : ""}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {d.closures.length ? (
            <Callout tone="info" title="Kayıtlı kapanış / bastırma">
              {d.closures.map((c, i) => (
                <p key={i}>
                  {CLOSURE_REASON_LABELS[c.reason] ?? c.reason}: {formatDate(c.start_date)} – {formatDate(c.end_date)}
                  {c.note ? ` (${c.note})` : ""}
                </p>
              ))}
            </Callout>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Row({ label, value, strong, explain }: { label: string; value: string; strong?: boolean; explain?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="flex items-center gap-1 text-ink-3">
        {tx(label)}
        {explain}
      </span>
      <span className={`num text-right ${strong ? "font-semibold text-ink" : "text-ink-2"}`}>{value}</span>
    </div>
  );
}

function Component({ label, hint, value, weight }: { label: string; hint?: string; value: number | null; weight: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-ink-2">
          {label}
          {hint ? <span className="block text-[11.5px] text-ink-3">{hint}</span> : null}
        </span>
        <span className="num font-medium">{value != null ? formatTL(value) : "—"}</span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <div className="h-1.5 flex-1 rounded-full bg-[#eff2f5]">
          <div className="h-full rounded-full bg-ink" style={{ width: `${Math.round(weight * 100)}%` }} />
        </div>
        <span className="num w-10 text-right text-[12px] text-ink-3">{formatPercent(weight, 0)}</span>
      </div>
    </div>
  );
}

/** Beyanın %90 tahmin aralığındaki yeri: bant, beklenen değer (kesikli) ve beyan (siyah işaret).
 * Rakamlar eksenin uçlarına değil, gösterdikleri noktanın altına yazılır. */
function RangeStrip({ lower, upper, expected, declared }: { lower: number; upper: number; expected: number; declared: number }) {
  const lo = Math.min(lower, declared);
  const hi = Math.max(upper, declared);
  const pad = (hi - lo) * 0.12 || 1;
  const min = lo - pad;
  const span = hi + pad - min;
  const pos = (v: number) => ((v - min) / span) * 100;
  const pct = (v: number) => `${pos(v)}%`;
  // Etiket kenara yakınsa taşmasın diye o yana yaslanır.
  const anchor = (p: number) => (p < 14 ? "" : p > 86 ? "-translate-x-full" : "-translate-x-1/2");
  const state = declared < lower ? "altında" : declared > upper ? "üstünde" : "içinde";
  const narrow = pos(upper) - pos(lower) < 26;
  return (
    <div className="mt-3">
      <div className="relative h-4 text-[11.5px]">
        <span className={`num absolute top-0 font-semibold whitespace-nowrap text-ink ${anchor(pos(declared))}`} style={{ left: pct(declared) }}>
          {formatTLCompact(declared)}
        </span>
      </div>
      <div className="relative h-5" role="img" aria-label={`Beyan tahmin aralığının ${state}`}>
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line-strong" />
        <div className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-[2px]" style={{ left: pct(lower), width: `calc(${pct(upper)} - ${pct(lower)})`, background: BAND }} />
        <div className="absolute top-0.5 bottom-0.5 border-l-[1.5px] border-dashed border-brand-500" style={{ left: pct(expected) }} />
        <div className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-ink ring-2 ring-surface" style={{ left: pct(declared) }} />
      </div>
      <div className="relative h-4 text-[11.5px] text-ink-3">
        {narrow ? (
          <span className={`num absolute top-0 whitespace-nowrap ${anchor(pos((lower + upper) / 2))}`} style={{ left: pct((lower + upper) / 2) }}>
            {formatTLCompact(lower)} – {formatTLCompact(upper)}
          </span>
        ) : (
          <>
            <span className={`num absolute top-0 whitespace-nowrap ${anchor(pos(lower))}`} style={{ left: pct(lower) }}>
              {formatTLCompact(lower)}
            </span>
            <span className={`num absolute top-0 whitespace-nowrap ${anchor(pos(upper))}`} style={{ left: pct(upper) }}>
              {formatTLCompact(upper)}
            </span>
          </>
        )}
      </div>
      <p className="mt-1.5 text-[11.5px] text-ink-3">
        <span className={state === "altında" ? "font-medium text-critical" : "font-medium text-ink-2"}>Beyan %90 aralığın {state}.</span> Kesikli çizgi beklenen
        ciro ({formatTLCompact(expected)}).
      </p>
    </div>
  );
}
