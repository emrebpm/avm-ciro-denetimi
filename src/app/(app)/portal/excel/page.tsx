import { Download } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getIngestBatches } from "@/server/queries/portal";
import { confirmBatch, uploadExcel } from "@/server/actions/portal";
import { withScope } from "@/db/scoped";
import { rows } from "@/server/queries/common";
import { sql } from "drizzle-orm";
import { formatDateTime, formatNumber, formatTL } from "@/lib/format";
import { PERIOD_LABELS, periodLabel, type PeriodType } from "@/domain/periods";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { UploadForm } from "@/components/forms/upload-form";
import { DecisionForm } from "@/components/forms/decision-form";

export const metadata = { title: "Excel ile yükleme" };

const STATUS: Record<string, { label: string; tone: "warn" | "good" | "neutral" | "critical" | "brand" }> = {
  onizleme: { label: "Onay bekliyor", tone: "warn" },
  onaylandi: { label: "Onaylandı", tone: "good" },
  islendi: { label: "İşlendi", tone: "good" },
  reddedildi: { label: "İptal edildi", tone: "neutral" },
  hatali: { label: "Beyan kaydedilmedi", tone: "critical" },
};

export default async function ExcelPage() {
  const user = await requirePermission("beyan.toplu");
  const batches = await getIngestBatches(user);
  const pending = batches.find((b) => b.status === "onizleme");
  const preview = pending
    ? await withScope(user.scope, (tx) => rows<{ payload: Record<string, number | string> }>(tx, sql`select payload from raw_records where batch_id = ${pending.id} order by id limit 50`))
    : [];

  return (
    <>
      <PageHeader
        title="Excel ile yükleme"
        actions={
          <LinkButton href="/api/portal/sablon" prefetch={false}>
            <Download className="size-4" aria-hidden /> Şablonu indir
          </LinkButton>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_1.3fr]">
        <Card>
          <CardHeader title="1. Dosyayı yükleyin" />
          <CardBody>
            <UploadForm action={uploadExcel} accept=".xlsx" label="Beyan dosyasını seçin (.xlsx)" limit="En fazla 5 MB · 500 satır" pendingBatchId={pending?.id ?? null} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="2. Önizleme ve onay" description={pending ? `${pending.file_name} · ${formatDateTime(pending.created_at)}` : "Onay bekleyen yükleme yok"} />
          {pending ? (
            <CardBody className="space-y-4">
              <div className="flex flex-wrap gap-2 text-[13px]">
                <Badge tone="good">{formatNumber(pending.valid_count)} geçerli satır</Badge>
                {pending.error_count ? <Badge tone="critical">{formatNumber(pending.error_count)} hata</Badge> : null}
              </div>
              {pending.errors.length ? (
                <Callout tone="critical" title="Hatalı satırlar işlenmez">
                  <ul className="mt-1 space-y-0.5">
                    {pending.errors.slice(0, 10).map((e, i) => (
                      <li key={i}>
                        Satır {e.row}: {e.message}
                      </li>
                    ))}
                  </ul>
                </Callout>
              ) : null}
              <TableWrap className="max-h-72 overflow-y-auto rounded-[var(--radius-control)] border border-line">
                <Table>
                  <THead className="sticky top-0">
                    <tr>
                      <TH>Satır</TH>
                      <TH>Birim</TH>
                      <TH>Dönem</TH>
                      <TH numeric>Net</TH>
                      <TH numeric>KDV</TH>
                      <TH numeric>Fiş</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {preview.map((p, i) => (
                      <TR key={i}>
                        <TD>{p.payload.row}</TD>
                        <TD>{p.payload.birimKodu}</TD>
                        <TD>
                          {periodLabel(p.payload.donemTuru as PeriodType, String(p.payload.donem))}
                          {p.payload.donemTuru !== "aylik" ? <span className="ml-1.5 text-[11.5px] text-ink-3">{PERIOD_LABELS[p.payload.donemTuru as PeriodType]}</span> : null}
                        </TD>
                        <TD numeric>{formatTL(Number(p.payload.net), 2)}</TD>
                        <TD numeric>{formatTL(Number(p.payload.kdv), 2)}</TD>
                        <TD numeric>{p.payload.fisAdedi}</TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
              <p className="text-[12.5px] text-ink-3">Önizlemede birim, sözleşme kapsamı, dönemin açık olması ve dönemin daha önce beyan edilmemiş olması denetlendi. Onayda aynı kurallar yeniden uygulanır.</p>
              <DecisionForm action={confirmBatch} hidden={{ batchId: pending.id }} approveLabel={`${pending.valid_count} beyanı gönder`} rejectLabel="İptal et" notePlaceholder="Not (isteğe bağlı)" />
            </CardBody>
          ) : (
            <CardBody className="text-[13px] text-ink-3">Dosya yüklediğinizde satırlar burada listelenir.</CardBody>
          )}
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader title="Yükleme geçmişi" />
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>Zaman</TH>
                <TH>Dosya</TH>
                <TH>Durum</TH>
                <TH numeric>Geçerli / kaydedilen</TH>
                <TH numeric>Reddedilen</TH>
                <TH>Not</TH>
              </tr>
            </THead>
            <tbody>
              {batches.map((b) => (
                <TR key={b.id}>
                  <TD className="whitespace-nowrap">{formatDateTime(b.created_at)}</TD>
                  <TD className="max-w-[260px]"><span className="block truncate" title={b.file_name ?? undefined}>{b.file_name}</span></TD>
                  <TD>
                    <Badge tone={STATUS[b.status]?.tone ?? "neutral"}>{STATUS[b.status]?.label ?? b.status}</Badge>
                  </TD>
                  <TD numeric>{formatNumber(b.valid_count)}</TD>
                  <TD numeric>{formatNumber(b.error_count)}</TD>
                  <TD className="w-[38%] max-w-0 text-[12.5px] text-ink-3">
                    <span className="block truncate" title={b.errors.map((e) => `Satır ${e.row}: ${e.message}`).join("\n")}>
                      {b.errors[0] ? `Satır ${b.errors[0].row}: ${b.errors[0].message}` : "—"}
                    </span>
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      </Card>
    </>
  );
}
