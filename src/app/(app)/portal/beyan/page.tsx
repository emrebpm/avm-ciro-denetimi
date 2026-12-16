import { requirePermission } from "@/lib/auth/session";
import { getMissingDays, getPortalUnits, getRecentDeclarations } from "@/server/queries/portal";
import { requestCorrection, submitDeclaration } from "@/server/actions/portal";
import { formatDate, formatDateTime, formatNumber, formatTL } from "@/lib/format";
import { addDays, todayIstanbul } from "@/lib/dates";
import { SALES_SOURCE_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { DeclarationForm } from "@/components/forms/declaration-form";
import { CorrectionDialog } from "@/components/forms/correction-dialog";

export const metadata = { title: "Günlük beyan" };

export default async function DeclarePage() {
  const user = await requirePermission("beyan.gir");
  const [units, recent, missing] = await Promise.all([getPortalUnits(user), getRecentDeclarations(user), getMissingDays(user)]);
  const yesterday = addDays(todayIstanbul(), -1);
  return (
    <>
      <PageHeader title="Günlük beyan" description="Gün sonu (Z raporu) kapandıktan sonra, iş gününü izleyen gün 12:00'ye kadar girin. Tutarları yazarkasa Z raporunuzla aynı tutun." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card>
          <CardHeader title="Yeni beyan" />
          <CardBody>
            <DeclarationForm
              action={submitDeclaration}
              units={units.map((u) => ({ code: u.unit_code, label: `${u.brand} · ${u.unit_code} (${u.mall})` }))}
              defaultDate={yesterday}
              missing={missing.map((m) => ({ code: m.unit_code, date: m.d, label: `${m.unit_code} · ${formatDate(m.d)}` }))}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Son beyanlar" description="Son 35 gün" />
          {recent.length === 0 ? (
            <EmptyState title="Henüz beyan yok" />
          ) : (
            <TableWrap className="max-h-[720px] overflow-y-auto">
              <Table>
                <THead className="sticky top-0">
                  <tr>
                    <TH>Gün</TH>
                    <TH>Mağaza</TH>
                    <TH numeric>Net</TH>
                    <TH numeric>Fiş</TH>
                    <TH>Kaynak</TH>
                    <TH />
                  </tr>
                </THead>
                <tbody>
                  {recent.map((d) => (
                    <TR key={d.id}>
                      <TD className="whitespace-nowrap">
                        {formatDate(d.business_date)}
                        <p className="text-[11.5px] text-ink-3">{formatDateTime(d.submitted_at)}</p>
                      </TD>
                      <TD>{d.unit_code}</TD>
                      <TD numeric className="font-medium">{formatTL(d.net, 2)}</TD>
                      <TD numeric>{formatNumber(d.receipt_count)}</TD>
                      <TD>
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
