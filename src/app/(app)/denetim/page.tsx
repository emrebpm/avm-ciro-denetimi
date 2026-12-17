import Link from "next/link";
import { Dices, Download, FolderOpen, Search, SlidersHorizontal } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getAuditDesk } from "@/server/queries/audit-desk";
import { getT } from "@/lib/i18n/server";
import { openCase } from "@/server/actions/cases";
import { formatMonth, formatNumber, formatTL, formatTLCompact } from "@/lib/format";
import { cn, param, type SearchParams } from "@/lib/utils";
import { CASE_STATUS_LABELS, type CaseStatus } from "@/domain/labels";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { RiskMatrix } from "@/components/charts/risk-matrix";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge, CertaintyBadge } from "@/components/ui/badge";
import { RiskLevel } from "@/components/ui/meter";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Button, buttonClass, LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/callout";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { controlClass } from "@/components/ui/form";
import { rankCodes } from "@/components/domain/rule-codes";
import { HowCalc } from "@/components/ui/how-calc";
import { Tx } from "@/components/ui/tx";
import { BulkBar, KeyList, RowCheck, SelectAll } from "@/components/lists/list-keys";
import { bulkDesk } from "@/server/actions/bulk";

export const metadata = { title: "Denetim masası" };

const BULK = "toplu-masa";

const RULE_NAMES = new Map(RULE_CATALOG.map((r) => [r.code, r.name]));

