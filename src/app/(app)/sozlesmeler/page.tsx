import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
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
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>Sözleşme</TH>
                <TH>Kiracı</TH>
                <TH>Süre</TH>
                <TH numeric>Asgari kira</TH>
                <TH>Ciro kirası</TH>
                <TH numeric>Eşik ciro</TH>
                <TH numeric>Son 12 ay ortalama</TH>
                <TH>Koşullar</TH>
              </tr>
            </THead>
            <tbody>
              {list.map((l) => {
                const bp = l.min_rent != null && l.tiers ? breakpoint(l.min_rent, l.tiers) : null;
                const avg = l.last12 / 12;
                return (
                  <TR key={l.id}>
                    <TD className="min-w-[180px]">
                      <Link href={`/sozlesmeler/${l.id}`} className="font-medium hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                        {l.contract_no}
                      </Link>
                      <p className="text-[12px] text-ink-3">
                        {l.brand} · {l.mall} · {l.unit_code}
                      </p>
                    </TD>
                    <TD className="max-w-[220px] text-ink-2">{l.tenant}</TD>
                    <TD className={l.end_date < soon ? "whitespace-nowrap font-medium text-serious" : "whitespace-nowrap text-ink-2"}>
                      {formatDate(l.start_date)} – {formatDate(l.end_date)}
                    </TD>
                    <TD numeric>{formatTL(l.min_rent)}</TD>
                    <TD className="whitespace-nowrap">{l.tiers?.map((t) => formatPercent(t.rate)).join(" → ")}</TD>
                    <TD numeric>{bp != null ? formatTL(bp) : "—"}</TD>
                    <TD numeric className={bp != null && avg >= bp ? "font-medium text-ink" : "text-ink-3"}>{formatTL(avg)}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        <Badge>{l.reconciliation === "yillik" ? "Yıllık mutabakat" : "Aylık"}</Badge>
                        {l.document_protocol ? <Badge tone="brand">Z/POS protokolü</Badge> : null}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>
        </TableWrap>
      </Card>
      <p className="mt-3 text-[12px] text-ink-3">Ortalaması eşiğin üzerindeki sözleşmelerde eksik beyan doğrudan kira kaybına dönüşür; denetim önceliği bu yüzden kira kaybıyla ağırlıklandırılır.</p>
    </>
  );
}
