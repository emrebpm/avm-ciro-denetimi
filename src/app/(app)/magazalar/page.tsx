import Link from "next/link";
import { Download, Search } from "lucide-react";
import { can } from "@/lib/auth/rbac";
import { NoDataYet } from "@/components/domain/getting-started";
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
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { LinkButton } from "@/components/ui/button";

export const metadata = { title: "Mağazalar" };

export default async function UnitsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("magaza.gor");
  const sp = await searchParams;
  const q = param(sp, "q") ?? "";
  const { ids } = await getSelectedMallIds(user);
  const { month, list: all } = await getUnitList(user, ids, q);
  const soon = addMonths(todayIstanbul(), 6);
  const cat = param(sp, "kategori") ?? "";
  const floor = param(sp, "kat") ?? "";
  const risk = param(sp, "risk") ?? "";
  const list = all.filter(
    (r) =>
      (!cat || r.category === cat) &&
      (!floor || String(r.floor) === floor) &&
      (!risk || (risk === "inceleme" ? (r.probability ?? 0) >= 30 : risk === "beyan_yok" ? !!r.brand && r.net == null : true)),
  );
  const occupied = list.filter((r) => r.brand).length;
  const singleMall = ids.length === 1;
  const categories = [...new Set(all.map((r) => r.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "tr"));
  const floors = [...new Set(all.map((r) => r.floor))].sort((a, b) => a - b);

  return (
    <>
      <PageHeader
        title="Mağazalar"
        description={`${list.length} birim · ${occupied} dolu · ciro ve risk ${formatMonth(month)} için`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
          <LinkButton
            href={`/api/disa-aktar/magazalar?${new URLSearchParams({ ...(q ? { q } : {}), ...(cat ? { kategori: cat } : {}), ...(floor ? { kat: floor } : {}), ...(risk ? { risk } : {}) }).toString()}`}
            prefetch={false}
            document
          >
            <Download className="size-4" aria-hidden /> Excel
          </LinkButton>
          <form action="/magazalar" className="relative">
            <label>
              <span className="sr-only">Mağaza ara</span>
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <input name="q" defaultValue={q} placeholder="Marka, kiracı veya birim" className="h-9 w-64 rounded-[var(--radius-control)] border border-line-strong bg-surface pr-3 pl-8 text-sm focus:border-brand-500 focus:outline-none" />
            </label>
          </form>
          </div>
        }
      />
      <FilterBar>
        <ParamSelect name="kategori" label="Kategori" value={cat} options={[{ value: "", label: "Tümü" }, ...categories.map((c) => ({ value: c, label: c }))]} />
        <ParamSelect name="kat" label="Kat" value={floor} options={[{ value: "", label: "Tümü" }, ...floors.map((f) => ({ value: String(f), label: floorLabel(f) }))]} />
        <ParamSelect
          name="risk"
          label="Durum"
          value={risk}
          options={[
            { value: "", label: "Tümü" },
            { value: "inceleme", label: "İncelenecek (puan ≥ 30)" },
            { value: "beyan_yok", label: "Beyanı gelmeyen" },
          ]}
        />
        {cat || floor || risk || q ? (
          <Link href="/magazalar" className="text-[13px] font-medium text-brand-500 underline decoration-brand-200 underline-offset-[3px] hover:decoration-brand-500">
            Filtreleri temizle
          </Link>
        ) : null}
      </FilterBar>
      <Card>
        {all.length === 0 ? (
          <NoDataYet what="mağaza" canImport={can(user.role, "sozlesme.yonet")} />
        ) : list.length === 0 ? (
          <EmptyState title="Bu filtrelerle mağaza yok">
            <Link href="/magazalar" className="underline">Filtreleri temizle</Link>
          </EmptyState>
        ) : (
          <TableWrap label="Mağaza listesi" sortable sticky pageSize={25}>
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
                      <Link href={`/magazalar/${r.unit_id}`} className="font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
                        {r.brand ?? "Boş birim"}
                      </Link>
                      <p className="text-[12px] text-ink-3">{r.category ?? "—"}</p>
                    </TD>
                    <TD className="whitespace-nowrap">
                      <span className="code text-ink-2">{r.unit_code}</span>
                      <p className="text-[12px] text-ink-3">
                        {singleMall ? floorLabel(r.floor) : `${r.mall} · ${floorLabel(r.floor)}`}
                      </p>
                    </TD>
                    <TD numeric>{formatNumber(r.net_m2)}</TD>
                    <TD numeric className={r.brand && r.net == null ? "text-[12.5px] text-critical" : "font-medium"}>{r.net != null ? formatTL(r.net) : r.brand ? "Beyan yok" : "—"}</TD>
                    <TD numeric>{r.net != null && r.net_ly ? formatPercent(r.net / r.net_ly - 1, 1, true) : "—"}</TD>
                    <TD numeric>{r.per_m2 ? formatTL(r.per_m2) : "—"}</TD>
                    <TD numeric>{formatPercent(r.evidence_share, 0)}</TD>
                    <TD data-sort={r.probability ?? undefined}>{r.probability != null ? <RiskBadge probability={r.probability} /> : <span className="text-ink-3">—</span>}</TD>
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