export default async function DenetimPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const sp = await searchParams;
  const { ids } = await getSelectedMallIds(user);
  const level = param(sp, "duzey") ?? "";
  const sample = param(sp, "orneklem") === "1";
  const q = param(sp, "q") ?? "";
  const data = await getAuditDesk(user, ids, { month: param(sp, "ay"), level, sample, q });
  if (!data) {
    return (
      <>
        <PageHeader title="Denetim masası" />
        <Card>
          <EmptyState title="Henüz analiz çalıştırılmadı">Kurallar ve eşikler ekranından analizi başlatın.</EmptyState>
        </Card>
      </>
    );
  }
  const { month, months, list, summary } = data;
  const canManage = can(user.role, "vaka.yonet");
  const t = await getT();
  const LEVEL_LABELS: Record<string, string> = {
    "": "İncelenmesi önerilenler",
    kritik: "Kritik",
    yuksek: "Yüksek",
    orta: "Orta",
    dusuk: "Düşük",
    tum: "Tüm mağazalar",
  };
  // Telefonda filtreler tek satırlık özetin arkasında: "Kasım 2026 · İncelenmesi önerilenler · 2 mağaza".
  const filterSummary = [
    formatMonth(month),
    t(LEVEL_LABELS[level] ?? LEVEL_LABELS[""]),
    sample ? t("Yalnız rastgele örneklem") : null,
    q ? `“${q}”` : null,
    t("{n} mağaza", { n: formatNumber(list.length) }),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <PageHeader
        title="Denetim masası"
        actions={
          <>
            <LinkButton href={`/api/disa-aktar/denetim?${new URLSearchParams({ ay: month, ...(level ? { duzey: level } : {}), ...(sample ? { orneklem: "1" } : {}), ...(q ? { q } : {}) }).toString()}`} prefetch={false} document>
              <Download className="size-4" aria-hidden /> Excel
            </LinkButton>
            <LinkButton href="/vakalar">Vakalar</LinkButton>
          </>
        }
      />

      <StatGrid>
        <Stat label="İncelenmesi önerilen" value={String(summary.kritik + summary.yuksek + summary.orta)} hint={`${summary.kritik} kritik · ${summary.yuksek} yüksek · ${summary.orta} orta`} />
        <Stat label="Tahmini kira etkisi" value={formatTLCompact(summary.loss)} hint={`${formatMonth(month)}, risk puanı ≥ 30`} explain={<HowCalc topic="denetim_onceligi" />} />
        <Stat label="Rastgele örneklem" value={String(summary.sample)} hint="Düşük riskli mağazalardan tarafsız kontrol" />
        <Stat label="Vakası açılmış" value={`${summary.with_case} / ${summary.total}`} hint="Bu ay için" />
      </StatGrid>

      {list.length >= 3 ? (
        <Card className="mt-4 hidden md:block">
          <CardHeader title="Risk matrisi" description={<Tx vars={{ m: formatMonth(month), n: formatNumber(list.length) }}>{"{m} · listedeki {n} mağaza · sağ üstteki mağazalar önce incelenir; noktaya tıklayınca mağaza açılır"}</Tx>} />
          <CardBody className="pt-2 pb-1">
            <RiskMatrix
              points={list.map((r) => ({
                id: r.unit_id,
                brand: r.brand,
                sub: `${r.mall} · ${r.unit_code}`,
                risk: r.probability,
                loss: r.est_rent_loss,
                href: `/magazalar/${r.unit_id}?ay=${month}`,
              }))}
            />
          </CardBody>
        </Card>
      ) : null}

      <Card className="mt-4">
        <div className="border-b border-line px-4 py-3 sm:px-5">
          {/* Telefon: özet satırı + "Filtreler" düğmesi (JS'siz aç/kapa); md ve üstünde filtreler hep açık. */}
          <input id="denetim-filtre-ac" type="checkbox" className="peer sr-only" />
          <div className="flex items-center justify-between gap-3 peer-focus-visible:[&_label]:ring-2 peer-focus-visible:[&_label]:ring-brand-500 md:hidden">
            <p className="num min-w-0 text-[13px] font-medium text-ink-2" aria-live="polite">
              {filterSummary}
            </p>
            <label htmlFor="denetim-filtre-ac" className={cn(buttonClass("secondary"), "shrink-0 cursor-pointer")}>
              <SlidersHorizontal className="size-4" aria-hidden /> {t("Filtreler")}
            </label>
          </div>
          <FilterBar className="mb-0 hidden pt-3 peer-checked:flex md:flex md:pt-0">
            <ParamSelect name="ay" label="Ay" value={month} options={months.map((m) => ({ value: m, label: formatMonth(m) }))} />
            <ParamSelect
              name="duzey"
              label="Risk düzeyi"
              value={level}
              options={Object.entries(LEVEL_LABELS).map(([value, label]) => ({ value, label }))}
            />
            <ParamSelect name="orneklem" label="Örneklem" value={sample ? "1" : ""} options={[{ value: "", label: "Tümü" }, { value: "1", label: "Yalnız rastgele örneklem" }]} />
            <span className="num ml-auto hidden text-[12.5px] text-ink-3 md:inline" aria-live="polite">
              {formatNumber(list.length)} mağaza
            </span>
            <form className="flex items-center gap-2" action="/denetim">
              {param(sp, "ay") ? <input type="hidden" name="ay" value={month} /> : null}
              {level ? <input type="hidden" name="duzey" value={level} /> : null}
              <label className="relative">
                <span className="sr-only">Mağaza ara</span>
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
                <input name="q" type="search" defaultValue={q} placeholder="Marka veya birim kodu" className={cn(controlClass, "w-56 pl-8 text-[13px]")} />
              </label>
              <button type="submit" className={buttonClass("secondary")}>
                Ara
              </button>
              {q ? (
                <Link href={`/denetim?${new URLSearchParams({ ...(param(sp, "ay") ? { ay: month } : {}), ...(level ? { duzey: level } : {}) }).toString()}`} className="text-[12.5px] text-brand-600 hover:underline">
                  Temizle
                </Link>
              ) : null}
            </form>
          </FilterBar>
        </div>
        {list.length === 0 ? (
          <EmptyState title={q ? `“${q}” için mağaza bulunamadı` : "Bu filtrelerle mağaza yok"}>
            {q
              ? level === "tum"
                ? "Marka adını ya da birim kodunu (ör. L-120) kontrol edin veya aramayı temizleyin."
                : "Arama yalnız seçili risk düzeyinde yapılır. Risk düzeyini “Tüm mağazalar” yapın ya da aramayı temizleyin."
              : "Risk düzeyi filtresini “Tüm mağazalar” yaparak tüm listeyi görebilirsiniz."}
          </EmptyState>
        ) : (
          <KeyList formId={canManage ? BULK : undefined}>
            {canManage
              ? list
                  .filter((r) => r.in_random_sample && r.probability < 30)
                  .map((r) => <input key={r.unit_id} type="hidden" name="orneklem" value={r.unit_id} form={BULK} />)
              : null}
            <ul className="divide-y divide-line md:hidden">
              {list.map((r) => (
                <li key={r.unit_id} data-row className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {canManage && !r.case_id ? <span className="pt-0.5"><RowCheck formId={BULK} value={r.unit_id} label={r.brand} /></span> : null}
                      <div className="min-w-0">
                      <Link href={`/magazalar/${r.unit_id}?ay=${month}`} data-row-link className="font-medium text-brand-500">
                        {r.brand}
                      </Link>
                      <p className="truncate text-[12px] text-ink-3">
                        {r.mall} · <span className="code">{r.unit_code}</span> · {r.category}
                      </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <RiskLevel probability={r.probability} scoreLabel={t("Risk puanı {n} / 100", { n: Math.round(r.probability) })} />
                    </div>
                  </div>
                  <div className="mt-2 flex min-w-0 items-center gap-1.5">
                    {r.explanation.length ? <TopFinding groups={byRule(r.explanation)} /> : <span className="text-[12px] text-ink-3">Bulgu yok</span>}
                    {r.in_random_sample ? (
                      <Badge tone="brand" icon={<Dices aria-hidden />}>
                        Örneklem
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="num text-[12.5px] text-ink-3">
                      Kira etkisi <span className="font-semibold text-ink">{formatTL(r.est_rent_loss)}</span>
                      {r.est_turnover_gap > 0 ? <span> · fark {formatTLCompact(r.est_turnover_gap)}</span> : null}
                    </span>
                    <CaseCell r={r} month={month} canManage={canManage} />
                  </div>
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block" label="Denetim masası" sortable sticky>
              <Table className="[&_td]:px-3 [&_th]:px-3">
                <THead>
                  <tr>
                    {canManage ? (
                      <TH className="w-8">
                        <SelectAll formId={BULK} />
                      </TH>
                    ) : null}
                    <TH>Mağaza</TH>
                    <TH>
                      <span className="inline-flex items-center gap-1">
                        <Tx>Risk düzeyi</Tx> <HowCalc topic="risk_olasiligi" />
                      </span>
                    </TH>
                    <TH>Bulgular</TH>
                    <TH numeric>Beyan</TH>
                    <TH numeric>
                      <span className="inline-flex items-center gap-1">
                        <Tx>Kira etkisi</Tx> <HowCalc topic="kira_kaybi" />
                      </span>
                    </TH>
                    <TH className="text-right">Vaka</TH>
                  </tr>
                </THead>
                <tbody>
                  {list.map((r) => (
                    <TR key={r.unit_id} data-row>
                      {canManage ? <TD className="w-8">{r.case_id ? null : <RowCheck formId={BULK} value={r.unit_id} label={r.brand} />}</TD> : null}
                      <TD className="w-[22%] max-w-0">
                        <Link href={`/magazalar/${r.unit_id}?ay=${month}`} data-row-link className="block truncate font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
                          {r.brand}
                        </Link>
                        <p className="truncate text-[12px] text-ink-3" title={`${r.mall} · ${r.unit_code} · ${r.category}`}>
                          {r.mall} · <span className="code">{r.unit_code}</span> · {r.category}
                        </p>
                      </TD>
                      <TD className="whitespace-nowrap" data-sort={r.probability}>
                        <div className="flex flex-col items-start gap-1.5">
                          <div className="flex items-center gap-2">
                            <RiskLevel probability={r.probability} scoreLabel={t("Risk puanı {n} / 100", { n: Math.round(r.probability) })} />
                          </div>
                          {r.in_random_sample ? (
                            <Badge tone="brand" icon={<Dices aria-hidden />}>
                              Rastgele örneklem
                            </Badge>
                          ) : null}
                        </div>
                      </TD>
                      <TD className="w-[38%] max-w-0">
                        {r.explanation.length ? (
                          <ul className="space-y-1">
                            {byRule(r.explanation).slice(0, 3).map((e) => (
                              <li key={e.ruleCode} className="flex min-w-0 items-center gap-2 text-[12.5px]">
                                <CertaintyBadge certainty={e.certainty} />
                                <span className="code shrink-0 text-ink-3">{e.ruleCode}</span>
                                <span className="min-w-0 truncate text-ink-2" title={e.messages.join("\n")}>
                                  {RULE_NAMES.get(e.ruleCode)}
                                  {e.messages.length > 1 ? <span className="text-ink-3"> · {e.messages.length} bulgu</span> : null}
                                </span>
                              </li>
                            ))}
                            {byRule(r.explanation).length > 3 ? <li className="text-[12px] text-ink-3">+{byRule(r.explanation).length - 3} kural daha</li> : null}
                          </ul>
                        ) : (
                          <span className="text-[12.5px] text-ink-3">Bulgu yok</span>
                        )}
                      </TD>
                      <TD numeric className={r.has_decl ? "text-ink-2" : "text-[12.5px] text-critical"}>{r.has_decl ? formatTL(r.declared) : "Beyan yok"}</TD>
                      <TD numeric>
                        <span className="font-semibold">{formatTL(r.est_rent_loss)}</span>
                        {r.est_turnover_gap > 0 ? <span className="block text-[11.5px] text-ink-3">fark {formatTLCompact(r.est_turnover_gap)}</span> : null}
                      </TD>
                      <TD className="text-right">
                        <CaseCell r={r} month={month} canManage={canManage} />
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </KeyList>
        )}
      </Card>
      {canManage && list.length ? (
        <BulkBar
          formId={BULK}
          action={bulkDesk}
          hidden={{ month }}
          ops={[
            { value: "vaka_ac", label: "Vaka aç", primary: true },
            { value: "vaka_ac_belge", label: "Vaka aç ve belge iste", confirm: "{n} mağaza için vaka açılıp kiracılara belge talebi gönderilsin mi?" },
          ]}
        />
      ) : null}
    </>
  );
}

type DeskRow = NonNullable<Awaited<ReturnType<typeof getAuditDesk>>>["list"][number];

/** Aynı kuraldan birden çok bulgu (ör. bir gizli müşteri ziyaretinde iki ayrı R31) tek satırda, sayısıyla gösterilir. */
function byRule(list: DeskRow["explanation"]) {
  const out = new Map<string, { ruleCode: string; certainty: DeskRow["explanation"][number]["certainty"]; messages: string[] }>();
  for (const e of list) {
    const g = out.get(e.ruleCode);
    if (g) g.messages.push(e.message);
    else out.set(e.ruleCode, { ruleCode: e.ruleCode, certainty: e.certainty, messages: [e.message] });
  }
  return [...out.values()];
}

/** Telefon kartı: en önemli bulgunun açık adı ve kesinliği, kalan kurallar "+N kural" (ayrıntı mağaza sayfasında). */
function TopFinding({ groups }: { groups: ReturnType<typeof byRule> }) {
  const order = rankCodes(groups.map((g) => g.ruleCode));
  const certaintyRank = { kesin: 0, guclu: 1, zayif: 2 } as const;
  const sorted = [...groups].sort((a, b) => certaintyRank[a.certainty] - certaintyRank[b.certainty] || order.indexOf(a.ruleCode) - order.indexOf(b.ruleCode));
  const top = sorted[0];
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px]" title={sorted.map((g) => `${g.ruleCode} · ${RULE_NAMES.get(g.ruleCode) ?? ""}`).join("\n")}>
      <CertaintyBadge certainty={top.certainty} />
      <span className="min-w-0 truncate text-ink-2">
        <Tx>{RULE_NAMES.get(top.ruleCode) ?? top.ruleCode}</Tx>
      </span>
      {sorted.length > 1 ? (
        <span className="shrink-0 whitespace-nowrap text-ink-3">
          <Tx vars={{ n: sorted.length - 1 }}>{"+{n} kural"}</Tx>
        </span>
      ) : null}
    </span>
  );
}

function CaseCell({ r, month, canManage }: { r: DeskRow; month: string; canManage: boolean }) {
  if (r.case_id) {
    return (
      <Link href={`/vakalar/${r.case_id}`} className="group inline-flex flex-col items-end text-[13px]">
        <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-brand-500 underline decoration-brand-200 underline-offset-[3px] group-hover:decoration-brand-500">
          <FolderOpen className="size-3.5 text-ink-3" aria-hidden />#{r.case_id}
        </span>
        <span className="text-[11.5px] whitespace-nowrap text-ink-3">{CASE_STATUS_LABELS[r.case_status as CaseStatus]}</span>
      </Link>
    );
  }
  if (!canManage) return <span className="text-[12.5px] text-ink-3">—</span>;
  return (
    <form action={openCase}>
      <input type="hidden" name="unitId" value={r.unit_id} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="origin" value={r.in_random_sample && r.probability < 30 ? "rastgele_orneklem" : "risk_skoru"} />
      <Button size="sm" variant="secondary" className="whitespace-nowrap">Vaka aç</Button>
    </form>
  );
}
