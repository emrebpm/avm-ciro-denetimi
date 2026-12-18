import { notFound } from "next/navigation";
import { getCurrentUser, requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getReconciliation } from "@/server/queries/audit-tests";
import { deleteAuditDocument } from "@/server/actions/audit-tests";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL, formatTaxId } from "@/lib/format";
import { param, toId, type SearchParams } from "@/lib/utils";
import { DOC_KINDS, type DocKind } from "@/domain/reconciliation/documents";
import type { Basis } from "@/domain/reconciliation/recalc";
import type { ReceiptAnalysis } from "@/domain/reconciliation/receipts";
import { PageHeader, HeaderLinks } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Segmented } from "@/components/ui/tabs";
import { Badge, CertaintyBadge } from "@/components/ui/badge";
import { Callout, EmptyState } from "@/components/ui/callout";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { AccrualForm, AddDocumentForm, BankUploadForm, LeaseAuditForm, ReceiptUploadForm } from "@/components/forms/recon-forms";
import { getUnitTitle } from "@/server/queries/units";
import { possessive } from "@/lib/tr";
import { ParamSelect } from "@/components/filters/param-select";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const id = toId((await params).id);
  const name = user && id ? await getUnitTitle(user, id).catch(() => null) : null;
  return { title: name ? `${name} · Ciro yeniden hesaplama` : "Ciro yeniden hesaplama" };
}

const docLabel = (k: string) => (k in DOC_KINDS ? DOC_KINDS[k as DocKind].label : k);

