import Link from "next/link";
import { notFound } from "next/navigation";
import { Dices, FileCheck2, FolderOpen, Info } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getUnitDetail } from "@/server/queries/units";
import { openCase } from "@/server/actions/cases";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { param, toId, type SearchParams } from "@/lib/utils";
import { breakpoint } from "@/domain/rent";
import { CASE_DECISION_LABELS, CASE_STATUS_LABELS, CLOSURE_REASON_LABELS, LOCATION_LABELS, floorLabel, type CaseDecision, type CaseStatus } from "@/domain/labels";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, CertaintyBadge, RiskBadge } from "@/components/ui/badge";
import { RiskMeter } from "@/components/ui/meter";
import { Segmented } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Callout, EmptyState } from "@/components/ui/callout";
import { ForecastChart, type ForecastPoint } from "@/components/charts/forecast-chart";
import { BAND } from "@/components/charts/theme";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";

export const metadata = { title: "Mağaza" };

const RULES = new Map(RULE_CATALOG.map((r) => [r.code, r]));
const MS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const DOW = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

export default async function UnitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const user = await requirePermission("magaza.gor");
  const { id } = await params;
  const sp = await searchParams;
  const unitId = toId(id);
  if (!unitId) notFound();
  const d = await getUnitDetail(user, unitId, param(sp, "ay"));
  if (!d) notFound();
  const view = param(sp, "gorunum") === "gunluk" ? "gunluk" : "aylik";
  const h = d.header;
  const cur = d.monthly.find((m) => m.month === d.month);
  const vatRatio = cur && cur.declared > 0 ? cur.vat / cur.declared : 0.1;
  const term = [...d.terms].reverse().find((t) => t.valid_from <= d.month) ?? d.terms.at(-1);

  const monthlyPoints: ForecastPoint[] = d.monthly.map((m) => {
    const v = m.declared > 0 ? m.vat / m.declared : vatRatio;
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
  const dailyPoints: ForecastPoint[] = d.daily.map((x) => {
    const dow = (new Date(`${x.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    return {
      x: x.date.slice(8, 10),
      xLabel: `${formatDate(x.date)} ${DOW[dow]}`,
      declared: x.net,
      expected: x.expected,
      band: x.lower != null && x.upper != null ? [x.lower, x.upper] : null,
      z: x.z_net,
      pos: x.pos_card != null ? x.pos_card / (1 + vatRatio) : null,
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
  const deviation = cur?.expected ? cur.declared / cur.expected - 1 : null;
  const canCase = can(user.role, "vaka.yonet");
  const openForMonth = d.cases.find((c) => c.month === d.month);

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
        meta={h.tenant ? <span className="text-[13px] text-ink-3">Kiracı: {h.tenant} · VKN {h.tax_no}</span> : null}
        actions={
          canCase && d.risk ? (
            openForMonth ? (
              <Link href={`/vakalar/${openForMonth.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm font-medium hover:bg-surface-2">
                <FolderOpen className="size-4" aria-hidden /> {formatMonth(d.month)} vakası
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
        <Segmented
          active={view}
          items={[
            { key: "aylik", label: "Son 18 ay", href: `?ay=${d.month}` },
            { key: "gunluk", label: "Günlük", href: `?ay=${d.month}&gorunum=gunluk` },
          ]}
        />
      </FilterBar>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader
              title={view === "gunluk" ? `${formatMonth(d.month)} günlük beyan ve tahmin` : "Aylık beyan, beklenen ciro ve belgeler"}
              description="Beyan, tahmin aralığının altında kalırsa ya da Z raporu / banka POS beyanın üstüne çıkarsa bulgu oluşur."
            />
            <CardBody>
              <ForecastChart data={view === "gunluk" ? dailyPoints : monthlyPoints} height={360} />
            </CardBody>
          </Card>
          <Card className="xl:hidden">
            <CardHeader title={formatMonth(d.month)} description="Beyan, beklenen ciro ve belge kapsamı" />
            <CardBody className="space-y-3 text-[13px]">
              <div>
                <p className="text-[12px] text-ink-3">Beyan (net, KDV hariç)</p>
                <p className="num mt-0.5 font-display text-[24px] leading-none font-semibold tracking-[-0.02em] text-ink">{formatTL(cur?.declared)}</p>
                {cur?.lower != null && cur.upper != null && cur.expected != null ? (
                  <RangeStrip lower={cur.lower} upper={cur.upper} expected={cur.expected} declared={cur.declared} />
                ) : null}
              </div>
              <Row label="Beklenen ciro" value={formatTL(cur?.expected)} />
              <Row label="Beklenenden sapma" value={formatPercent(deviation, 1, true)} />
              <p className="pt-1 text-[12px] text-ink-3">Gün sayısı</p>
              <div className="-mt-2 grid grid-cols-4 gap-px overflow-hidden rounded-[6px] border border-line bg-line text-center">
                {[
                  { k: "Beyan", v: cur?.days },
                  { k: "Z raporu", v: cur?.z_days },
                  { k: "POS", v: cur?.pos_days },
                  { k: "Geç", v: cur?.late, warn: (cur?.late ?? 0) > 0 },
                ].map((x) => (
                  <div key={x.k} className="bg-surface px-1 py-2">
                    <p className={`num text-[15px] font-semibold ${x.warn ? "text-warn" : "text-ink"}`}>{x.v ?? "—"}</p>
                    <p className="text-[11px] text-ink-3">{x.k}</p>
                  </div>
                ))}
              </div>
              {d.risk ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-3">Bulgu olasılığı</span>
                    <RiskMeter value={d.risk.probability} />
                  </div>
                  <Row label="Tahmini ciro farkı" value={formatTL(d.risk.est_turnover_gap)} />
                  <Row label="Tahmini kira kaybı" value={formatTL(d.risk.est_rent_loss)} strong />
                </div>
              ) : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Bulgular"
              description={`${formatMonth(d.month)} ve önceki 5 ay · aynı kural tek satırda, aylarıyla`}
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
          <Card>
            <CardHeader title="Aylık özet" description="Beyan ile belgeler: Z raporu net toplamı ve banka POS kart tahsilatının KDV hariç karşılığı" />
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
                    const v = m.declared > 0 ? m.vat / m.declared : vatRatio;
                    const r = d.riskHistory.find((x) => x.month === m.month);
                    return (
                      <TR key={m.month} className={m.month === d.month ? "bg-brand-50/60" : undefined}>
                        <TD className="whitespace-nowrap">
                          <Link href={`?ay=${m.month}`} className="hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                            {formatMonth(m.month)}
                          </Link>
                        </TD>
                        <TD numeric className="font-medium">{formatTL(m.declared)}</TD>
                        <TD numeric className="hidden sm:table-cell">{formatTL(m.expected)}</TD>
                        <TD numeric>{m.expected ? formatPercent(m.declared / m.expected - 1, 1, true) : "—"}</TD>
                        <TD numeric className="hidden sm:table-cell">{m.z_net != null ? formatTL(m.z_net) : "—"}</TD>
                        <TD numeric className="hidden sm:table-cell">{m.pos_card != null ? formatTL(m.pos_card / (1 + v)) : "—"}</TD>
                        <TD numeric className="hidden md:table-cell">{h.net_m2 ? formatTL(m.declared / h.net_m2) : "—"}</TD>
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
            <CardHeader title={formatMonth(d.month)} description="Beyan, beklenen ciro ve belge kapsamı" />
            <CardBody className="space-y-3 text-[13px]">
              <div>
                <p className="text-[12px] text-ink-3">Beyan (net, KDV hariç)</p>
                <p className="num mt-0.5 font-display text-[24px] leading-none font-semibold tracking-[-0.02em] text-ink">{formatTL(cur?.declared)}</p>
                {cur?.lower != null && cur.upper != null && cur.expected != null ? (
                  <RangeStrip lower={cur.lower} upper={cur.upper} expected={cur.expected} declared={cur.declared} />
                ) : null}
              </div>
              <Row label="Beklenen ciro" value={formatTL(cur?.expected)} />
              <Row label="Beklenenden sapma" value={formatPercent(deviation, 1, true)} />
              <p className="pt-1 text-[12px] text-ink-3">Gün sayısı</p>
              <div className="-mt-2 grid grid-cols-4 gap-px overflow-hidden rounded-[6px] border border-line bg-line text-center">
                {[
                  { k: "Beyan", v: cur?.days },
                  { k: "Z raporu", v: cur?.z_days },
                  { k: "POS", v: cur?.pos_days },
                  { k: "Geç", v: cur?.late, warn: (cur?.late ?? 0) > 0 },
                ].map((x) => (
                  <div key={x.k} className="bg-surface px-1 py-2">
                    <p className={`num text-[15px] font-semibold ${x.warn ? "text-warn" : "text-ink"}`}>{x.v ?? "—"}</p>
                    <p className="text-[11px] text-ink-3">{x.k}</p>
                  </div>
                ))}
              </div>
              {d.risk ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-3">Bulgu olasılığı</span>
                    <RiskMeter value={d.risk.probability} />
                  </div>
                  <Row label="Tahmini ciro farkı" value={formatTL(d.risk.est_turnover_gap)} />
                  <Row label="Tahmini kira kaybı" value={formatTL(d.risk.est_rent_loss)} strong />
                </div>
              ) : null}
            </CardBody>
          </Card>
          {cur?.weights ? (
            <Card>
              <CardHeader title="Tahmin bileşenleri" description={cur.cold_start ? "Soğuk başlangıç: 90 günden kısa geçmiş" : "Ağırlıklar geriye dönük hata (MAE) ile belirlenir"} />
              <CardBody className="space-y-2.5 text-[13px]">
                <Component label="Emsal m² modeli" value={cur.peer} weight={cur.weights.peer} />
                <Component label="Ziyaretçi zinciri" hint="trafik × dönüşüm × sepet" value={cur.traffic} weight={cur.weights.traffic} />
                <Component label="Log-log regresyon" value={cur.regression} weight={cur.weights.regression} />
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
                {term ? <Row label="Ciro kirası eşiği" value={formatTL(breakpoint(term.min_rent_monthly, term.tiers))} /> : null}
                <Row label="Belge protokolü (Z/POS)" value={h.document_protocol ? "Var" : "Yok"} />
                <Row label="Beyan saati" value={`Ertesi gün ${String(h.reporting_deadline_hour).padStart(2, "0")}:00`} />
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

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-ink-3">{label}</span>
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
        <div className="h-1.5 flex-1 rounded-full bg-[#eef0f2]">
          <div className="h-full rounded-full bg-ink" style={{ width: `${Math.round(weight * 100)}%` }} />
        </div>
        <span className="num w-10 text-right text-[12px] text-ink-3">{formatPercent(weight, 0)}</span>
      </div>
    </div>
  );
}

/** Beyanın %90 tahmin aralığındaki yeri: bant, beklenen değer (kesikli) ve beyan (siyah işaret). */
function RangeStrip({ lower, upper, expected, declared }: { lower: number; upper: number; expected: number; declared: number }) {
  const lo = Math.min(lower, declared);
  const hi = Math.max(upper, declared);
  const pad = (hi - lo) * 0.12 || 1;
  const min = lo - pad;
  const span = hi + pad - min;
  const pct = (v: number) => `${((v - min) / span) * 100}%`;
  const state = declared < lower ? "altında" : declared > upper ? "üstünde" : "içinde";
  return (
    <div className="mt-3">
      <div className="relative h-5" role="img" aria-label={`Beyan tahmin aralığının ${state}`}>
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line-strong" />
        <div className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-[2px]" style={{ left: pct(lower), width: `calc(${pct(upper)} - ${pct(lower)})`, background: BAND }} />
        <div className="absolute top-0.5 bottom-0.5 border-l-[1.5px] border-dashed border-[#2b5fd9]" style={{ left: pct(expected) }} />
        <div className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-ink ring-2 ring-surface" style={{ left: pct(declared) }} />
      </div>
      <div className="mt-1 flex items-baseline justify-between text-[11.5px] text-ink-3">
        <span className="num">{formatTLCompact(lower)}</span>
        <span className={state === "altında" ? "font-medium text-critical" : state === "üstünde" ? "font-medium text-ink-2" : "text-ink-2"}>
          Beyan %90 aralığın {state}
        </span>
        <span className="num">{formatTLCompact(upper)}</span>
      </div>
    </div>
  );
}
