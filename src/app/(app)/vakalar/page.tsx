import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getCases } from "@/server/queries/cases";
import { formatDate, formatMonth, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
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

export const metadata = { title: "Vakalar" };

const BULK = "toplu-vaka";

export default async function CasesPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const sp = await searchParams;
  const tab = param(sp, "durum") ?? "acik";
  const { ids } = await getSelectedMallIds(user);
  const { list, counts } = await getCases(user, ids, tab);
  const canManage = can(user.role, "vaka.yonet");
  const selectable = canManage && list.some((c) => c.status !== "kapandi");

  return (
    <>
      <PageHeader title="Vakalar" />
      <StatGrid className="mb-6">
        <Stat label="Açık vaka" value={String(counts.open)} />
        <Stat label="Kapanan vaka" value={String(counts.closed)} />
        <Stat label="İsabet oranı" value={formatPercent(counts.decided ? counts.verified / counts.decided : null, 0)} hint={`${counts.verified} / ${counts.decided} kararda fark doğrulandı`} />
        <Stat label="Geri kazanılan ek kira" value={formatTLCompact(counts.recovered)} hint="Kapanan vakalardan" />
      </StatGrid>
      <LinkTabs
        active={tab}
        items={[
          { key: "acik", label: "Açık", href: "?durum=acik", count: counts.open },
          { key: "kapandi", label: "Kapanan", href: "?durum=kapandi", count: counts.closed },
          { key: "tum", label: "Tümü", href: "?durum=tum" },
        ]}
      />
      <Card>
        {list.length === 0 ? (
          <EmptyState title="Vaka yok">Denetim masasından bir mağaza için vaka açabilirsiniz.</EmptyState>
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
                  <TH numeric>Tahmini kayıp</TH>
                  <TH>Sonuç</TH>
                  <TH>Açılış</TH>
                </tr>
              </THead>
              <tbody>
                {list.map((c) => (
                  <TR key={c.id} data-row>
                    {selectable ? <TD className="w-8">{c.status === "kapandi" ? null : <RowCheck formId={BULK} value={c.id} label={`#${c.id} ${c.brand}`} />}</TD> : null}
                    <TD className="min-w-[220px]">
                      <Link href={`/vakalar/${c.id}`} data-row-link className="font-medium text-ink hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                        #{c.id} · {c.brand}
                      </Link>
                      <p className="text-[12px] text-ink-3">
                        {c.mall} · {c.unit_code}
                        {c.assignee ? ` · ${c.assignee}` : ""}
                      </p>
                    </TD>
                    <TD>{formatMonth(c.month)}</TD>
                    <TD>
                      <div className="flex flex-col items-start gap-1">
                        <CaseStatusBadge status={c.status} />
                        {c.pending_docs ? <span className="text-[12px] text-ink-3">{c.pending_docs} belge bekleniyor</span> : null}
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
                    <TD className="text-ink-2">{formatDate(c.opened_at)}</TD>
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
