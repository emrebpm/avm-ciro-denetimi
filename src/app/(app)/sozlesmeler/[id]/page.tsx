import { toId } from "@/lib/utils";
import { notFound } from "next/navigation";
import { Check, X } from "lucide-react";
import { getCurrentUser, requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getLease } from "@/server/queries/leases";
import { addLeaseTerm, setLatePenalty } from "@/server/actions/leases";
import { describePenalty, termsOf } from "@/domain/penalty";
import { PenaltyFields } from "@/components/forms/penalty-fields";
import { formatDate, formatPercent, formatTL, formatTaxId } from "@/lib/format";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { breakpoint } from "@/domain/rent";
import { HeaderLinks, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Field, Input } from "@/components/ui/form";
import { ActionForm } from "@/components/forms/action-form";
import { RentCalculator } from "@/components/domain/rent-calculator";
import { getLeaseTitle } from "@/server/queries/units";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const id = toId((await params).id);
  const name = user && id ? await getLeaseTitle(user, id).catch(() => null) : null;
  return { title: name ? `${name} · Sözleşme` : "Sözleşme" };
}

const DEF_LABELS: [keyof import("@/db/schema").TurnoverDefinition, string][] = [
  ["kdvHaric", "Ciro KDV hariç"],
  ["iadeDusulur", "İadeler düşülür"],
  ["indirimDusulur", "İndirimler düşülür"],
  ["hediyeKartiDahil", "Hediye kartı satışı dahil"],
  ["onlineSatisDahil", "Online sipariş (mağazadan teslim) dahil"],
  ["personelSatisiDahil", "Personel satışı dahil"],
];

