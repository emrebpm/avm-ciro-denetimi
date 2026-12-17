import { requirePermission } from "@/lib/auth/session";
import Link from "next/link";
import { EVIDENCE_PAGE, getTenantEvidence } from "@/server/queries/portal";
import type { SearchParams } from "@/lib/utils";
import { submitEvidence } from "@/server/actions/portal";
import { formatDate, formatNumber, formatTL } from "@/lib/format";
import { addDays, todayIstanbul } from "@/lib/dates";
import { EVIDENCE_KIND_LABELS, EVIDENCE_SOURCE_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Callout, EmptyState } from "@/components/ui/callout";
import { EvidenceForm } from "@/components/forms/evidence-form";

export const metadata = { title: "Belgeler" };

export default async function EvidencePage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("belge.yukle");
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(sp.sayfa) || 1));
  const { list, total, devices } = await getTenantEvidence(user, page);
  const pages = Math.max(1, Math.ceil(total / EVIDENCE_PAGE));
  const pageLink = (p: number) => (p === 1 ? "/portal/belgeler" : `/portal/belgeler?sayfa=${p}`);
  return (
    <>
      <PageHeader
        title="Belgeler"
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_1.1fr]">
        <Card>
          <CardHeader title="Belge gir" />
          <CardBody>
            {devices.length ? <EvidenceForm action={submitEvidence} devices={devices} defaultDate={addDays(todayIstanbul(), -1)} maxDate={todayIstanbul()} /> : <p className="text-[13px] text-ink-3">Kayıtlı cihaz yok. AVM yönetimiyle iletişime geçin.</p>}
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Callout title="Neden belge?">
            Sözleşmenizdeki belge protokolü gereği beyan, Z raporu ve POS gün sonu ile karşılaştırılır. Tutarlı belgeler, ek denetim ve belge talebi ihtimalini azaltır.
          </Callout>
          <Card>
            <CardHeader
              title="Son 3 hafta"
              description={`${formatNumber(total)} belge${pages > 1 ? ` · sayfa ${page} / ${pages}` : ""}`}
              actions={
                pages > 1 ? (
                  <div className="flex gap-3 text-[12.5px]">
                    {page > 1 ? <Link href={pageLink(page - 1)} className="underline underline-offset-2">Önceki</Link> : <span className="text-ink-3">Önceki</span>}
                    {page < pages ? <Link href={pageLink(page + 1)} className="underline underline-offset-2">Sonraki</Link> : <span className="text-ink-3">Sonraki</span>}
                  </div>
                ) : undefined
              }
            />
            {list.length ? (
              <TableWrap className="max-h-[560px] overflow-y-auto">
                <Table>
                  <THead className="sticky top-0">
                    <tr>
                      <TH>Gün</TH>
                      <TH>Tür, cihaz</TH>
                      <TH numeric>Tutar</TH>
                      <TH>Kaynak</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {list.map((e) => (
                      <TR key={e.id}>
                        <TD className="whitespace-nowrap">{formatDate(e.business_date)}</TD>
                        <TD>
                          {EVIDENCE_KIND_LABELS[e.kind] ?? e.kind}
                          {e.z_no ? <span className="text-ink-3"> #{e.z_no}</span> : null}
                          {e.file_id ? (
                            <a href={`/api/dosya/${e.file_id}`} className="ml-1.5 text-[12px] underline underline-offset-2" title={e.file_name ?? undefined}>
                              dosya
                            </a>
                          ) : null}
                          <span className="block text-[12px] text-ink-3">
                            {e.unit_code} · {e.device ?? "—"}
                          </span>
                        </TD>
                        <TD numeric className="whitespace-nowrap">{e.net_total != null ? formatTL(e.net_total, 2) : e.card_total != null ? `kart ${formatTL(e.card_total, 2)}` : "—"}</TD>
                        <TD>
                          <Badge tone={e.source === "api" ? "brand" : "neutral"}>{EVIDENCE_SOURCE_LABELS[e.source] ?? e.source}</Badge>
                        </TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
            ) : (
              <EmptyState title="Belge yok" />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
