import Link from "next/link";
import { Search } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getUnitList } from "@/server/queries/units";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { floorLabel } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { RiskBadge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { addMonths, todayIstanbul } from "@/lib/dates";

export const metadata = { title: "Mağazalar" };

export default async function UnitsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("magaza.gor");
  const sp = await searchParams;
  const q = param(sp, "q") ?? "";
  const { ids } = await getSelectedMallIds(user);
  const { month, list } = await getUnitList(user, ids, q);
  const soon = addMonths(todayIstanbul(), 6);
  const occupied = list.filter((r) => r.brand).length;

  return (
    <>
      <PageHeader
        title="Mağazalar"
        description={`${list.length} birim · ${occupied} dolu · ciro ve risk ${formatMonth(month)} için`}
        actions={
          <form action="/magazalar" className="relative">
            <label>
              <span className="sr-only">Mağaza ara</span>
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <input name="q" defaultValue={q} placeholder="Marka, kiracı veya birim" className="h-9 w-64 rounded-[var(--radius-control)] border border-line-strong bg-surface pr-3 pl-8 text-sm focus:border-brand-500 focus:outline-none" />
            </label>
          </form>
        }
      />
      <Card>
        {list.length === 0 ? (
          <EmptyState title="Sonuç yok" />
        ) : (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Birim</TH>
                  <TH numeric>Net m²</TH>
                  <TH numeric>{formatMonth(month, true)} ciro</TH>
                  <TH numeric>Geçen yıla göre</TH>
                  <TH numeric>m² verimi</TH>
                  <TH numeric>Z kapsamı</TH>
                  <TH>Risk</TH>
                  <TH>Sözleşme bitişi</TH>
                </tr>
              </THead>
              <tbody>
                {list.map((r) => (
                  <TR key={r.unit_id}>
                    <TD className="min-w-[200px]">
                      <Link href={`/magazalar/${r.unit_id}`} className="font-medium text-ink hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                        {r.brand ?? "Boş birim"}
                      </Link>
                      <p className="text-[12px] text-ink-3">{r.category ?? "—"}</p>
                    </TD>
                    <TD>
                      <span className="text-ink-2">{r.unit_code}</span>
                      <p className="text-[12px] text-ink-3">
                        {r.mall} · {floorLabel(r.floor)}
                      </p>
                    </TD>
                    <TD numeric>{formatNumber(r.net_m2)}</TD>
                    <TD numeric className="font-medium">{r.net ? formatTL(r.net) : "—"}</TD>
                    <TD numeric>{r.net_ly ? formatPercent(r.net / r.net_ly - 1, 1, true) : "—"}</TD>
                    <TD numeric>{r.per_m2 ? formatTL(r.per_m2) : "—"}</TD>
                    <TD numeric>{formatPercent(r.evidence_share, 0)}</TD>
                    <TD>{r.probability != null ? <RiskBadge probability={r.probability} /> : <span className="text-ink-3">—</span>}</TD>
                    <TD className={r.lease_end && r.lease_end < soon ? "font-medium text-serious" : "text-ink-2"}>{formatDate(r.lease_end)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>
    </>
  );
}