export default async function LeasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("sozlesme.gor");
  const { id } = await params;
  const leaseId = toId(id);
  if (!leaseId) notFound();
  const data = await getLease(user, leaseId);
  if (!data) notFound();
  const { lease: l, terms, devices, avgMonthly } = data;
  const current = terms.find((t) => t.valid_from <= todayIstanbul()) ?? terms[0];
  const canEdit = can(user.role, "sozlesme.yonet");
  const nextMonth = addMonths(todayIstanbul(), 1).slice(0, 7);

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Sözleşmeler", href: "/sozlesmeler" }, { label: l.contract_no }]}
        title={`${l.contract_no} · ${l.brand}`}
        description={`${l.tenant} · ${formatTaxId(l.tax_no)} (${l.tax_office}) · ${l.mall} ${l.unit_code} · ${l.net_m2} m² · ${l.category}`}
        actions={
          <HeaderLinks
            links={[
              { href: `/magazalar/${l.unit_id}`, label: "Mağaza analizi" },
              can(user.role, "karne.gor") && { href: `/kiraci-karnesi/${l.id}`, label: "Kiracı karnesi" },
              can(user.role, "hukuk.gor") && { href: `/hukuki?sozlesme=${l.id}`, label: "Hukuki takip" },
            ]}
          />
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Sözleşme koşulları" />
            <CardBody className="grid gap-x-8 gap-y-2.5 text-[13px] sm:grid-cols-2">
              <Info label="Süre" value={`${formatDate(l.start_date)} – ${formatDate(l.end_date)}`} />
              <Info label="Mutabakat" value={l.reconciliation === "yillik" ? "Yıllık (yıl sonu farkı)" : "Aylık"} />
              <Info label="Beyan süresi" value={`Aylık: izleyen ayın ${l.declaration_due_day}. günü · 3 aylık: izleyen ay sonu · Yıllık (YMM): 30 Nisan`} wide />
              <Info label="Denetim hakkı" value={l.audit_right ? "Var" : "Yok"} />
              <Info label="Z / POS belge protokolü" value={l.document_protocol ? "Var" : "Yok"} />
              <Info label="Geç beyan cezası" value={describePenalty(termsOf(l))} wide />
              {l.late_penalty ? <Info label="Ceza maddesi (metin)" value={l.late_penalty} wide /> : null}
            </CardBody>
            <div className="border-t border-line px-5 py-4">
              <p className="mb-2 text-[13px] font-medium text-ink-2">Ciro tanımı (kira matrahı)</p>
              <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2">
                {DEF_LABELS.map(([k, label]) => (
                  <li key={k} className="flex items-center gap-2">
                    {l.turnover_definition[k] ? <Check className="size-4 text-good" aria-label="Evet" /> : <X className="size-4 text-ink-3" aria-label="Hayır" />}
                    <span className={l.turnover_definition[k] ? "text-ink" : "text-ink-3"}>{label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
          <Card>
            <CardHeader title="Kira koşulları geçmişi" />
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Geçerlilik</TH>
                    <TH numeric>Asgari kira</TH>
                    <TH>Kademeler</TH>
                    <TH numeric>Eşik ciro</TH>
                    <TH>Not</TH>
                  </tr>
                </THead>
                <tbody>
                  {terms.map((t) => (
                    <TR key={t.id}>
                      <TD className="whitespace-nowrap">
                        {formatDate(t.valid_from)} – {t.valid_to ? formatDate(t.valid_to) : "…"}
                        {t.id === current?.id ? <Badge tone="brand" className="ml-2">Güncel</Badge> : null}
                      </TD>
                      <TD numeric>{formatTL(t.min_rent_monthly)}</TD>
                      <TD className="text-[12.5px]">
                        {t.tiers.map((x, i) => (
                          <span key={i} className="mr-2 whitespace-nowrap">
                            {x.from === 0 ? "0" : formatTL(x.from)}+ → <strong>{formatPercent(x.rate)}</strong>
                          </span>
                        ))}
                      </TD>
                      <TD numeric>{formatTL(breakpoint(t.min_rent_monthly, t.tiers))}</TD>
                      <TD className="text-[12.5px] text-ink-3">{t.note ?? "—"}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
          <Card>
            <CardHeader title="Kayıtlı cihazlar" />
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Tür</TH>
                    <TH>Seri no / terminal</TH>
                    <TH>Model / banka</TH>
                    <TH>Durum</TH>
                  </tr>
                </THead>
                <tbody>
                  {devices.map((d) => (
                    <TR key={d.id}>
                      <TD>{d.kind === "okc" ? "ÖKC (yazarkasa POS)" : "Banka POS"}</TD>
                      <TD className="num">{d.terminal_id ?? d.serial_no}</TD>
                      <TD className="text-ink-2">{d.bank ?? d.model ?? "—"}</TD>
                      <TD>{d.active ? <Badge tone="good">Aktif</Badge> : <Badge>Pasif</Badge>}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
        </div>
        <div className="space-y-4">
          {current ? (
            <Card>
              <CardHeader title="Kira hesaplayıcı" />
              <CardBody>
                <RentCalculator minRent={current.min_rent_monthly} tiers={current.tiers} initial={avgMonthly} />
              </CardBody>
            </Card>
          ) : null}
          {canEdit ? (
            <Card>
              <CardHeader title="Geç beyan cezası" description="Sözleşmeye göre" />
              <CardBody>
                <ActionForm action={setLatePenalty} submitLabel="Ceza maddesini kaydet" resetOnSuccess={false}>
                  <PenaltyFields leaseId={l.id} initial={termsOf(l)} text={l.late_penalty} minRent={current?.min_rent_monthly ?? 0} tiers={current?.tiers ?? []} avgMonthly={avgMonthly || null} />
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
          {canEdit ? (
            <Card>
              <CardHeader title="Yeni kira koşulu" />
              <CardBody>
                <ActionForm action={addLeaseTerm} submitLabel="Koşulu kaydet">
                  <input type="hidden" name="leaseId" value={l.id} />
                  <Field label="Geçerlilik (ay)" htmlFor="vf">
                    <Input id="vf" name="validFrom" type="month" defaultValue={nextMonth} required />
                  </Field>
                  <Field label="Aylık asgari kira (TL)" htmlFor="mr">
                    <Input id="mr" name="minRent" type="number" min={0} step="0.01" defaultValue={current ? Math.round(current.min_rent_monthly * 1.3) : undefined} required />
                  </Field>
                  <fieldset className="space-y-2">
                    <legend className="mb-1 text-[13px] font-medium text-ink-2">Ciro kirası kademeleri</legend>
                    {[0, 1, 2].map((i) => {
                      const t = current?.tiers[i];
                      return (
                        <div key={i} className="grid grid-cols-[1fr_90px] gap-2">
                          <Input name={`tierFrom${i}`} type="number" min={0} aria-label={`Kademe ${i + 1} başlangıç`} placeholder={i === 0 ? "0 (ilk TL'den)" : "Başlangıç cirosu"} defaultValue={i === 0 ? 0 : t ? Math.round(t.from * 1.3) : undefined} disabled={i === 0} />
                          <Input name={`tierRate${i}`} inputMode="decimal" aria-label={`Kademe ${i + 1} oran (%)`} placeholder="Oran %" defaultValue={t ? String(t.rate * 100).replace(".", ",") : undefined} />
                        </div>
                      );
                    })}
                    <input type="hidden" name="tierFrom0" value="0" />
                  </fieldset>
                  <Field label="Not" htmlFor="nt">
                    <Input id="nt" name="note" placeholder="Ör. 2027 TÜFE artışı (%30)" />
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "flex justify-between gap-3 sm:col-span-2" : "flex justify-between gap-3"}>
      <span className="shrink-0 text-ink-3">{label}</span>
      <span className="text-right text-ink">{value}</span>
    </div>
  );
}