export default async function ReconPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const unitId = toId((await params).id);
  if (!unitId) notFound();
  const sp = await searchParams;
  const basis = (param(sp, "dayanak") ?? "en_yuksek") as Basis;
  const rec = await getReconciliation(user, unitId, { basis, leaseId: toId(param(sp, "sozlesme")) ?? undefined });
  if (!rec) notFound();
  const { unit, result, pos, cash, docs, lines, receiptDocs, head, bankDuplicates } = rec;
  const canEdit = can(user.role, "mutabakat.yonet");
  const sourceKinds = [...new Set(result.months.flatMap((m) => m.sources.filter((s) => s.role === "kaynak").map((s) => s.kind)))];
  const findings = result.months.flatMap((m) => m.findings);
  const active = result.months.filter((m) => m.declared != null || m.sources.length || m.additions.length || m.excluded.length);
  const highlight = param(sp, "ay");
  const q = (b: string) => `?dayanak=${b}&sozlesme=${unit.leaseId}`;
  const manualDocs = docs.filter((d) => d.kind !== "banka_ekstresi" && d.kind !== "fis_dokumu");
  const statements = docs.filter((d) => d.kind === "banka_ekstresi");

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Ciro yeniden hesaplama", href: "/mutabakat" }, { label: `${unit.brand} ${unit.unitCode}` }]}
        title={`${unit.brand} · ${unit.unitCode}`}
        description={`${unit.legalName} · ${formatTaxId(unit.taxNo)} · ${unit.category} · ${head.mall}`}
        meta={
          <>
            {unit.recordsAccess ? <Badge tone="brand">Kayıtlara erişim maddesi var</Badge> : <Badge>Kayıtlara erişim maddesi yok</Badge>}
            {unit.isFranchise ? (
              <Badge>
                Franchise · {unit.franchisor ?? "?"} · royalty {unit.royaltyRate != null ? formatPercent(unit.royaltyRate) : "?"}
              </Badge>
            ) : null}
            <span>
              {formatMonth(rec.from)} – {formatMonth(rec.to)}
            </span>
          </>
        }
        actions={
          <HeaderLinks
            links={[
              { href: `/magazalar/${unitId}`, label: "Mağaza analizi" },
              { href: `/istatistik/${unitId}`, label: "İstatistik testleri" },
              { href: `/saha-testleri?birim=${unitId}`, label: "Saha testleri" },
              canEdit && { href: "#belge-ekle", label: "Belge ekle", className: "2xl:hidden" },
            ]}
          />
        }
      />

      {unit.leases.length > 1 ? (
        <div className="mb-4">
          <ParamSelect name="sozlesme" label="Sözleşme" value={String(unit.leaseId)}
            options={unit.leases.map((l) => ({ value: String(l.leaseId), label: `${l.brand} · ${formatMonth(l.leaseStart, true)} – ${formatMonth(l.leaseEnd, true)}` }))} />
        </div>
      ) : null}
      {rec.rentError ? <Callout title="Kira farkı hesaplanamadı">{rec.rentError}</Callout> : null}
      <StatGrid className="mb-4">
        <Stat label="Beyan (seçili sözleşme, net)" value={formatTL(result.totals.declared)} />
        <Stat label="Denetim cirosu" value={formatTL(result.totals.audited)} hint={basis === "en_yuksek" ? "Her ay en yüksek güvenilir kaynak" : basis === "yeniden_hesaplama" ? "Ciro tabanı ve ek satış dayanağı" : docLabel(basis)} />
        <Stat label="Beyan edilmeyen ciro" value={formatTL(result.totals.gap)} tone={result.totals.gap > 0 ? "alarm" : undefined} hint={result.totals.declared > 0 ? `Beyanın ${possessive(formatPercent(result.totals.gap / result.totals.declared))}` : undefined} />
        <Stat label="İlave ciro kirası" value={rec.rentError ? "—" : formatTL(result.totals.additionalRent)} tone={result.totals.additionalRent > 0 ? "alarm" : undefined} hint={findings.length ? `${findings.length} belge bulgusu · ${findings.filter((f) => f.certainty === "kesin").length} kesin` : result.totals.gap > 0 ? "Belge bulgusu yok; fark yeniden hesaplamadan" : "Belge bulgusu yok"} />
      </StatGrid>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader
              title="Çalışma kâğıdı"
              description="KDV hariç, aylık"
              actions={
                <div className="max-w-[calc(100vw-72px)] overflow-x-auto">
                <Segmented
                  active={basis}
                  items={[
                    { key: "en_yuksek", label: "En yüksek kaynak", href: q("en_yuksek") },
                    { key: "yeniden_hesaplama", label: "Yeniden hesaplama", href: q("yeniden_hesaplama") },
                    ...sourceKinds.map((k) => ({ key: k, label: DOC_KINDS[k].group === "Muhasebe" ? "Muhasebe" : DOC_KINDS[k].label.split(" ")[0], href: q(k) })),
                  ]}
                />
                </div>
              }
            />
            {active.length ? (
              <TableWrap>
                <Table>
                  <THead>
                    <tr>
                      <TH>Ay</TH>
                      <TH numeric>Beyan</TH>
                      <TH numeric>Z raporu</TH>
                      <TH numeric>Yeniden hesap.</TH>
                      <TH>Bağımsız kaynaklar</TH>
                      <TH numeric>Denetim cirosu</TH>
                      <TH numeric>Fark</TH>
                      <TH numeric>Ek kira</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {active.map((m) => (
                      <TR key={m.month} id={m.month} className={m.month === highlight ? "bg-[#ddf4ff80]" : m.gap > 0 ? "bg-[#ffebe94d]" : undefined}>
                        <TD className="whitespace-nowrap">{formatMonth(m.month, true)}</TD>
                        <TD numeric>{m.declared != null ? formatTL(m.declared) : "—"}</TD>
                        <TD numeric>
                          {m.zNet != null ? formatTL(m.zNet) : "—"}
                          {m.zMissingDays ? (
                            <span className="block text-[11px] text-serious">
                              {m.zMissingDays} gün Z yok · kapsam {formatPercent(m.zCoverage ?? 0, 0)}
                            </span>
                          ) : null}
                        </TD>
                        <TD numeric>
                          {m.recalculated != null ? formatTL(m.recalculated) : "—"}
                          {m.recalcBase && (m.additions.length || m.recalcBase.label !== "Z raporları") ? (
                            <span className="mt-0.5 block border-t border-line pt-0.5 text-[11px] leading-snug text-ink-3">
                              <span className="flex justify-end gap-1.5" title={m.recalcBase.label}>
                                <span className="max-w-[150px] truncate">{m.recalcBase.label}</span>
                                <span className="num">{formatTL(m.recalcBase.net)}</span>
                              </span>
                              {m.additions.map((a) => (
                                <span key={`${a.kind}-${a.label}`} className="flex justify-end gap-1.5" title={a.label}>
                                  <span className="max-w-[150px] truncate">+ {a.label}</span>
                                  <span className="num">{formatTL(a.net)}</span>
                                </span>
                              ))}
                            </span>
                          ) : null}
                          {m.excluded.map((x) => (
                            <span key={`haric-${x.kind}-${x.label}`} className="mt-0.5 block text-[11px] leading-snug text-ink-3" title={x.reason}>
                              Hariç: {x.label} {formatTL(x.net)} ({x.reason})
                            </span>
                          ))}
                        </TD>
                        <TD className={`text-[12px] ${m.sources.length ? "min-w-[220px]" : ""}`}>
                          {m.sources.length ? (
                            m.sources.map((s) => (
                              <span key={s.kind} className="block">
                                <span className="text-ink-3">{s.label.replace("e-Defter / mizan: ", "")}:</span> <span className="num">{formatTL(s.net)}</span>
                                {s.diff != null && Math.abs(s.diff) >= 1 ? (
                                  <span className={`num ml-1 ${s.diff > 0 ? "font-semibold text-critical" : "text-ink-3"}`}>
                                    ({s.diff > 0 ? "+" : ""}
                                    {formatTL(s.diff)})
                                  </span>
                                ) : null}
                              </span>
                            ))
                          ) : (
                            <span className="text-ink-3">—</span>
                          )}
                        </TD>
                        <TD numeric>
                          {m.audited != null ? formatTL(m.audited) : "—"}
                          {m.auditedSource && m.gap > 0 ? <span className="block max-w-[160px] truncate text-[11px] text-ink-3" title={m.auditedSource}>{m.auditedSource.replace("e-Defter / mizan: ", "")}</span> : null}
                        </TD>
                        <TD numeric className={m.gap > 0 ? "font-semibold text-critical" : "text-ink-3"}>
                          {m.gap > 0 ? formatTL(m.gap) : "—"}
                        </TD>
                        <TD numeric className={m.additionalRent > 0 ? "font-semibold" : "text-ink-3"}>
                          {m.additionalRent > 0 ? formatTL(m.additionalRent) : "—"}
                        </TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
            ) : (
              <EmptyState title="Bu dönemde beyan veya belge yok" />
            )}
            {result.totals.additionalRent > 0 && canEdit ? (
              <div className="border-t border-line px-4 py-3">
                <p className="mb-2 text-[13px] text-ink-2">
                  Seçili dayanağa göre {formatTL(result.totals.additionalRent)} ilave ciro kirası. Taslak tahakkuk olarak finans onayına gönderilir; onaylanmış ayların
                  tahakkukuna dokunulmaz.{head.accruals ? ` Bu dönem için ${head.accruals} taslak/onaylı denetim farkı tahakkuku var.` : ""}
                </p>
                <AccrualForm unitId={unitId} leaseId={unit.leaseId} basis={basis} label="Tahakkuk taslağı oluştur" />
              </div>
            ) : null}
          </Card>

          <Card>
            <CardHeader title="Bulgular" description={findings.length ? `${findings.length} bulgu` : undefined} />
            {findings.length ? (
              <ul className="divide-y divide-line">
                {findings.map((f, i) => (
                  <li key={i} className="flex gap-3 px-4 py-2.5 text-[13px]">
                    <CertaintyBadge certainty={f.certainty} />
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        <span className="code mr-1.5 text-[12px] text-ink-3">{f.code}</span>
                        {f.title} <span className="font-normal text-ink-3">· {formatMonth(f.month, true)}</span>
                      </p>
                      <p className="text-ink-2">{f.message}</p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-[13px] text-ink-3">
                {result.totals.gap > 0
                  ? "Girilen belgelerde ayrı bir fark yok. Çalışma kâğıdındaki fark ciro yeniden hesaplamasından geliyor (Z raporu matrahı ve ek satış dayanağı)."
                  : "Girilen belgeler beyanla uyumlu."}
              </p>
            )}
          </Card>

          {lines.length ? (
            <Card>
              <CardHeader
                title="Banka hareketleri"
                description={`${formatNumber(lines.length)} satır · ${statements.length} ekstre${bankDuplicates.duplicates ? ` · ${formatNumber(bankDuplicates.duplicates)} tekrar eden hareket bir kez sayıldı` : ""}`}
              />
              {bankDuplicates.ambiguous ? (
                <Callout className="mx-4 my-3" tone="warn" title={`${formatNumber(bankDuplicates.ambiguous)} hareket hesap kimliği olmadan eşleşti`}>
                  Ekstrelerden birinde hesap numarası ya da IBAN yok. Aynı gün, aynı tutar ve açıklamalı bu hareketler ({formatTL(bankDuplicates.ambiguousAmount)}) tek sayıldı. İki ayrı hesabın hareketiyse ekstreyi hesap numarası sütunuyla yeniden yükleyin.
                </Callout>
              ) : null}
              <div className="grid gap-0 lg:grid-cols-2">
                <div className="border-b border-line lg:border-r lg:border-b-0">
                  <p className="border-b border-line bg-surface-2 px-4 py-1.5 text-[12px] font-semibold text-ink-3">POS tahsilatı ↔ Z kart satışı (KDV dahil)</p>
                  <TableWrap>
                    <Table>
                      <THead>
                        <tr>
                          <TH>Ay</TH>
                          <TH numeric>Z kart</TH>
                          <TH numeric>Banka</TH>
                          <TH numeric>Fazla</TH>
                        </tr>
                      </THead>
                      <tbody>
                        {pos.months.map((m) => (
                          <TR key={m.month}>
                            <TD>{formatMonth(m.month, true)}</TD>
                            <TD numeric>{formatTL(m.zCard)}</TD>
                            <TD numeric>{formatTL(m.bank)}</TD>
                            <TD numeric className={m.over > 0 ? "font-semibold text-critical" : "text-ink-3"}>
                              {m.over > 0 ? `${formatTL(m.over)} (${m.days} gün)` : "—"}
                            </TD>
                          </TR>
                        ))}
                      </tbody>
                    </Table>
                  </TableWrap>
                  {pos.months.some((m) => m.uncovered > 0) ? (
                    <p className="border-t border-line px-4 py-2 text-[12px] text-ink-2">
                      Z raporu olmayan günlerde bankaya geçen kartlı tahsilat:{" "}
                      {pos.months
                        .filter((m) => m.uncovered > 0)
                        .map((m) => `${formatMonth(m.month, true)} ${formatTL(m.uncovered)}`)
                        .join(" · ")}
                      . Fazla sayılmaz ve ciroya eklenmez (beyan bu günleri de kapsar); o günlerin Z raporlarını isteyin.
                    </p>
                  ) : null}
                  {pos.foreign.length ? (
                    <Callout tone="critical" className="m-3" title="Başka vergi numarasına kayıtlı POS">
                      {pos.foreign.map((f) => `${f.taxNo}: ${formatTL(f.amount)} (${f.days} gün, terminal ${f.terminals.join(", ") || "?"})`).join(" · ")}
                    </Callout>
                  ) : null}
                </div>
                <div>
                  <p className="border-b border-line bg-surface-2 px-4 py-1.5 text-[12px] font-semibold text-ink-3">Nakit: Z nakit satışı ↔ yatırılan</p>
                  <TableWrap>
                    <Table>
                      <THead>
                        <tr>
                          <TH>Ay</TH>
                          <TH numeric>Z nakit</TH>
                          <TH numeric>Yatırılan</TH>
                          <TH numeric>Oran</TH>
                        </tr>
                      </THead>
                      <tbody>
                        {cash.months.map((m) => (
                          <TR key={m.month}>
                            <TD>{formatMonth(m.month, true)}</TD>
                            <TD numeric>{formatTL(m.zCash)}</TD>
                            <TD numeric>{formatTL(m.deposits)}</TD>
                            <TD numeric className={m.ratio != null && m.ratio > 1.02 ? "font-semibold text-critical" : m.ratio != null && m.ratio < 0.5 ? "text-serious" : undefined}>
                              {m.ratio != null ? formatPercent(m.ratio, 0) : "—"}
                            </TD>
                          </TR>
                        ))}
                      </tbody>
                    </Table>
                  </TableWrap>
                  {cash.structuring.length ? (
                    <p className="px-4 py-2 text-[12px] text-serious">{cash.structuring.length} gün nakit, bildirim eşiklerinin hemen altında parçalara bölünerek yatırılmış.</p>
                  ) : null}
                </div>
              </div>
            </Card>
          ) : null}

          {receiptDocs.length ? (
            <Card>
              <CardHeader title="Fiş dökümü analizi" />
              <ul className="divide-y divide-line text-[13px]">
                {receiptDocs.map((d) => {
                  const a = d.details?.analysis as ReceiptAnalysis | undefined;
                  return (
                    <li key={d.id} className="px-4 py-2.5">
                      <p className="font-semibold">
                        {d.fileName ?? "Fiş dökümü"} <span className="font-normal text-ink-3">· {formatDate(d.periodStart)} – {formatDate(d.periodEnd)}</span>
                      </p>
                      {a ? (
                        <p className="text-ink-2">
                          {formatNumber(a.receipts)} fiş · {formatNumber(a.cancelled)} iptal ({formatPercent(a.cancelRate)}) · 10 dk içinde iptal edilen yüksek tutarlı fiş {a.quickHighCancels} ({formatTL(a.quickHighAmount)})
                          {a.flags.length ? <span className="block font-semibold text-critical">{a.flags.join("; ")}</span> : null}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Belgeler" description={`${docs.length} kayıt`} />
            {docs.length ? (
              <TableWrap>
                <Table>
                  <THead>
                    <tr>
                      <TH>Belge</TH>
                      <TH>Dönem</TH>
                      <TH numeric>Tutar</TH>
                      <TH numeric>Oran</TH>
                      <TH>Karşı taraf / dosya</TH>
                      {canEdit ? <TH /> : null}
                    </tr>
                  </THead>
                  <tbody>
                    {[...manualDocs, ...statements, ...receiptDocs].map((d) => (
                      <TR key={d.id}>
                        <TD className="text-[13px]">{docLabel(d.kind)}</TD>
                        <TD className="text-[12px] whitespace-nowrap">
                          {d.periodStart.slice(8) === "01" && d.periodEnd.slice(0, 7) === d.periodStart.slice(0, 7) ? formatMonth(d.periodStart, true) : `${formatDate(d.periodStart)} – ${formatDate(d.periodEnd)}`}
                        </TD>
                        <TD numeric>{d.kind === "sgk_personel" ? `${formatNumber(d.amount)} kişi` : formatTL(d.amount)}</TD>
                        <TD numeric className="text-ink-3">
                          {d.rate != null ? formatPercent(d.rate, 1) : "—"}
                        </TD>
                        <TD className="max-w-[260px] truncate text-[12px] text-ink-3">
                          {[d.counterparty, typeof d.details?.belgeNo === "string" ? `No ${d.details.belgeNo}` : null, d.fileId ? null : d.fileName].filter(Boolean).join(" · ")}
                          {d.fileId ? (
                            <a href={`/api/dosya/${d.fileId}`} className="text-brand-500 hover:underline" target="_blank" rel="noreferrer">
                              {d.fileName ?? "dosya"}
                            </a>
                          ) : null}
                          {d.kind === "banka_ekstresi" ? <span> · {formatNumber(Number((d.details as { satir?: number })?.satir ?? 0))} satır</span> : null}
                        </TD>
                        {canEdit ? (
                          <TD className="text-right">
                            <form action={deleteAuditDocument}>
                              <input type="hidden" name="id" value={d.id} />
                              <button type="submit" className="text-[12px] text-ink-3 hover:text-critical hover:underline">
                                Sil
                              </button>
                            </form>
                          </TD>
                        ) : null}
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
            ) : (
              <EmptyState title="Belge yok">{canEdit ? "Belge ekle formuyla muhasebe, vergi veya franchise belgesi ekleyin." : null}</EmptyState>
            )}
          </Card>
        </div>

        <div id="belge-ekle" className="grid content-start gap-4 md:grid-cols-2 2xl:grid-cols-1">
          {canEdit ? (
            <>
              <Card>
                <CardHeader title="Belge ekle" />
                <CardBody>
                  <AddDocumentForm unitId={unitId} leaseId={unit.leaseId} defaultMonth={rec.to} />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Banka ekstresi" />
                <CardBody>
                  <BankUploadForm unitId={unitId} leaseId={unit.leaseId} />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Fiş dökümü" />
                <CardBody>
                  <ReceiptUploadForm unitId={unitId} leaseId={unit.leaseId} />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Sözleşme" />
                <CardBody>
                  <LeaseAuditForm
                    unitId={unitId}
                    leaseId={unit.leaseId}
                    leaseStart={unit.leaseStart}
                    value={{ recordsAccess: unit.recordsAccess, isFranchise: unit.isFranchise, franchisor: unit.franchisor, royaltyRate: unit.royaltyRate, adFundRate: unit.adFundRate }}
                  />
                </CardBody>
              </Card>
            </>
          ) : (
            <Callout title="Salt okunur">Belge eklemek ve tahakkuk oluşturmak için denetçi yetkisi gerekir.</Callout>
          )}
        </div>
      </div>
    </>
  );
}
