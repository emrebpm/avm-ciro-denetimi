import Link from "next/link";
import { Download } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getAccruals } from "@/server/queries/rent";
import { approveAccruals, markExported } from "@/server/actions/rent";
import { formatDate, formatDateTime, formatMonth, formatTL, formatTLCompact } from "@/lib/format";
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
import { HowCalc } from "@/components/ui/how-calc";
import { describePenalty } from "@/domain/penalty";

export const metadata = { title: "Ciro kirası" };

type Kind = "aylik" | "yil_sonu" | "denetim_farki";

export default async function RentPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("kira.gor");
  const sp = await searchParams;
  const kind = (["aylik", "yil_sonu", "denetim_farki"].includes(param(sp, "tur") ?? "") ? param(sp, "tur") : "aylik") as Kind;
  const { ids } = await getSelectedMallIds(user);
  const { months, month, list, totals, exports } = await getAccruals(user, ids, kind, param(sp, "ay"));
  const canApprove = can(user.role, "kira.onayla");
  const overMin = list.filter((a) => a.additional_rent > 0).length;
  const missing = list.filter((a) => a.declaration_missing && a.status === "taslak");
  const openCaseDrafts = list.filter((a) => a.status === "taslak" && !a.declaration_missing && a.open_case_id);
  const scopeLabel = `${[...new Set(list.map((a) => a.mall))].join(", ") || "Seçili AVM'ler"} · ${kind === "aylik" && month ? formatMonth(month) : kind === "yil_sonu" ? "yıl sonu" : "denetim farkları"}`;
  const erpHref = `/api/erp?tur=${kind}${month ? `&ay=${month}` : ""}`;
  const penalized = list.filter((a) => a.penalty && (a.penalty.amount == null || a.penalty.amount > 0));
  const penaltySum = penalized.reduce((s, a) => s + (a.penalty?.amount ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Ciro kirası"
        actions={
          canApprove ? (
            totals.approved > 0 ? (
              <LinkButton href={erpHref} prefetch={false}>
                <Download className="size-4" aria-hidden /> ERP dosyasını indir ({totals.approved})
              </LinkButton>
            ) : (
              <span className="text-[12.5px] text-ink-3">Aktarılacak onaylı kayıt yok</span>
            )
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
      <StatGrid className="mb-4" cols={kind === "aylik" ? 5 : 4}>
        <Stat label="Toplam ödenecek kira" explain={<HowCalc topic="ciro_kirasi" />} value={formatTLCompact(totals.payable)} hint={`${list.length} sözleşme${kind === "aylik" && month ? ` · ${formatMonth(month)}` : ""}`} />
        <Stat label="Asgari kiranın üstündeki ciro kirası" value={formatTLCompact(totals.extra)} hint={`${overMin} sözleşmede eşik aşıldı`} />
        <Stat label="Onay bekleyen" value={String(totals.draft)} hint={totals.missing ? `${totals.missing} sözleşmede beyan bekleniyor` : "Beyanı gelen taslaklar"} />
        <Stat label="Onaylı, aktarılmamış · ERP'ye aktarılan" value={`${totals.approved} · ${totals.exported}`} hint={kind === "denetim_farki" ? "Tahsilat bilgisi ERP'den gelmez" : undefined} />
        {kind === "aylik" ? (
          <Stat
            label="Geç beyan cezası"
            value={formatTLCompact(penaltySum)}
            hint={penalized.length ? `${penalized.length} sözleşmede · sözleşmedeki ceza maddesine göre` : "Bu dönemde geç beyan yok"}
          />
        ) : null}
      </StatGrid>
      {kind === "yil_sonu" ? (
        <Callout className="mb-4" title="Yıl sonu mutabakatı">
          Yıllık mutabakatlı sözleşmelerde ciro kirası yıllık toplam ciro üzerinden yeniden hesaplanır; yıl içinde aylık faturalanan tutar düşülerek fark tahakkuk edilir.
        </Callout>
      ) : null}
      {missing.length ? (
        <Callout className="mb-4" tone="warn" title={`${missing.length} sözleşmede beyan bekleniyor`}>
          {missing.map((a) => `${a.brand} ${a.unit_code}`).join(", ")}: asgari kira ({formatTL(missing.reduce((s, a) => s + a.min_rent, 0))}) tahakkuk listesinde; ciro kirası beyan gelince hesaplanır. Bu satırlar toplu onaya dahil edilmez.
        </Callout>
      ) : null}
      {totals.draft > 0 && canApprove ? (
        <Card className="mb-4 px-5 py-4">
          <ActionForm action={approveAccruals} submitLabel={`${totals.draft} taslak tahakkuku onayla`}>
            <input type="hidden" name="kind" value={kind} />
            {month ? <input type="hidden" name="month" value={month} /> : null}
            <input type="hidden" name="mallIds" value={ids.join(",")} />
            <dl className="grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-4">
              <div><dt className="text-ink-3">Kapsam</dt><dd className="font-medium">{scopeLabel}</dd></div>
              <div><dt className="text-ink-3">Satır</dt><dd className="num font-medium">{totals.draft}</dd></div>
              <div><dt className="text-ink-3">Ödenecek kira toplamı</dt><dd className="num font-medium">{formatTL(totals.draftSum)}</dd></div>
              <div><dt className="text-ink-3">Hariç</dt><dd className="font-medium">{missing.length} beyan bekleyen</dd></div>
            </dl>
            {openCaseDrafts.length ? (
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" name="acikVakaHaric" defaultChecked className="mt-0.5" />
                <span>
                  Açık vakası olan {openCaseDrafts.length} sözleşmeyi onaydan çıkar: {openCaseDrafts.map((a) => `${a.brand} ${a.unit_code} (vaka #${a.open_case_id})`).join(", ")}
                </span>
              </label>
            ) : null}
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" name="teyit" required className="mt-0.5" />
              <span>Satır adedini ve toplamı kontrol ettim. Onaylanan tahakkuk değiştirilemez; düzeltme ters kayıtla yapılır ve işlem denetim izine yazılır.</span>
            </label>
          </ActionForm>
        </Card>
      ) : null}
      {totals.approved > 0 && canApprove ? (
        <Card className="mb-4 px-5 py-4">
          <ActionForm action={markExported} submitLabel="ERP'ye aktarıldı olarak işaretle">
            <input type="hidden" name="kind" value={kind} />
            {month ? <input type="hidden" name="month" value={month} /> : null}
            <input type="hidden" name="mallIds" value={ids.join(",")} />
            <input type="hidden" name="expected" value={totals.approved} />
            <p className="text-[13px] text-ink-2">
              {totals.approved} onaylı kayıt ({formatTL(totals.approvedSum)} faturalanacak) ERP&apos;ye aktarılmayı bekliyor. Önce{" "}
              <a href={erpHref} className="underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">dosyayı indirip</a> ERP&apos;ye yükleyin; dosyayı indirmek kaydı değiştirmez.
            </p>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" name="teyit" required className="mt-0.5" />
              <span>Dosya ERP&apos;ye yüklendi ve kabul edildi.</span>
            </label>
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
                  {kind === "aylik" ? null : <TH>Dönem</TH>}
                  <TH numeric>Matrah (ciro)</TH>
                  <TH numeric>Asgari kira</TH>
                  <TH numeric>Ciro kirası</TH>
                  <TH numeric>Ödenecek</TH>
                  <TH numeric>{kind === "aylik" ? "Asgari üstü" : "Fark tahakkuku"}</TH>
                  {kind === "aylik" ? <TH numeric>Geç beyan cezası</TH> : null}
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
                    {kind === "aylik" ? null : <TD className="whitespace-nowrap text-ink-2">{`${formatDate(a.period_start)} – ${formatDate(a.period_end)}`}</TD>}
                    <TD numeric className={a.declaration_missing ? "text-[12.5px] text-critical" : undefined}>{a.declaration_missing ? "Beyan yok" : formatTL(a.turnover)}</TD>
                    <TD numeric>{formatTL(a.min_rent)}</TD>
                    <TD numeric className={a.declaration_missing ? "text-[12.5px] text-ink-3" : undefined}>{a.declaration_missing ? "Beyan bekliyor" : formatTL(a.turnover_rent)}</TD>
                    <TD numeric className="font-medium">{formatTL(a.payable_rent)}</TD>
                    <TD numeric className={a.additional_rent > 0 ? "font-semibold text-ink" : "text-ink-3"}>{formatTL(Math.max(0, a.additional_rent - a.already_invoiced))}</TD>
                    {kind === "aylik" ? <PenaltyCell p={a.penalty} /> : null}
                    <TD>
                      {a.declaration_missing && a.status === "taslak" ? (
                        <Badge tone="critical">Beyan bekleniyor</Badge>
                      ) : (
                        <Badge tone={a.status === "taslak" ? "warn" : a.status === "onaylandi" ? "brand" : "good"}>{ACCRUAL_STATUS_LABELS[a.status as keyof typeof ACCRUAL_STATUS_LABELS]}</Badge>
                      )}
                      {a.open_case_id && a.status === "taslak" ? <p className="mt-0.5 text-[11.5px] text-warn">Açık vaka #{a.open_case_id}</p> : null}
                      {a.erp_ref ? <p className="mt-0.5 text-[11.5px] text-ink-3">{a.erp_ref}</p> : null}
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>
      {exports.length && canApprove ? (
        <Card className="mt-4">
          <div className="border-b border-line px-5 py-3 text-[13px] font-semibold">ERP aktarımları</div>
          <ul className="divide-y divide-line text-[13px]">
            {exports.map((e) => (
              <li key={e.ref} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5">
                <span className="font-mono text-[12.5px]">{e.ref}</span>
                <span className="text-ink-3">{e.n} kayıt · {formatTL(e.total)} · {formatDateTime(e.exported_at)}</span>
                <a href={`/api/erp?ref=${encodeURIComponent(e.ref)}`} className="ml-auto underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
                  Dosyayı yeniden indir
                </a>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}

function PenaltyCell({ p }: { p: import("@/server/services/penalty").AccrualPenalty | null }) {
  if (!p || p.terms.method === "yok") return <TD numeric className="text-ink-3" title="Sözleşmede geç beyan cezası yok">—</TD>;
  const title = `${describePenalty(p.terms)} · son gün ${formatDate(p.due)}`;
  if (p.daysLate === 0) return <TD numeric className="text-ink-3" title={title}>—</TD>;
  return (
    <TD numeric title={title}>
      {p.amount == null ? <span className="text-[12.5px] text-ink-3">Beyan gelince</span> : p.amount > 0 ? <span className="font-medium text-serious">{formatTL(p.amount)}</span> : <span className="text-ink-3">₺0</span>}
      <span className="block text-[11.5px] text-ink-3">
        {p.daysLate} gün geç{p.amount === 0 ? " · hoşgörüde" : ""}
        {p.capped ? " · üst sınır" : ""}
      </span>
    </TD>
  );
}
