import { requirePermission } from "@/lib/auth/session";
import { getTenantEvidence } from "@/server/queries/portal";
import { submitEvidence } from "@/server/actions/portal";
import { formatDate, formatTL } from "@/lib/format";
import { addDays, todayIstanbul } from "@/lib/dates";
import { EVIDENCE_KIND_LABELS, EVIDENCE_SOURCE_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Callout, EmptyState } from "@/components/ui/callout";
import { EvidenceForm } from "@/components/forms/evidence-form";

export const metadata = { title: "Belgeler" };

export default async function EvidencePage() {
  const user = await requirePermission("belge.yukle");
  const { list, devices } = await getTenantEvidence(user);
  return (
    <>
      <PageHeader
        title="Belgeler"
        description="Z raporu ve banka POS gün sonu, beyanlarınızın doğruluğunu kanıtlar. Yazarkasa veya ERP entegrasyonu kurulduysa belgeler otomatik gelir; değilse buradan girebilirsiniz."
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_1.1fr]">
        <Card>
          <CardHeader title="Belge gir" />
          <CardBody>
            {devices.length ? <EvidenceForm action={submitEvidence} devices={devices} defaultDate={addDays(todayIstanbul(), -1)} /> : <p className="text-[13px] text-ink-3">Kayıtlı cihaz yok. AVM yönetimiyle iletişime geçin.</p>}
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Callout title="Neden belge?">
            Sözleşmenizdeki belge protokolü gereği beyan, Z raporu ve POS gün sonu ile karşılaştırılır. Tutarlı belgeler, ek denetim ve belge talebi ihtimalini azaltır.
          </Callout>
          <Card>
            <CardHeader title="Son 3 hafta" description={`${list.length} belge`} />
            {list.length ? (
              <TableWrap className="max-h-[560px] overflow-y-auto">
                <Table>
                  <THead className="sticky top-0">
                    <tr>
                      <TH>Gün</TH>
                      <TH>Tür</TH>
                      <TH>Cihaz</TH>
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
                        </TD>
                        <TD className="text-[12.5px] text-ink-2">
                          {e.unit_code} · {e.device ?? "—"}
                        </TD>
                        <TD numeric>{e.net_total != null ? formatTL(e.net_total, 2) : e.card_total != null ? `kart ${formatTL(e.card_total, 2)}` : "—"}</TD>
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
