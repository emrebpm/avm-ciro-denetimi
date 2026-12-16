import Link from "next/link";
import { Dices, FolderOpen, Search } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getAuditDesk } from "@/server/queries/audit-desk";
import { openCase } from "@/server/actions/cases";
import { formatMonth, formatTL, formatTLCompact } from "@/lib/format";
import { cn, param, type SearchParams } from "@/lib/utils";
import { CASE_STATUS_LABELS, type CaseStatus } from "@/domain/labels";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge, CertaintyBadge, RiskBadge } from "@/components/ui/badge";
import { RiskMeter } from "@/components/ui/meter";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Button, LinkButton } from "@/components/ui/button";
import { Callout, EmptyState } from "@/components/ui/callout";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { controlClass } from "@/components/ui/form";

export const metadata = { title: "Denetim masası" };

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

  return (
    <>
      <PageHeader
        title="Denetim masası"
        description="Mağazalar, bulgu olasılığı × tahmini kira kaybı önceliğine göre sıralanır. Belgeye dayalı kesin bulgular en üstte yer alır."
        actions={<LinkButton href="/vakalar">Vakalar</LinkButton>}
      />

      <StatGrid>
        <Stat label="İncelenmesi önerilen" value={String(summary.kritik + summary.yuksek + summary.orta)} hint={`${summary.kritik} kritik · ${summary.yuksek} yüksek · ${summary.orta} orta`} />
        <Stat label="Tahmini kira kaybı" value={formatTLCompact(summary.loss)} hint={`${formatMonth(month)}, olasılık ≥ 30`} />
        <Stat label="Rastgele örneklem" value={String(summary.sample)} hint="Düşük riskli mağazalardan tarafsız kontrol" />
        <Stat label="Vakası açılmış" value={`${summary.with_case} / ${summary.total}`} hint="Bu ay için" />
      </StatGrid>

      <Card className="mt-4">
        <div className="border-b border-line px-4 py-3 sm:px-5">
          <FilterBar className="mb-0">
            <ParamSelect name="ay" label="Ay" value={month} options={months.map((m) => ({ value: m, label: formatMonth(m) }))} />
            <ParamSelect
              name="duzey"
              label="Risk düzeyi"
              value={level}
              options={[
                { value: "", label: "İncelenmesi önerilenler" },
                { value: "kritik", label: "Kritik" },
                { value: "yuksek", label: "Yüksek" },
                { value: "orta", label: "Orta" },
                { value: "dusuk", label: "Düşük" },
                { value: "tum", label: "Tüm mağazalar" },
              ]}
            />
            <ParamSelect name="orneklem" label="Örneklem" value={sample ? "1" : ""} options={[{ value: "", label: "Tümü" }, { value: "1", label: "Yalnız rastgele örneklem" }]} />
            <form className="ml-auto flex items-center gap-2" action="/denetim">
              {param(sp, "ay") ? <input type="hidden" name="ay" value={month} /> : null}
              {level ? <input type="hidden" name="duzey" value={level} /> : null}
              <label className="relative">
                <span className="sr-only">Mağaza ara</span>
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
                <input name="q" defaultValue={q} placeholder="Marka veya birim kodu" className={cn(controlClass, "w-56 pl-8 text-[13px]")} />
              </label>
            </form>
          </FilterBar>
        </div>
        {list.length === 0 ? (
          <EmptyState title="Bu filtrelerle mağaza yok">Risk düzeyi filtresini &quot;Tüm mağazalar&quot; yaparak tüm listeyi görebilirsiniz.</EmptyState>
        ) : (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Risk</TH>
                  <TH>Bulgular</TH>
                  <TH numeric>Beyan</TH>
                  <TH numeric>Tahmini fark</TH>
                  <TH numeric>Kira kaybı</TH>
                  <TH className="text-right">Vaka</TH>
                </tr>
              </THead>
              <tbody>
                {list.map((r) => (
                  <TR key={r.unit_id}>
                    <TD className="min-w-[210px]">
                      <Link href={`/magazalar/${r.unit_id}?ay=${month}`} className="font-medium text-ink hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                        {r.brand}
                      </Link>
                      <p className="text-[12px] text-ink-3">
                        {r.mall} · <span className="code">{r.unit_code}</span> · {r.category}
                      </p>
                    </TD>
                    <TD>
                      <div className="flex flex-col items-start gap-1.5">
                        <div className="flex items-center gap-2.5">
                          <RiskMeter value={r.probability} />
                          <RiskBadge probability={r.probability} />
                        </div>
                        {r.in_random_sample ? (
                          <Badge tone="brand" icon={<Dices aria-hidden />}>
                            Rastgele örneklem
                          </Badge>
                        ) : null}
                      </div>
                    </TD>
                    <TD className="max-w-[380px] min-w-[300px]">
                      {r.explanation.length ? (
                        <ul className="space-y-1">
                          {r.explanation.slice(0, 3).map((e) => (
                            <li key={e.ruleCode} className="flex items-center gap-2 text-[12.5px]">
                              <CertaintyBadge certainty={e.certainty} />
                              <span className="code shrink-0 text-ink-3">{e.ruleCode}</span>
                              <span className="min-w-0 truncate text-ink-2" title={e.message}>
                                {RULE_NAMES.get(e.ruleCode)}
                              </span>
                            </li>
                          ))}
                          {r.explanation.length > 3 ? <li className="text-[12px] text-ink-3">+{r.explanation.length - 3} bulgu daha</li> : null}
                        </ul>
                      ) : (
                        <span className="text-[12.5px] text-ink-3">Bulgu yok</span>
                      )}
                    </TD>
                    <TD numeric>{formatTL(r.declared)}</TD>
                    <TD numeric>{formatTL(r.est_turnover_gap)}</TD>
                    <TD numeric className="font-medium">{formatTL(r.est_rent_loss)}</TD>
                    <TD className="text-right">
                      {r.case_id ? (
                        <Link href={`/vakalar/${r.case_id}`} className="group inline-flex flex-col items-end text-[13px]">
                          <span className="inline-flex items-center gap-1 font-medium whitespace-nowrap text-ink underline decoration-line-strong underline-offset-[3px] group-hover:decoration-ink">
                            <FolderOpen className="size-3.5 text-ink-3" aria-hidden />
                            Vaka #{r.case_id}
                          </span>
                          <span className="text-[12px] text-ink-3">{CASE_STATUS_LABELS[r.case_status as CaseStatus]}</span>
                        </Link>
                      ) : canManage ? (
                        <form action={openCase}>
                          <input type="hidden" name="unitId" value={r.unit_id} />
                          <input type="hidden" name="month" value={month} />
                          <input type="hidden" name="origin" value={r.in_random_sample && r.probability < 30 ? "rastgele_orneklem" : "risk_skoru"} />
                          <Button size="sm" variant="secondary" className="whitespace-nowrap">Vaka aç</Button>
                        </form>
                      ) : (
                        <span className="text-[12.5px] text-ink-3">—</span>
                      )}
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>
      <Callout className="mt-4" title="Skor nasıl okunur?">
        Olasılık, kuralların ağırlıklı birleşimidir: P = 1 − Π(1 − ağırlık × şiddet). Kesin (belgeye dayalı) bulgu skoru en az 90&apos;a çıkarır. Tahmini fark ve
        kira kaybı yalnız önceliklendirme içindir; ek kira tahakkuku belge veya yerinde denetimle doğrulanan tutar üzerinden yapılır.
      </Callout>
    </>
  );
}
