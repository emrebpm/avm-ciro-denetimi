import Link from "next/link";
import type { PortfolioFacts, StoreLine } from "@/domain/wizard/facts";
import { buildPlan, dataQuality } from "@/domain/wizard/facts";
import { explainSignal, flaggedStores } from "@/domain/wizard/narrative";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTLCompact } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Callout, EmptyState } from "@/components/ui/callout";
import { Segmented } from "@/components/ui/tabs";
import { RiskMeter } from "@/components/ui/meter";
import { BarList } from "@/components/charts/bar-list";
import { GradeBadge, ScoreBar } from "@/components/domain/scorecard";
import { DecisionBadge, DownloadLink, DraftButton, StoreCell, stepHref, tl } from "./ortak";

const qTone = (v: number) => (v >= 0.85 ? "good" : v >= 0.6 ? "warn" : v >= 0.35 ? "serious" : "critical");

/** Kapsam ve veri kontrolü: denetime hazırlık puanı ve eksikler. */
export async function VeriStep({ f, canDraft }: { f: PortfolioFacts; canDraft: boolean }) {
  const t = await getT();
  const q = dataQuality(f);
  const missing = f.stores.filter((s) => s.missing > 0 || s.late > 0).sort((a, b) => b.missing - a.missing || b.late - a.late).slice(0, 12);
  const byUnit = new Map(f.stores.map((s) => [s.unitId, s]));
  const c = f.contracts;
  return (
    <div className="space-y-4">
      <StatGrid cols={5}>
        <Stat label="Denetime hazırlık" value={`${q.score} / 100`} hint={t(q.score >= 80 ? "Bulgular güvenilir" : q.score >= 60 ? "Eksikler giderilmeli" : "Veri yetersiz")} tone={q.score < 60 ? "alarm" : undefined} />
        <Stat label="Beyan alımı" value={`${f.kpi.declared} / ${f.kpi.expected}`} hint={formatMonth(f.month)} />
        <Stat label="Zamanında beyan" value={formatPercent(f.kpi.onTimeShare, 0)} />
        <Stat label="Belge kapsamı" value={formatPercent(f.kpi.evidenceShare, 0)} hint={t("Z raporu ya da POS ile")} />
        <Stat label="Açık belge talebi" value={String(f.docRequests.open)} hint={f.docRequests.overdue ? t("{n} tanesinin süresi geçti", { n: f.docRequests.overdue }) : undefined} />
      </StatGrid>

      <Card>
        <CardHeader title="Veri kalitesi" description="Ağırlıklı puan; düşük alanlarda bulguların kesinliği sınırlıdır" />
        <TableWrap label="Veri kalitesi">
          <Table>
            <THead>
              <tr>
                <TH>Alan</TH>
                <TH>Puan</TH>
                <TH numeric>Ağırlık</TH>
                <TH>Açıklama</TH>
              </tr>
            </THead>
            <tbody>
              {q.parts.map((p) => (
                <TR key={p.key}>
                  <TD className="font-medium whitespace-nowrap">{t(p.label)}</TD>
                  <TD>
                    <ScoreBar score={p.score * 100} tone={qTone(p.score)} />
                  </TD>
                  <TD numeric>{formatPercent(p.weight, 0)}</TD>
                  <TD className="text-ink-2">{p.detail}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Z raporu gelmeyen mağazalar" description={`${formatMonth(f.month)} · belge protokolü olan`} />
          {f.zMissing.length ? (
            <TableWrap label="Z raporu gelmeyen mağazalar">
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH className="leading-tight whitespace-normal">POS kaydı</TH>
                    <TH>Beyan</TH>
                    <TH />
                  </tr>
                </THead>
                <tbody>
                  {f.zMissing.map((z) => {
                    const s = byUnit.get(z.unit_id);
                    return (
                      <TR key={z.unit_id}>
                        <TD className="max-w-0 min-w-28">{s ? <StoreCell s={s} /> : `${z.brand} · ${z.code}`}</TD>
                        <TD>{t(z.has_pos ? "Var" : "Yok")}</TD>
                        <TD>{t(z.declared ? "Verildi" : "Yok")}</TD>
                        <TD className="text-right">{canDraft && s ? <DraftButton kind="belge_talebi" leaseId={s.leaseId} label="Belge talebi" variant="secondary" size="sm" /> : null}</TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          ) : (
            <EmptyState title="Tüm protokollü mağazalardan Z raporu geliyor" />
          )}
        </Card>
        <Card>
          <CardHeader title="Geç ve verilmeyen beyanlar" description="Son 12 ay" actions={<Link href="/beyanlar" className="text-[13px] font-medium text-brand-500 hover:underline">{t("Beyan takibi")}</Link>} />
          {missing.length ? (
            <TableWrap label="Geç ve verilmeyen beyanlar">
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH numeric>Verilmeyen</TH>
                    <TH numeric>Geç</TH>
                  </tr>
                </THead>
                <tbody>
                  {missing.map((s) => (
                    <TR key={s.leaseId}>
                      <TD className="max-w-0 min-w-36">
                        <StoreCell s={s} />
                      </TD>
                      <TD numeric className={s.missing ? "font-semibold text-critical" : undefined}>
                        {s.missing}
                      </TD>
                      <TD numeric>{s.late}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          ) : (
            <EmptyState title="Geç ya da verilmeyen beyan yok" />
          )}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Sözleşme maddeleri" description={t("{n} sözleşme", { n: c.total })} actions={<Link href="/sozlesmeler" className="text-[13px] font-medium text-brand-500 hover:underline">{t("Sözleşmeler")}</Link>} />
          <CardBody>
            <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[13px]">
              <dt className="text-ink-2">{t("Geç beyan cezası maddesi olmayan")}</dt>
              <dd className="num text-right font-semibold">{c.noPenalty}</dd>
              <dt className="text-ink-2">{t("Z / POS belge protokolü olmayan")}</dt>
              <dd className="num text-right font-semibold">{c.noProtocol}</dd>
              <dt className="text-ink-2">{t("Kayıt inceleme hakkı olmayan")}</dt>
              <dd className="num text-right font-semibold">{c.noRecordsAccess}</dd>
              <dt className="text-ink-2">{t("6 ay içinde bitecek")}</dt>
              <dd className="num text-right font-semibold">{c.expiring6}</dd>
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Dış veri" actions={<Link href="/veri-kaynaklari" className="text-[13px] font-medium text-brand-500 hover:underline">{t("Veri kaynakları")}</Link>} />
          <CardBody>
            <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[13px]">
              <dt className="text-ink-2">{t("Ziyaretçi sayacı son veri")}</dt>
              <dd className="num text-right font-semibold">{f.external.lastFootfall ? formatDate(f.external.lastFootfall) : "—"}</dd>
              <dt className="text-ink-2">{t("Endeks ve dış seri son dönem")}</dt>
              <dd className="num text-right font-semibold">{f.external.lastIndex ? formatMonth(f.external.lastIndex) : "—"}</dd>
              <dt className="text-ink-2">{t("Açık hukuki dosya")}</dt>
              <dd className="num text-right font-semibold">{f.legalOpen}</dd>
            </dl>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

const FILTERS = [
  { key: "tum", label: "İşaretli tümü" },
  { key: "kesin", label: "Kesin bulgu" },
  { key: "yuksek", label: "Uyum riski ≥ 60" },
  { key: "ayrilma", label: "Ayrılma riski" },
  { key: "odeme", label: "Vadesi geçen" },
] as const;

function filterStores(f: PortfolioFacts, key: string): StoreLine[] {
  switch (key) {
    case "kesin":
      return f.stores.filter((s) => s.certain);
    case "yuksek":
      return f.stores.filter((s) => s.risk >= 60);
    case "ayrilma":
      return [...f.stores].filter((s) => s.churn >= 30).sort((a, b) => b.churn - a.churn);
    case "odeme":
      return [...f.stores].filter((s) => s.overdue > 0).sort((a, b) => b.overdue - a.overdue);
    default:
      return flaggedStores(f);
  }
}

/** Hızlı analiz: tüm kontrollerin sonucu tek tabloda, sade dille nedenleriyle. */
export async function AnalizStep({ f, filter }: { f: PortfolioFacts; filter: string }) {
  const t = await getT();
  const key = FILTERS.some((x) => x.key === filter) ? filter : "tum";
  const list = filterStores(f, key);
  const signals = f.stores.reduce((a, s) => a + s.signals.length, 0);
  const src = [...f.bySource].filter((x) => x.stores > 0).sort((a, b) => b.stores - a.stores);
  return (
    <div className="space-y-4">
      <Callout title={t("{n} mağazada {k} kontrol sonucu tarandı", { n: f.totals.leases, k: signals })}>
        {t("Kural, istatistik, mutabakat, ödeme, hukuk, omnikanal ve saha kontrolleri karnede tek skorda birleşir. Son analiz ayı {m}.", { m: f.riskMonth ? formatMonth(f.riskMonth) : "—" })}
      </Callout>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="min-w-0">
          <CardHeader title="Risk sırası" description={t("{n} mağaza", { n: list.length })} actions={<div className="max-w-[calc(100vw-4rem)] overflow-x-auto sm:max-w-none [&_a]:whitespace-nowrap"><Segmented items={FILTERS.map((x) => ({ key: x.key, label: x.label, href: stepHref("analiz", { filtre: x.key === "tum" ? null : x.key }) }))} active={key} /></div>} />
          {list.length ? (
            <TableWrap label="Risk sırası">
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>Karne</TH>
                    <TH>Uyum riski</TH>
                    <TH numeric>Kira etkisi</TH>
                    <TH>Neden</TH>
                    <TH>Karar önerisi</TH>
                  </tr>
                </THead>
                <tbody>
                  {list.slice(0, 40).map((s) => {
                    const why = s.signals[0] ? explainSignal(s.signals[0]) : s.reason;
                    return (
                      <TR key={s.leaseId}>
                        <TD className="max-w-0 min-w-40">
                          <StoreCell s={s} />
                        </TD>
                        <TD>
                          <span className="flex items-center gap-1.5">
                            <GradeBadge grade={s.grade} />
                            <span className="num text-[12px] text-ink-3">{s.score}</span>
                          </span>
                        </TD>
                        <TD>
                          <RiskMeter value={s.risk} />
                        </TD>
                        <TD numeric>{s.rentEffect > 0 ? tl(s.rentEffect) : key === "odeme" ? tl(s.overdue) : "—"}</TD>
                        <TD className="max-w-0 min-w-56">
                          <span className="line-clamp-2 text-[12.5px] text-ink-2" title={why}>
                            {s.signals[0] ? <span className="code mr-1 text-ink">{s.signals[0].code}</span> : null}
                            {why}
                          </span>
                        </TD>
                        <TD>
                          <DecisionBadge s={s} />
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          ) : (
            <EmptyState title="Bu süzgece uyan mağaza yok" />
          )}
        </Card>
        <div className="grid gap-4 md:grid-cols-3 2xl:grid-cols-1 2xl:content-start">
          <Card>
            <CardHeader title="Karne notları" />
            <CardBody>
              <BarList dense items={(["A", "B", "C", "D", "E"] as const).map((g) => ({ label: <span className="flex items-center gap-1.5"><GradeBadge grade={g} /></span>, value: f.grades[g] }))} format={(v) => formatNumber(v)} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Kontrol kaynakları" description="İşaretli mağaza" />
            <CardBody>
              <BarList dense items={src.map((x) => ({ label: t(x.label), value: x.stores, aside: x.rentEffect > 0 ? <span className="text-[11px] text-ink-3" title={tl(x.rentEffect)}>{formatTLCompact(x.rentEffect)}</span> : null }))} format={(v) => formatNumber(v)} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Kategoriler" description="Ort. karne puanı" />
            <CardBody>
              <BarList dense items={[...f.byCategory].sort((a, b) => a.avgScore - b.avgScore).map((c) => ({ label: c.category, value: c.avgScore, aside: c.flagged ? <span className="text-[11px] text-ink-3">{c.flagged}</span> : null }))} format={(v) => formatNumber(v)} asideLabel={t("İşaretli")} />
            </CardBody>
          </Card>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <DownloadLink href="/api/sihirbaz/calisma.xlsx" label="Çalışma kâğıdı (Excel)" />
        <DownloadLink href="/sihirbaz/rapor" label="Denetim raporu (PDF)" />
      </div>
    </div>
  );
}

/** Risk bazlı denetim planı önerisi (adam-gün, çeyrek). */
export async function PlanStep({ f, capacity }: { f: PortfolioFacts; capacity: number }) {
  const t = await getT();
  const plan = buildPlan(f.stores, capacity);
  const quarters = ([1, 2, 3, 4] as const).map((q) => ({ q, lines: plan.lines.filter((l) => l.quarter === q) })).filter((x) => x.lines.length);
  return (
    <div className="space-y-4">
      <StatGrid cols={4}>
        <Stat label="Plana giren mağaza" value={String(plan.lines.length)} hint={t("{n} kesin bulgulu", { n: plan.lines.filter((l) => l.store.certain).length })} />
        <Stat label="Toplam iş yükü" value={`${formatNumber(plan.totalDays, 1)} ${t("adam-gün")}`} />
        <Stat label="Beklenen geri kazanım" value={tl(plan.expected)} hint={t("Kira etkisi × eylemin tipik geri kazanım oranı")} />
        <Stat label="Çeyrek kapasitesi" value={`${capacity} ${t("adam-gün")}`} hint={t("{n} çeyreğe yayılıyor", { n: quarters.length })} />
      </StatGrid>
      <form action="/sihirbaz" className="flex flex-wrap items-end gap-2 text-[13px]">
        <input type="hidden" name="adim" value="plan" />
        <label className="flex items-center gap-2">
          <span className="text-ink-2">{t("Çeyrek başına kapasite (adam-gün)")}</span>
          <input name="kapasite" type="number" min={2} max={200} step={1} defaultValue={capacity} className="h-[var(--control-h)] w-20 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-right" />
        </label>
        <button type="submit" className="h-[var(--control-h)] rounded-[var(--radius-control)] border border-line-strong bg-surface-2 px-3 font-medium hover:bg-hover">
          {t("Yeniden hesapla")}
        </button>
      </form>
      {quarters.length ? (
        quarters.map(({ q, lines }) => (
          <Card key={q}>
            <CardHeader title={`${q}. ${t("çeyrek")}`} description={t("{n} mağaza · {d} adam-gün · beklenen {e}", { n: lines.length, d: formatNumber(lines.reduce((a, l) => a + l.days, 0), 1), e: tl(lines.reduce((a, l) => a + l.expected, 0)) })} />
            <TableWrap label={`${q}. çeyrek`}>
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>İş</TH>
                    <TH numeric>Adam-gün</TH>
                    <TH numeric>Beklenen</TH>
                    <TH>Gerekçe</TH>
                  </tr>
                </THead>
                <tbody>
                  {lines.map((l) => (
                    <TR key={l.store.leaseId}>
                      <TD className="max-w-0 min-w-40">
                        <StoreCell s={l.store} />
                      </TD>
                      <TD className="whitespace-nowrap">{t(l.label)}</TD>
                      <TD numeric>{formatNumber(l.days, 1)}</TD>
                      <TD numeric>{l.expected > 0 ? tl(l.expected) : "—"}</TD>
                      <TD className="max-w-0 min-w-56">
                        <span className="line-clamp-2 text-[12.5px] text-ink-2" title={l.store.reason}>
                          {l.store.reason || l.store.action}
                        </span>
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
        ))
      ) : (
        <Card>
          <EmptyState title="Plana girecek mağaza yok">{t("Tüm mağazalar izlemede.")}</EmptyState>
        </Card>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/denetim-plani" className="inline-flex h-[var(--control-h)] items-center rounded-[var(--radius-control)] border border-black/15 bg-action px-3 text-[14px] font-medium text-white hover:bg-action-hover">
          {t("Resmî denetim planına geç")}
        </Link>
        <DownloadLink href="/api/sihirbaz/calisma.xlsx" label="Planı Excel'e aktar" />
        <p className="text-[12px] text-ink-3">{t("Öneri karneden her açılışta yeniden hesaplanır; onaylı plan Denetim planı ekranında dondurulur.")}</p>
      </div>
    </div>
  );
}
