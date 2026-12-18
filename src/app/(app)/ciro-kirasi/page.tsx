import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { ACCRUAL_KINDS, approvalHash, getAccruals, getErpBatches, needsAuditRecalc, type AccrualKind } from "@/server/queries/rent";
import { approveAccruals, prepareErpBatch, recalcMonth, rejectAccrual, reverseAccrualAction, updateErpBatch } from "@/server/actions/rent";
import { billable } from "@/server/services/accruals";
import { ERP_STATUS_LABELS } from "@/server/services/erp";
import { ApproveBox, BatchStep, RowActions } from "@/components/forms/rent-forms";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { formatDate, formatDateTime, formatMonth, formatPeriod, formatTL, formatTLCompact } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { ACCRUAL_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { SummaryStrip } from "@/components/ui/summary-strip";
import { Badge } from "@/components/ui/badge";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Callout, EmptyState } from "@/components/ui/callout";
import { ActionForm } from "@/components/forms/action-form";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { HowCalc } from "@/components/ui/how-calc";
import { describePenalty } from "@/domain/penalty";

export const metadata = { title: "Ciro kirası" };

const KIND_LABEL: Record<AccrualKind, string> = { aylik: "aylık", yil_sonu: "yıl sonu", denetim_farki: "denetim farkları", duzeltme: "düzeltme ve ters kayıt" };
const ORIGIN_LABEL: Record<string, string> = { beyan: "beyandan", duzeltme: "beyan düzeltmesi", vaka: "vaka kararı", mutabakat: "ciro yeniden hesaplama", ters_kayit: "ters kayıt", yil_sonu: "yıl sonu", yeniden_hesap: "yeniden hesap" };

