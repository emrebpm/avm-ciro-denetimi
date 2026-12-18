import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getCases } from "@/server/queries/cases";
import { formatDate, formatMonth, formatPeriod, formatPercent, formatTL, formatTLCompact, toIstanbulDateString } from "@/lib/format";
import { diffDays, todayIstanbul } from "@/lib/dates";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { param, type SearchParams } from "@/lib/utils";
import { CASE_DECISION_LABELS, CASE_ORIGIN_LABELS, type CaseDecision } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { CaseStatusBadge } from "@/components/domain/case-status";
import { can } from "@/lib/auth/rbac";
import { BulkBar, KeyList, RowCheck, SelectAll } from "@/components/lists/list-keys";
import { bulkCases } from "@/server/actions/bulk";
import { Download } from "lucide-react";
import { LinkButton } from "@/components/ui/button";

export const metadata = { title: "Vakalar" };

const BULK = "toplu-vaka";

export default async function CasesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const sp = await searchParams;
  const tab = param(sp, "durum") ?? "acik";
  const { ids } = await getSelectedMallIds(user);
  const { list: all, counts } = await getCases(user, ids, tab);
  const canManage = can(user.role, "vaka.yonet");
  const today = todayIstanbul();
  // Ay ve sorumlu filtresi (AVM üst çubuktaki seçiciden gelir). Liste küçük: süzme sunucuda, sorgudan sonra.
  const month = param(sp, "ay") ?? "";
  const owner = param(sp, "sorumlu") ?? "";
  const months = [...new Set(all.map((c) => c.month))].sort().reverse();
  const owners = [...new Map(all.filter((c) => c.assigned_to != null).map((c) => [String(c.assigned_to), c.assignee ?? "?"])).entries()].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  const list = all.filter(
    (c) => (!month || c.month === month) && (!owner || (owner === "ben" ? c.assigned_to === user.id : owner === "yok" ? c.assigned_to == null : String(c.assigned_to) === owner)),
  );
  const keep = new URLSearchParams({ ...(month ? { ay: month } : {}), ...(owner ? { sorumlu: owner } : {}) });
  const tabHref = (d: string) => `?${new URLSearchParams({ durum: d, ...Object.fromEntries(keep) }).toString()}`;
  const selectable = canManage && list.some((c) => c.status !== "kapandi");

  return (
    <>
      <PageHeader
        title="Vakalar"
        actions={
          <LinkButton href={`/api/disa-aktar/vakalar?${new URLSearchParams({ durum: tab, ...Object.fromEntries(keep) }).toString()}`} prefetch={false} document>
            <Download className="size-4" aria-hidden /> Excel
          </LinkButton>
        }
      />
      <StatGrid className="mb-6">
        <Stat label="Açık vaka" value={String(counts.open)} />
        <Stat label="Kapanan vaka" value={String(counts.closed)} />
        <Stat label="İsabet oranı" value={formatPercent(counts.decided ? counts.verified / counts.decided : null, 0)} hint={`${counts.verified} / ${counts.decided} kararda fark doğrulandı`} />
        <Stat
          label="Doğrulanan ek kira"
          value={formatTLCompact(counts.recovered)}
          hint={`ERP'ye aktarılan ${formatTLCompact(counts.exported)} · onaylı ${formatTLCompact(counts.approved)} · onay bekleyen ${formatTLCompact(counts.draft)}`}
        />
      </StatGrid>
      <LinkTabs
        active={tab}
        items={[
          { key: "acik", label: "Açık", href: tabHref("acik"), count: counts.open },
          { key: "kapandi", label: "Kapanan", href: tabHref("kapandi"), count: counts.closed },
          { key: "tum", label: "Tümü", href: tabHref("tum") },
        ]}
      />
      <Card>
        <div className="border-b border-line px-4 py-2.5 sm:px-5">
          <FilterBar className="mb-0">
            <ParamSelect name="ay" label="Ay" value={month} options={[{ value: "", label: "Tüm aylar" }, ...months.map((m) => ({ value: m, label: formatMonth(m) }))]} />
            <ParamSelect
              name="sorumlu"
              label="Sorumlu"
              value={owner}
              options={[{ value: "", label: "Herkes" }, { value: "ben", label: "Bana atananlar" }, { value: "yok", label: "Atanmamış" }, ...owners.map(([v, l]) => ({ value: v, label: l }))]}
            />
            <span className="ml-auto text-[12.5px] text-ink-3">
              {list.length === all.length ? `${list.length} vaka` : `${list.length} / ${all.length} vaka`}
            </span>
          </FilterBar>
        </div>
        {list.length === 0 ? (
          <EmptyState title={all.length ? "Bu filtrelerle vaka yok" : "Vaka yok"}>
            {all.length ? "Ay ya da sorumlu filtresini “Tüm aylar” / “Herkes” yapın." : "Denetim masasından bir mağaza için vaka açabilirsiniz."}
          </EmptyState>
        ) : (
          <KeyList formId={selectable ? BULK : undefined}>
          <TableWrap label="Vaka listesi" sortable sticky>
            <Table>
              <THead>
                <tr>
                  {selectable ? (
                    <TH className="w-8">
                      <SelectAll formId={BULK} />
                    </TH>
                  ) : null}
                  <TH>Vaka</TH>
                  <TH>Ay</TH>
                  <TH>Durum</TH>
                  <TH>Kaynak</TH>
                  <TH numeric>Risk</TH>
                  <TH numeric className="leading-tight whitespace-normal">Tahmini kayıp</TH>
                  <TH>Sonuç</TH>
                  <TH>Açılış</TH>
                  <TH numeric>Süre</TH>
                </tr>
              </THead>
              <tbody>
                {list.map((c) => (
                  <TR key={c.id} data-row>
                    {selectable ? <TD className="w-8">{c.status === "kapandi" ? null : <RowCheck formId={BULK} value={c.id} label={`#${c.id} ${c.brand}`} />}</TD> : null}
                    <TD className="min-w-[200px]">
                      <Link href={`/vakalar/${c.id}`} data-row-link className="font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
                        #{c.id} · {c.brand}
                      </Link>
                      <p className="text-[12px] text-ink-3">
                        {c.mall} · {c.unit_code}
                        {c.assignee ? ` · ${c.assignee}` : ""}
                      </p>
                    </TD>
                    <TD className="whitespace-nowrap">{c.month_to && c.month_to !== c.month ? formatPeriod(c.month, c.month_to) : formatMonth(c.month)}</TD>
                    <TD>
                      <div className="flex flex-col items-start gap-1">
                        <CaseStatusBadge status={c.status} />
                        {c.pending_docs ? (
                          <span className={`text-[12px] ${c.next_due && c.next_due < today ? "font-medium text-critical" : "text-ink-3"}`}>
                            {c.pending_docs} talep bekliyor
                            {c.next_due ? (c.next_due < today ? ` · süre ${diffDays(today, c.next_due)} gün geçti` : ` · son gün ${formatDate(c.next_due)}`) : ""}
                          </span>
                        ) : null}
                      </div>
                    </TD>
                    <TD>
                      <Badge tone={c.origin === "rastgele_orneklem" ? "brand" : "neutral"}>{CASE_ORIGIN_LABELS[c.origin as keyof typeof CASE_ORIGIN_LABELS]}</Badge>
                    </TD>
                    <TD numeric>{c.risk_probability != null ? Math.round(c.risk_probability) : "—"}</TD>
                    <TD numeric>{formatTL(c.est_rent_loss)}</TD>
                    <TD className="text-[13px]">
                      {c.decision ? (
                        <>
                          {CASE_DECISION_LABELS[c.decision as CaseDecision]}
                          {c.additional_rent ? <p className="num text-[12px] text-ink-3">Ek kira {formatTL(c.additional_rent)}</p> : null}
                        </>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </TD>
                    <TD className="text-ink-2" data-sort={toIstanbulDateString(new Date(c.opened_at))}>{formatDate(c.opened_at)}</TD>
                    <TD numeric className="text-ink-2" title={c.closed_at ? `Kapanış ${formatDate(c.closed_at)}` : "Açılıştan bugüne"}>
                      {Math.max(0, diffDays(c.closed_at ? toIstanbulDateString(new Date(c.closed_at)) : today, toIstanbulDateString(new Date(c.opened_at))))} gün
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          </KeyList>
        )}
      </Card>
      {selectable ? (
        <BulkBar
          formId={BULK}
          action={bulkCases}
          ops={[
            { value: "belge_iste", label: "Belge iste", primary: true, confirm: "{n} vakada kiracıya belge talebi gönderilsin mi? Yalnız ilk adımdaki vakalara gider." },
            { value: "ustlen", label: "Üstlen" },
          ]}
        />
      ) : null}
    </>
  );
}
