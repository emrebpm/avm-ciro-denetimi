import { requirePermission } from "@/lib/auth/session";
import { getDeclaredPeriods, getOpenDeclarations, getPortalUnits, getRecentDeclarations, type DeclaredRow } from "@/server/queries/portal";
import { requestCorrection, submitDeclaration } from "@/server/actions/portal";
import { formatDate, formatDateTime, formatNumber, formatTL } from "@/lib/format";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { PERIOD_LABELS, periodDueDate, periodLabel } from "@/domain/periods";
import { SALES_SOURCE_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { DeclarationForm } from "@/components/forms/declaration-form";
import { CorrectionDialog } from "@/components/forms/correction-dialog";
import { describePenalty, termsOf } from "@/domain/penalty";

export const metadata = { title: "Beyan gir" };

export default async function DeclarePage() {
  const user = await requirePermission("beyan.gir");
  const [units, recent, open, declared] = await Promise.all([getPortalUnits(user), getRecentDeclarations(user), getOpenDeclarations(user), getDeclaredPeriods(user)]);
  const today = todayIstanbul();
  // İçinde bulunulan ayın beyanı ay bitince açılır (portal ana sayfasındaki kartla aynı kural).
  const thisMonth = monthStart(today);
  const upcoming = units.length
    ? { label: `${periodLabel("aylik", thisMonth)} aylık beyanı`, opensOn: addMonths(thisMonth, 1), due: periodDueDate("aylik", thisMonth, Math.min(...units.map((u) => u.due_day))) }
    : null;
  const target = (d: Omit<DeclaredRow, "version" | "is_late" | "submitted_at" | "pending_correction">) => ({
    id: d.id,
    label: `${d.unit_code} · ${periodLabel(d.period_type, d.period_start)}${d.period_type === "aylik" ? "" : ` ${PERIOD_LABELS[d.period_type].toLocaleLowerCase("tr-TR")}`} beyanı`,
    gross: d.gross,
    refunds: d.refunds,
    discounts: d.discounts,
    net: d.net,
    vat: d.vat,
    cash: d.cash,
    card: d.card,
    other: d.other,
    receipts: d.receipt_count,
  });
  // Geç beyan cezası sözleşmeye göre değişir: aynıysa tek satır, farklıysa mağaza başına.
  const penalties = [...new Map(units.map((u) => [u.unit_code, describePenalty(termsOf(u))])).entries()];
  const samePenalty = new Set(penalties.map(([, d]) => d)).size === 1;
  return (
    <>
      <PageHeader title="Beyan gir" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card>
          <CardHeader title="Yeni beyan" description="Aylık beyan her ay; 3 aylık ve yıllık beyan dönem sonunda" />
          <CardBody>
            <DeclarationForm
              action={submitDeclaration}
              correctionAction={requestCorrection}
              today={today}
              upcoming={upcoming}
              declared={declared.map((d) => ({ ...target(d), code: d.unit_code, type: d.period_type, start: d.period_start, submittedAt: d.submitted_at, version: d.version, isLate: d.is_late, pending: d.pending_correction }))}
              units={units.map((u) => ({ code: u.unit_code, from: u.lease_start, label: new Set(units.map((x) => x.brand)).size > 1 ? `${u.unit_code} · ${u.brand} · ${u.mall}` : `${u.unit_code} · ${u.mall}` }))}
              open={open.map((o) => ({
                code: o.unit_code,
                type: o.type,
                start: o.start,
                overdue: o.due < today,
                label: `${o.unit_code} · ${periodLabel(o.type, o.start)}${o.type === "aylik" ? "" : ` (${PERIOD_LABELS[o.type].toLocaleLowerCase("tr-TR")})`}`,
                due: formatDate(o.due),
              }))}
            />
            {penalties.length ? (
              <p className="mt-4 border-t border-line pt-3 text-[12.5px] text-ink-3">
                <span className="font-medium text-ink-2">Geç beyan cezası (sözleşmenize göre): </span>
                {samePenalty ? penalties[0][1] : penalties.map(([code, d]) => `${code}: ${d}`).join(" · ")}
              </p>
            ) : null}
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
                    <TH numeric className="hidden sm:table-cell xl:hidden 2xl:table-cell">Fiş</TH>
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
                      <TD numeric className="hidden sm:table-cell xl:hidden 2xl:table-cell">{formatNumber(d.receipt_count)}</TD>
                      <TD className="hidden sm:table-cell">
                        <div className="flex flex-wrap gap-1">
                          <Badge>{SALES_SOURCE_LABELS[d.source as keyof typeof SALES_SOURCE_LABELS]}</Badge>
                          {d.is_late ? <Badge tone="warn">Geç</Badge> : null}
                          {d.version > 1 ? <Badge tone="brand">v{d.version}</Badge> : null}
                        </div>
                      </TD>
                      <TD className="relative text-right whitespace-nowrap">
                        {d.pending_correction ? <Badge tone="warn">Düzeltme bekliyor</Badge> : <CorrectionDialog action={requestCorrection} target={target(d)} />}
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