export default async function RentPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("kira.gor");
  const sp = await searchParams;
  const kind = (ACCRUAL_KINDS.includes((param(sp, "tur") ?? "") as AccrualKind) ? param(sp, "tur") : "aylik") as AccrualKind;
  const { ids } = await getSelectedMallIds(user);
  const { months, month, list, totals } = await getAccruals(user, ids, kind, param(sp, "ay"));
  const canApprove = can(user.role, "kira.onayla");
  const canSeeCase = can(user.role, "denetim.gor") || canApprove;
  const batches = canApprove ? await getErpBatches(user, ids, kind) : [];
  const overMin = list.filter((a) => a.additional_rent > 0).length;
  const missing = list.filter((a) => a.declaration_missing && a.status === "taslak");
  const openCaseDrafts = list.filter((a) => a.status === "taslak" && !a.declaration_missing && !needsAuditRecalc(a) && a.open_case_id);
  const scopeLabel = `${[...new Set(list.map((a) => a.mall))].join(", ") || "Seçili AVM'ler"} · ${kind === "aylik" && month ? formatMonth(month) : KIND_LABEL[kind]}`;
  const penalized = list.filter((a) => a.penalty && (a.penalty.amount == null || a.penalty.amount > 0));
  const penaltySum = penalized.reduce((s, a) => s + (a.penalty?.amount ?? 0), 0);
  const yearlyRows = list.filter((a) => a.reconciliation === "yillik" && a.kind === "aylik" && !a.declaration_missing);
  const carried = yearlyRows.reduce((s, a) => s + Math.max(0, a.turnover_rent - a.min_rent), 0);
  const lastClosed = `${addMonths(todayIstanbul(), -1).slice(0, 7)}-01`;
  const recalcMonths = [...new Set([lastClosed, ...months])].sort().reverse().slice(0, 13);

  return (
    <>
      <PageHeader
        title="Ciro kirası"
        description="Tahakkuk defteri: beyan, düzeltme, yıl sonu, vaka ve ciro yeniden hesaplama aynı deftere yazılır. Onaylı kayıt değişmez; fark ayrı satır olur."
      />
      <LinkTabs
        active={kind}
        items={[
          { key: "aylik", label: "Aylık tahakkuk", href: "?tur=aylik" },
          { key: "yil_sonu", label: "Yıl sonu mutabakatı", href: "?tur=yil_sonu" },
          { key: "denetim_farki", label: "Denetim farkları", href: "?tur=denetim_farki" },
          { key: "duzeltme", label: "Düzeltme ve ters kayıt", href: "?tur=duzeltme" },
        ]}
      />
      {kind === "aylik" ? (
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <FilterBar>
            <ParamSelect name="ay" label="Dönem" value={month ?? ""} options={months.map((m) => ({ value: m, label: formatMonth(m) }))} />
          </FilterBar>
          {canApprove ? (
            <details className="group relative">
              <summary className={buttonClass("secondary", "md", "list-none [&::-webkit-details-marker]:hidden")}>
                <RefreshCw aria-hidden />
                Dönemi yeniden hesapla
              </summary>
              <div className="absolute right-0 z-20 mt-2 w-[340px] rounded-[3px] border border-line bg-surface p-4 shadow-[var(--shadow-pop)]">
                <ActionForm action={recalcMonth} submitLabel="Yeniden hesapla" resetOnSuccess={false}>
                  <input type="hidden" name="mallIds" value={ids.join(",")} />
                  <label className="block text-[12.5px] text-ink-3">
                    Kapanmış ay
                    <select name="month" defaultValue={month ?? lastClosed} className="mt-1 h-8 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-[13px] text-ink">
                      {recalcMonths.map((m) => (
                        <option key={m} value={m}>
                          {formatMonth(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-[12px] text-ink-3">Beyanı gelen taslaklar güncellenir. Eksik dönemler &quot;beyan bekleniyor&quot; durumuna alınır. Onaylı tutarlardaki fark ayrı düzeltme kaydına yazılır. Kapanmış yıllarda yıl sonu hesabı da güncellenir.</p>
                </ActionForm>
              </div>
            </details>
          ) : null}
        </div>
      ) : null}
      {/* Onay yetkisi olan için asıl iş onaylanacak tutardır: büyük kartta önce o, dönem özeti altında küçük şeritte. */}
      {totals.draft > 0 && canApprove ? (
        <Card className="mb-4 border-brand-200 px-4 py-4 sm:px-6 sm:py-5">
          <ApproveBox
            action={approveAccruals}
            kind={kind}
            month={kind === "aylik" ? month : null}
            mallIds={ids.join(",")}
            scopeLabel={scopeLabel}
            totals={totals}
            openCases={openCaseDrafts.map((a) => `${a.brand} ${a.unit_code}, vaka #${a.open_case_id}`)}
            missing={missing.length}
          />
        </Card>
      ) : null}
      <SummaryStrip
        className="mb-4"
        title={kind === "aylik" ? "Dönem özeti" : "Özet"}
        meta={scopeLabel}
        items={[
          { label: "Toplam ödenecek kira", explain: <HowCalc topic="ciro_kirasi" />, value: formatTLCompact(totals.payable), hint: `${totals.contracts} sözleşme · ${list.length} satır` },
          {
            label: kind === "aylik" ? "Asgari kiranın üstündeki ciro kirası" : "Faturalanacak fark (işaretli)",
            value: formatTLCompact(totals.extra),
            hint: kind === "aylik" ? [`${overMin} sözleşmede eşik aşıldı`, carried > 0 ? `Yıl sonuna devreden ${formatTLCompact(carried)}` : null] : "Yıl sonunda önceki faturalar düşülmüştür",
          },
          { label: "Onay bekleyen", value: String(totals.draft), tone: totals.draft > 0 ? "warn" : undefined, hint: totals.missing ? `${totals.missing} sözleşmede beyan bekleniyor` : "Beyanı gelen taslaklar" },
          {
            label: "ERP'ye aktarılan",
            value: String(totals.exported),
            hint: [`onaylı ${totals.approved} · partide ${totals.inBatch}`, totals.approved ? `${formatTL(totals.approvedSum + totals.approvedPenalty)} partiye alınmayı bekliyor` : "Tahsilat bilgisi ERP'den gelir"],
          },
          ...(kind === "aylik"
            ? [{ label: "Geç beyan cezası", value: formatTLCompact(penaltySum), hint: penalized.length ? `${penalized.length} sözleşmede · sözleşmedeki ceza maddesine göre` : "Bu dönemde geç beyan yok" }]
            : []),
        ]}
      />
      {kind === "yil_sonu" ? (
        <Callout className="mb-4" title="Yıl sonu mutabakatı">
          Yıllık mutabakatlı sözleşmede ciro kirası yıllık matrah üzerinden hesaplanır. &quot;Fark&quot; sütunu ödenecek yıllık kiradan yılın asgari kirası (ERP&apos;nin sözleşme faturası keser) ve yıl içinde bu sistemden faturalanan ek kira düşülerek bulunur ve ERP dosyasına aynen yazılır; eksi tutar kiracıya alacaktır.
        </Callout>
      ) : null}
      {kind === "duzeltme" ? (
        <Callout className="mb-4" title="Düzeltme ve ters kayıt">
          Onaylı ya da ERP&apos;ye aktarılmış kaydın sonradan değişen tutarı burada artı veya eksi satır olarak onaya gelir: beyan düzeltmesi, yeniden hesaplama ve ters kayıt. Her satır bağlı olduğu özgün tahakkuku gösterir.
        </Callout>
      ) : null}
      {missing.length ? (
        <Callout className="mb-4" tone="warn" title={`${missing.length} sözleşmede beyan bekleniyor`}>
          {missing.map((a) => `${a.brand} ${a.unit_code}`).join(", ")}: asgari kira ({formatTL(missing.reduce((s, a) => s + a.min_rent, 0))}) listede; ciro kirası beyan gelince kendiliğinden hesaplanır.
        </Callout>
      ) : null}
      {canApprove && (totals.approved > 0 || batches.length) ? (
        <Card className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <div>
              <p className="text-[13px] font-semibold">ERP partileri</p>
              <p className="text-[12px] text-ink-3">Dosya hazırlanınca satırlar ve SHA-256 özeti sabitlenir; yeniden indirme aynı dosyayı verir. Adımlar: hazır → iletildi → kabul / kısmi / ret.</p>
            </div>
            {totals.approved > 0 ? (
              <ActionForm action={prepareErpBatch} submitLabel={`ERP dosyasını hazırla (${totals.approved} satır · ${formatTL(totals.approvedSum + totals.approvedPenalty)})`} resetOnSuccess={false}>
                <input type="hidden" name="kind" value={kind} />
                {kind === "aylik" && month ? <input type="hidden" name="month" value={month} /> : null}
                <input type="hidden" name="mallIds" value={ids.join(",")} />
              </ActionForm>
            ) : null}
          </div>
          {batches.length ? (
            <ul className="divide-y divide-line text-[13px]">
              {batches.map((b) => (
                <li key={b.id} className="space-y-2 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="code text-[12.5px] font-medium">{b.ref}</span>
                    <Badge tone={b.status === "kabul" ? "good" : b.status === "ret" ? "critical" : b.status === "kismi" ? "warn" : b.status === "iptal" ? "neutral" : "brand"}>{ERP_STATUS_LABELS[b.status]}</Badge>
                    <span className="text-ink-3">
                      {b.mall} · {b.row_count} satır · {formatTL(b.total)} · {formatDateTime(b.created_at)}
                      {b.created_by_name ? ` · ${b.created_by_name}` : ""}
                    </span>
                    <span className="font-mono text-[11.5px] text-ink-3" title={`SHA-256 ${b.sha256}`}>
                      özet {b.sha256.slice(0, 8)}
                    </span>
                    {b.receiver_ref ? <span className="text-ink-2">ERP fiş no {b.receiver_ref}</span> : null}
                    {b.rejected_ids?.length ? <span className="text-critical">Reddedilen: #{b.rejected_ids.join(", #")}</span> : null}
                    <a href={`/api/erp?parti=${encodeURIComponent(b.ref)}`} className="ml-auto font-medium text-brand-500 underline decoration-brand-200 underline-offset-[3px] hover:decoration-brand-500">
                      Dosyayı indir
                    </a>
                  </div>
                  <BatchStep key={`${b.id}-${b.status}`} action={updateErpBatch} id={b.id} status={b.status} sha={b.sha256} />
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}
      <Card>
        {list.length === 0 ? (
          <EmptyState title={kind === "duzeltme" ? "Düzeltme ya da ters kayıt yok" : "Bu dönemde tahakkuk yok"} />
        ) : (
          <TableWrap label="Tahakkuk listesi" sortable sticky pageSize={25}>
            <Table>
              <THead>
                <tr>
                  <TH className="lg:left-0 lg:z-[3]! lg:shadow-[inset_-1px_-1px_0_var(--color-line-strong)]!">Mağaza</TH>
                  {kind === "aylik" ? null : <TH>Dönem</TH>}
                  <TH numeric>Matrah (ciro)</TH>
                  <TH numeric>Asgari kira</TH>
                  <TH numeric>Ciro kirası</TH>
                  <TH numeric>Ödenecek</TH>
                  {kind === "yil_sonu" ? <TH numeric>Faturalanan</TH> : null}
                  <TH numeric className="leading-tight whitespace-normal">{kind === "aylik" ? "Asgari üstü" : "Faturalanacak"}</TH>
                  {kind === "aylik" ? <TH numeric className="leading-tight whitespace-normal">Geç beyan cezası</TH> : null}
                  <TH>Durum</TH>
                  {canApprove ? <TH className="text-right">İşlem</TH> : null}
                </tr>
              </THead>
              <tbody>
                {list.map((a) => (
                  <TR key={a.id}>
                    <TD className="min-w-[210px] lg:sticky lg:left-0 lg:z-[1] lg:bg-surface lg:shadow-[inset_-1px_0_0_var(--color-line-soft)]">
                      <Link href={`/magazalar/${a.unit_id}`} className="font-medium text-brand-500 hover:underline hover:underline-offset-[3px]">
                        {a.brand}
                      </Link>
                      <p className="text-[12px] text-ink-3">
                        {a.mall} · {a.unit_code} · {a.contract_no} · #{a.id}
                        {a.case_id ? (
                          <>
                            {" · "}
                            {canSeeCase ? (
                              <Link href={`/vakalar/${a.case_id}`} className="text-brand-500 underline decoration-brand-200 underline-offset-[3px] hover:decoration-brand-500">
                                vaka #{a.case_id}
                              </Link>
                            ) : (
                              `vaka #${a.case_id}`
                            )}
                          </>
                        ) : null}
                      </p>
                      {a.reconciliation === "yillik" && a.kind === "aylik" ? (
                        <p className="mt-0.5 text-[11.5px] text-brand-600">
                          Yıllık mutabakat · yıl sonuna devreden {formatTL(Math.max(0, a.turnover_rent - a.min_rent))}
                        </p>
                      ) : null}
                      {a.ref_accrual_id || (a.origin && a.kind !== "aylik") ? (
                        <p className="mt-0.5 text-[11.5px] text-ink-3">
                          {a.origin ? `Kaynak: ${ORIGIN_LABEL[a.origin] ?? a.origin}` : ""}
                          {a.ref_accrual_id ? ` · bağlı kayıt #${a.ref_accrual_id}` : ""}
                        </p>
                      ) : null}
                      {a.note && a.kind !== "aylik" ? <p className="mt-0.5 max-w-[360px] text-[11.5px] text-ink-3">{a.note}</p> : null}
                    </TD>
                    {kind === "aylik" ? null : (
                      <TD className="whitespace-nowrap text-ink-2" title={`${formatDate(a.period_start)} – ${formatDate(a.period_end)}`}>
                        {periodCell(a.period_start, a.period_end)}
                      </TD>
                    )}
                    <TD numeric className={a.declaration_missing ? "text-[12.5px] text-critical" : undefined}>{a.declaration_missing ? "Beyan yok" : formatTL(a.turnover)}</TD>
                    <TD numeric>{formatTL(a.min_rent)}</TD>
                    <TD numeric className={a.declaration_missing ? "text-[12.5px] text-ink-3" : undefined}>{a.declaration_missing ? "Beyan bekliyor" : formatTL(a.turnover_rent)}</TD>
                    <TD numeric className="font-medium">{formatTL(a.payable_rent)}</TD>
                    {kind === "yil_sonu" ? <TD numeric className="text-ink-2">{formatTL(a.already_invoiced)}</TD> : null}
                    <TD numeric className={billable(a) !== 0 ? `font-semibold ${billable(a) < 0 ? "text-good" : "text-ink"}` : "text-ink-3"}>{formatTL(billable(a))}</TD>
                    {kind === "aylik" ? <PenaltyCell p={a.penalty} /> : null}
                    <TD className="whitespace-nowrap">
                      {a.declaration_missing && a.status === "taslak" ? (
                        <Badge tone="critical">Beyan bekleniyor</Badge>
                      ) : (
                        <Badge tone={a.status === "taslak" ? "warn" : a.status === "onaylandi" ? "brand" : "good"}>
                          {a.status === "onaylandi" && a.erp_batch_id ? "Partide" : ACCRUAL_STATUS_LABELS[a.status as keyof typeof ACCRUAL_STATUS_LABELS]}
                        </Badge>
                      )}
                      {a.open_case_id && a.status === "taslak" ? <p className="mt-0.5 text-[11.5px] text-warn">Açık vaka #{a.open_case_id}</p> : null}
                      {needsAuditRecalc(a) ? <p className="mt-0.5 text-[11.5px] text-warn">Yeniden hesaplama gerekiyor</p> : null}
                      {a.erp_ref ? <p className="mt-0.5 text-[11.5px] text-ink-3">{a.erp_ref}</p> : null}
                    </TD>
                    {canApprove ? (
                      <TD className="text-right">
                        {a.declaration_missing || (a.status === "onaylandi" && a.erp_batch_id) ? null : (
                          <RowActions key={`${a.id}-${a.status}-${a.erp_batch_id ?? ""}`} id={a.id} status={a.status} kind={a.kind} approvalBlocked={needsAuditRecalc(a)} fingerprint={a.status === "taslak" ? approvalHash([a]) : undefined} approve={approveAccruals} reject={rejectAccrual} reverse={reverseAccrualAction} />
                        )}
                      </TD>
                    ) : null}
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

/** Tam ay sınırlarındaki dönem kısa yazılır ("2025 yılı", "Tem–Eyl 2026"); gün içeren dönem tarih aralığıyla kalır. */
function periodCell(start: string, end: string) {
  const e = new Date(`${end.slice(0, 10)}T00:00:00Z`);
  e.setUTCDate(e.getUTCDate() + 1);
  const wholeMonths = start.slice(8, 10) === "01" && e.getUTCDate() === 1;
  return wholeMonths ? formatPeriod(start.slice(0, 10), end.slice(0, 10)) : `${formatDate(start)} – ${formatDate(end)}`;
}

function PenaltyCell({ p }: { p: import("@/server/services/penalty").AccrualPenalty | null }) {
  if (!p || p.terms.method === "yok") return <TD numeric className="text-ink-3" title="Sözleşmede geç beyan cezası yok">—</TD>;
  const title = `${describePenalty(p.terms)} · son gün ${formatDate(p.due)}`;
  if (p.daysLate === 0) return <TD numeric className="text-ink-3" title={title}>—</TD>;
  return (
    <TD numeric title={title}>
      {p.amount == null ? <span className="text-[12.5px] text-ink-3">Beyan gelince</span> : p.amount > 0 ? <span className="font-medium text-serious">{formatTL(p.amount)}</span> : <span className="text-ink-3">{formatTL(0)}</span>}
      <span className="block text-[11.5px] text-ink-3">
        {p.daysLate} gün geç{p.amount === 0 ? " · hoşgörüde" : ""}
        {p.capped ? " · üst sınır" : ""}
      </span>
    </TD>
  );
}
