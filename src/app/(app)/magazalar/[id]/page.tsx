import Link from "next/link";
import { notFound } from "next/navigation";
import { Dices, FileCheck2, FolderOpen, Info } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getUnitDetail } from "@/server/queries/units";
import { openCase } from "@/server/actions/cases";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL } from "@/lib/format";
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
  const monthFindings = d.findings.filter((f) => f.month === d.month);
  const olderFindings = d.findings.filter((f) => f.month !== d.month);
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

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader
            title={view === "gunluk" ? `${formatMonth(d.month)} günlük beyan ve tahmin` : "Aylık beyan, beklenen ciro ve belgeler"}
            description="Beyan, tahmin aralığının altında kalırsa ya da Z raporu / banka POS beyanın üstüne çıkarsa bulgu oluşur."
          />
          <CardBody>
            <ForecastChart data={view === "gunluk" ? dailyPoints : monthlyPoints} height={400} />
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title={formatMonth(d.month)} />
            <CardBody className="space-y-3 text-[13px]">
              <Row label="Beyan (net, KDV hariç)" value={formatTL(cur?.declared)} strong />
              <Row label="Beklenen ciro" value={formatTL(cur?.expected)} />
              <Row label="%90 tahmin aralığı" value={cur?.lower != null ? `${formatTL(cur.lower)} – ${formatTL(cur.upper)}` : "—"} />
              <Row label="Beklenenden sapma" value={formatPercent(deviation, 1, true)} />
              <Row label="Beyan edilen gün" value={cur ? `${cur.days} gün` : "—"} />
              <Row label="Z raporu gelen gün" value={cur ? `${cur.z_days} gün` : "—"} />
              <Row label="Banka POS gelen gün" value={cur ? `${cur.pos_days} gün` : "—"} />
              <Row label="Geç beyan" value={cur ? `${cur.late} gün` : "—"} />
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
                <Component label="Ziyaretçi zinciri (trafik × dönüşüm × sepet)" value={cur.traffic} weight={cur.weights.traffic} />
                <Component label="Log-log regresyon" value={cur.regression} weight={cur.weights.regression} />
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Bulgular" description={`${formatMonth(d.month)} ve önceki 5 ay`} />
          {d.findings.length === 0 ? (
            <EmptyState title="Bulgu yok" icon={<FileCheck2 className="size-6" aria-hidden />}>
              Beyan, belgeler ve tahmin aralığıyla tutarlı.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {[...monthFindings, ...olderFindings].map((f) => (
                <li key={f.id} className={`px-5 py-3.5 ${f.suppressed ? "opacity-60" : ""}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <CertaintyBadge certainty={f.certainty} />
                    <span className="text-[13px] font-semibold text-ink">
                      {f.rule_code} · {RULES.get(f.rule_code)?.name}
                    </span>
                    <span className="text-[12px] text-ink-3">{formatMonth(f.month)}</span>
                    {f.suppressed ? <Badge>Bastırıldı: {f.suppression_reason}</Badge> : null}
                  </div>
                  <p className="mt-1 text-[13px] text-ink-2">{f.message}</p>
                  <p className="mt-0.5 text-[12px] text-ink-3">
                    Önerilen işlem: {RULES.get(f.rule_code)?.action} · Veri: {RULES.get(f.rule_code)?.dataSources}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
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

      <Card className="mt-4">
        <CardHeader title="Aylık özet" description="Belgeyle karşılaştırma: Z raporu net toplamı ve banka POS kart tahsilatı (KDV hariç karşılığı)" />
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>Ay</TH>
                <TH numeric>Beyan</TH>
                <TH numeric>Beklenen</TH>
                <TH numeric>Sapma</TH>
                <TH numeric>Z raporu net</TH>
                <TH numeric>POS kart (KDV hariç)</TH>
                <TH numeric>m² verimi</TH>
                <TH numeric>Risk</TH>
              </tr>
            </THead>
            <tbody>
              {[...d.monthly].reverse().map((m) => {
                const v = m.declared > 0 ? m.vat / m.declared : vatRatio;
                const r = d.riskHistory.find((x) => x.month === m.month);
                return (
                  <TR key={m.month} className={m.month === d.month ? "bg-brand-50/60" : undefined}>
                    <TD>
                      <Link href={`?ay=${m.month}`} className="hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                        {formatMonth(m.month)}
                      </Link>
                    </TD>
                    <TD numeric className="font-medium">{formatTL(m.declared)}</TD>
                    <TD numeric>{formatTL(m.expected)}</TD>
                    <TD numeric>{m.expected ? formatPercent(m.declared / m.expected - 1, 1, true) : "—"}</TD>
                    <TD numeric>{m.z_net != null ? formatTL(m.z_net) : "—"}</TD>
                    <TD numeric>{m.pos_card != null ? formatTL(m.pos_card / (1 + v)) : "—"}</TD>
                    <TD numeric>{h.net_m2 ? formatTL(m.declared / h.net_m2) : "—"}</TD>
                    <TD numeric>{r ? Math.round(r.probability) : "—"}</TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>
        </TableWrap>
      </Card>
      <p className="mt-3 flex items-center gap-1.5 text-[12px] text-ink-3">
        <Info className="size-3.5" aria-hidden /> Tutarlar KDV hariç nettir. POS kart tahsilatı nakit satışları içermez; beyanın altında kalması olağandır.
      </p>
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

function Component({ label, value, weight }: { label: string; value: number | null; weight: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-ink-2">{label}</span>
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
