import Link from "next/link";
import { Download } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getAccruals } from "@/server/queries/rent";
import { approveAccruals } from "@/server/actions/rent";
import { formatDate, formatMonth, formatTL, formatTLCompact } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { ACCRUAL_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { Callout, EmptyState } from "@/components/ui/callout";
import { ActionForm } from "@/components/forms/action-form";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";

export const metadata = { title: "Ciro kirası" };

type Kind = "aylik" | "yil_sonu" | "denetim_farki";

export default async function RentPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("kira.gor");
  const sp = await searchParams;
  const kind = (["aylik", "yil_sonu", "denetim_farki"].includes(param(sp, "tur") ?? "") ? param(sp, "tur") : "aylik") as Kind;
  const { ids } = await getSelectedMallIds(user);
  const { months, month, list, totals } = await getAccruals(user, ids, kind, param(sp, "ay"));
  const canApprove = can(user.role, "kira.onayla");
  const overMin = list.filter((a) => a.additional_rent > 0).length;

  return (
    <>
      <PageHeader
        title="Ciro kirası"
        description="Sözleşmedeki asgari kira ve kademeli ciro kirası oranlarıyla hesaplanan tahakkuklar. Finans onayından sonra ERP aktarım dosyası alınır."
        actions={
          canApprove ? (
            <LinkButton href={`/api/erp?tur=${kind}${month ? `&ay=${month}` : ""}`} prefetch={false}>
              <Download className="size-4" aria-hidden /> ERP aktarım dosyası ({totals.approved})
            </LinkButton>
          ) : null
        }
      />
      <LinkTabs
        active={kind}
        items={[
          { key: "aylik", label: "Aylık tahakkuk", href: "?tur=aylik" },
          { key: "yil_sonu", label: "Yıl sonu mutabakatı", href: "?tur=yil_sonu" },
          { key: "denetim_farki", label: "Denetim farkları", href: "?tur=denetim_farki" },
        ]}
      />
      {kind === "aylik" ? (
        <FilterBar>
          <ParamSelect name="ay" label="Dönem" value={month ?? ""} options={months.map((m) => ({ value: m, label: formatMonth(m) }))} />
        </FilterBar>
      ) : null}
      <StatGrid className="mb-4">
        <Stat label="Toplam ödenecek kira" value={formatTLCompact(totals.payable)} hint={kind === "aylik" && month ? formatMonth(month) : undefined} />
        <Stat label="Asgari kiranın üstündeki ciro kirası" value={formatTLCompact(totals.extra)} hint={`${overMin} sözleşmede eşik aşıldı`} />
        <Stat label="Onay bekleyen" value={String(totals.draft)} />
        <Stat label="Onaylı / ERP'ye aktarılan" value={`${totals.approved} / ${totals.exported}`} />
      </StatGrid>
      {kind === "yil_sonu" ? (
        <Callout className="mb-4" title="Yıl sonu mutabakatı">
          Yıllık mutabakatlı sözleşmelerde ciro kirası yıllık toplam ciro üzerinden yeniden hesaplanır; yıl içinde aylık faturalanan tutar düşülerek fark tahakkuk edilir.
        </Callout>
      ) : null}
      {totals.draft > 0 && canApprove ? (
        <Card className="mb-4 px-5 py-4">
          <ActionForm action={approveAccruals} submitLabel={`${totals.draft} taslak tahakkuku onayla`}>
            <input type="hidden" name="kind" value={kind} />
            {month ? <input type="hidden" name="month" value={month} /> : null}
            <input type="hidden" name="mallIds" value={ids.join(",")} />
            <p className="text-[13px] text-ink-2">Onaylanan tahakkuklar değiştirilemez; düzeltme gerekirse ters kayıt ile yapılır. İşlem denetim izine yazılır.</p>
          </ActionForm>
        </Card>
      ) : null}
      <Card>
        {list.length === 0 ? (
          <EmptyState title="Bu dönemde tahakkuk yok" />
        ) : (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Dönem</TH>
                  <TH numeric>Matrah (ciro)</TH>
                  <TH numeric>Asgari kira</TH>
                  <TH numeric>Ciro kirası</TH>
                  <TH numeric>Ödenecek</TH>
                  <TH numeric>{kind === "aylik" ? "Asgari üstü" : "Fark tahakkuku"}</TH>
                  <TH>Durum</TH>
                </tr>
              </THead>
              <tbody>
                {list.map((a) => (
                  <TR key={a.id}>
                    <TD className="min-w-[200px]">
                      <Link href={`/magazalar/${a.unit_id}`} className="font-medium hover:underline hover:decoration-ink-3 hover:underline-offset-[3px]">
                        {a.brand}
                      </Link>
                      <p className="text-[12px] text-ink-3">
                        {a.mall} · {a.unit_code} · {a.contract_no}
                        {a.case_id ? (
                          <>
                            {" · "}
                            <Link href={`/vakalar/${a.case_id}`} className="text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
                              vaka #{a.case_id}
                            </Link>
                          </>
                        ) : null}
                      </p>
                    </TD>
                    <TD className="whitespace-nowrap text-ink-2">{kind === "aylik" ? formatMonth(a.period_start) : `${formatDate(a.period_start)} – ${formatDate(a.period_end)}`}</TD>
                    <TD numeric>{formatTL(a.turnover)}</TD>
                    <TD numeric>{formatTL(a.min_rent)}</TD>
                    <TD numeric>{formatTL(a.turnover_rent)}</TD>
                    <TD numeric className="font-medium">{formatTL(a.payable_rent)}</TD>
                    <TD numeric className={a.additional_rent > 0 ? "font-semibold text-ink" : "text-ink-3"}>{formatTL(Math.max(0, a.additional_rent - a.already_invoiced))}</TD>
                    <TD>
                      <Badge tone={a.status === "taslak" ? "warn" : a.status === "onaylandi" ? "brand" : "good"}>{ACCRUAL_STATUS_LABELS[a.status as keyof typeof ACCRUAL_STATUS_LABELS]}</Badge>
                      {a.erp_ref ? <p className="mt-0.5 text-[11.5px] text-ink-3">{a.erp_ref}</p> : null}
                    </TD>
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
