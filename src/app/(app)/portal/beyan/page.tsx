import { requirePermission } from "@/lib/auth/session";
import { getOpenDeclarations, getPortalUnits, getRecentDeclarations } from "@/server/queries/portal";
import { requestCorrection, submitDeclaration } from "@/server/actions/portal";
import { formatDate, formatDateTime, formatNumber, formatTL } from "@/lib/format";
import { todayIstanbul } from "@/lib/dates";
import { PERIOD_LABELS, periodLabel } from "@/domain/periods";
import { SALES_SOURCE_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { DeclarationForm } from "@/components/forms/declaration-form";
import { CorrectionDialog } from "@/components/forms/correction-dialog";

export const metadata = { title: "Beyan gir" };

export default async function DeclarePage() {
  const user = await requirePermission("beyan.gir");
  const [units, recent, open] = await Promise.all([getPortalUnits(user), getRecentDeclarations(user), getOpenDeclarations(user)]);
  const today = todayIstanbul();
  return (
    <>
      <PageHeader title="Beyan gir" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card>
          <CardHeader title="Yeni beyan" description="Aylık beyan her ay; 3 aylık ve yıllık beyan dönem sonunda" />
          <CardBody>
            <DeclarationForm
              action={submitDeclaration}
              today={today}
              units={units.map((u) => ({ code: u.unit_code, label: new Set(units.map((x) => x.brand)).size > 1 ? `${u.unit_code} · ${u.brand} · ${u.mall}` : `${u.unit_code} · ${u.mall}` }))}
              open={open.map((o) => ({
                code: o.unit_code,
                type: o.type,
                start: o.start,
                overdue: o.due < today,
                label: `${o.unit_code} · ${periodLabel(o.type, o.start)}${o.type === "aylik" ? "" : ` (${PERIOD_LABELS[o.type].toLocaleLowerCase("tr-TR")})`}`,
                due: formatDate(o.due),
              }))}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Son beyanlar" />
          {recent.length === 0 ? (
            <EmptyState title="Henüz beyan yok" />
          ) : (
            <TableWrap className="max-h-[720px] overflow-y-auto">
              <Table>
                <THead className="sticky top-0">
                  <tr>
                    <TH>Dönem</TH>
                    <TH className="hidden sm:table-cell">Mağaza</TH>
                    <TH numeric>Net</TH>
                    <TH numeric className="hidden sm:table-cell">Fiş</TH>
                    <TH className="hidden sm:table-cell">Kaynak</TH>
                    <TH />
                  </tr>
                </THead>
                <tbody>
                  {recent.map((d) => (
                    <TR key={d.id}>
                      <TD className="whitespace-nowrap">
                        {periodLabel(d.period_type, d.period_start)}
                        {d.period_type !== "aylik" ? <span className="text-[11.5px] text-ink-3 max-sm:block sm:ml-1.5">{PERIOD_LABELS[d.period_type]}</span> : null}
                        <p className="text-[11.5px] text-ink-3">
                          <span className="sm:hidden">{d.unit_code} · {formatDate(new Date(d.submitted_at))}</span>
                          <span className="hidden sm:inline">{formatDateTime(d.submitted_at)}</span>
                          {d.is_late ? <span className="ml-1 text-warn sm:hidden">geç</span> : null}
                        </p>
                      </TD>
                      <TD className="hidden sm:table-cell">{d.unit_code}</TD>
                      <TD numeric className="font-medium">{formatTL(d.net)}</TD>
                      <TD numeric className="hidden sm:table-cell">{formatNumber(d.receipt_count)}</TD>
                      <TD className="hidden sm:table-cell">
                        <div className="flex flex-wrap gap-1">
                          <Badge>{SALES_SOURCE_LABELS[d.source as keyof typeof SALES_SOURCE_LABELS]}</Badge>
                          {d.is_late ? <Badge tone="warn">Geç</Badge> : null}
                          {d.version > 1 ? <Badge tone="brand">v{d.version}</Badge> : null}
                        </div>
                      </TD>
                      <TD className="relative text-right whitespace-nowrap">
                        {d.pending_correction ? <Badge tone="warn">Düzeltme bekliyor</Badge> : <CorrectionDialog action={requestCorrection} id={d.id} net={d.net} receipts={d.receipt_count} />}
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          )}
        </Card>
      </div>
    </>
  );
}
