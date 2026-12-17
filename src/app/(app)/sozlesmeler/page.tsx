import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { NoDataYet } from "@/components/domain/getting-started";
import { getSelectedMallIds } from "@/server/context";
import { getLeases } from "@/server/queries/leases";
import { formatDate, formatPercent, formatTL } from "@/lib/format";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { breakpoint } from "@/domain/rent";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata = { title: "Sözleşmeler" };

export default async function LeasesPage() {
  const user = await requirePermission("sozlesme.gor");
  const { ids } = await getSelectedMallIds(user);
  const list = await getLeases(user, ids);
  const soon = addMonths(todayIstanbul(), 6);
  return (
    <>
      <PageHeader title="Sözleşmeler" description={`${list.length} kira sözleşmesi · güncel asgari kira ve ciro kirası kademeleri`} />
      <Card>
        {list.length === 0 ? (
          <NoDataYet what="sözleşme" canImport={can(user.role, "sozlesme.yonet")} />
        ) : (
          <TableWrap label="Sözleşme listesi" sortable sticky pageSize={25}>
            <Table>
              <THead>
                <tr>
                  <TH>Sözleşme</TH>
                  <TH>Birim</TH>
                  <TH>Kiracı unvanı</TH>
                  <TH>Bitiş</TH>
                  <TH numeric>Asgari kira</TH>
                  <TH>Ciro kirası</TH>
                  <TH numeric>Eşik ciro</TH>
                  <TH numeric className="leading-tight whitespace-normal" title="Son 12 ayda beyan edilen net ciro / beyan verilen ay sayısı">Ort. aylık ciro (12 ay)</TH>
                  <TH>Mutabakat</TH>
                </tr>
              </THead>
              <tbody>
                {list.map((l) => {
                  const bp = l.min_rent != null && l.tiers ? breakpoint(l.min_rent, l.tiers) : null;
                  const avg = l.months12 ? l.last12 / l.months12 : null;
                  return (
                    <TR key={l.id}>
                      <TD className="whitespace-nowrap">
                        <Link href={`/sozlesmeler/${l.id}`} className="font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
                          {l.contract_no}
                        </Link>
                      </TD>
                      <TD className="whitespace-nowrap" title={l.mall}>
                        <span className="code text-ink-2">{l.unit_code}</span> <span className="text-ink-3">·</span> {l.brand}
                      </TD>
                      <TD className="w-[22%] max-w-0 text-ink-2">
                        <span className="block truncate" title={l.tenant}>{l.tenant}</span>
                      </TD>
                      <TD className={l.end_date < soon ? "num whitespace-nowrap font-medium text-serious" : "num whitespace-nowrap text-ink-2"} title={`${formatDate(l.start_date)} – ${formatDate(l.end_date)}`}>
                        {formatDate(l.end_date)}
                      </TD>
                      <TD numeric>{formatTL(l.min_rent)}</TD>
                      <TD className="whitespace-nowrap">{l.tiers?.map((t) => formatPercent(t.rate)).join(" → ")}</TD>
                      <TD numeric>{bp != null ? formatTL(bp) : "—"}</TD>
                      <TD numeric className={bp != null && avg != null && avg >= bp ? "font-medium text-ink" : "text-ink-3"}>
                        {formatTL(avg)}
                        {l.months12 && l.months12 < 12 ? <span className="ml-1 text-[11.5px] text-ink-3">({l.months12} ay)</span> : null}
                      </TD>
                      <TD className="whitespace-nowrap text-ink-2">
                        {l.reconciliation === "yillik" ? "Yıllık" : "Aylık"}
                        {l.document_protocol ? <Badge tone="brand" className="ml-1.5" title="Z raporu ve POS verisi paylaşım protokolü">Z/POS</Badge> : null}
                      </TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>
      <p className="mt-3 text-[12px] text-ink-3">Kırmızı bitiş tarihi: sözleşme 6 ay içinde sona eriyor. Ortalama, beyan verilen aylara bölünür. Ortalaması eşiğin üzerindeki sözleşmelerde eksik beyan doğrudan kira etkisine dönüşür; denetim önceliği bu yüzden kira etkisiyle ağırlıklandırılır.</p>
    </>
  );
}
