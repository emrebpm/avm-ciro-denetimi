import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser, requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getLegalFile } from "@/server/queries/legal";
import { legalStep, saveNotice } from "@/server/actions/legal";
import { LEGAL_KIND_INFO, LEGAL_STATUS_INFO, OPEN_STATUSES, type LegalStatus } from "@/domain/legal";
import { diffDays } from "@/lib/dates";
import { formatDate, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { buttonClass } from "@/components/ui/button";
import { ActionForm } from "@/components/forms/action-form";
import { ToneMark } from "@/components/domain/scorecard";
import { getLegalFileTitle } from "@/server/queries/units";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const id = toId((await params).id);
  const name = user && id ? await getLegalFileTitle(user, id).catch(() => null) : null;
  return { title: name ? `${name} · Hukuki dosya` : "Hukuki dosya" };
}

const STEPS: LegalStatus[] = ["taslak", "gonderildi", "teblig_edildi", "odendi"];

export default async function LegalFilePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("hukuk.gor");
  const id = toId((await params).id);
  if (!id) notFound();
  const data = await getLegalFile(user, id);
  if (!data) notFound();
  const { file: f, events, totals, notices, siblings, today, invoiced } = data;
  const canManage = can(user.role, "hukuk.yonet");
  const isOpen = OPEN_STATUSES.includes(f.status);
  const left = f.deadline ? diffDays(f.deadline, today) : null;
  const stepIndex = STEPS.indexOf(f.status);

  return (
    <>
      <PageHeader
        title={`#${f.id} · ${f.brand} ${f.unit_code}`}
        description={`${LEGAL_KIND_INFO[f.kind].label} · ${f.tenant} · ${f.mall} · Sözleşme ${f.contract_no}`}
        breadcrumbs={[{ label: "Hukuki takip", href: "/hukuki" }, { label: `#${f.id}` }]}
        actions={
          <>
            <Link href={`/kiraci-karnesi/${f.lease_id}`} className="text-[13px] text-brand-500 hover:underline">
              Kiracı karnesi
            </Link>
            {f.case_id ? (
              <Link href={`/vakalar/${f.case_id}`} className="text-[13px] text-brand-500 hover:underline">
                Vaka #{f.case_id}
              </Link>
            ) : null}
            <Link href={`/hukuki/${f.id}/ihtarname`} target="_blank" className={buttonClass("secondary", "sm")}>
              İhtarname (yazdır / PDF)
            </Link>
          </>
        }
      />

      {f.status === "taslak" ? (
        <p className="mb-4 rounded-[6px] border border-warn/40 bg-warn-bg px-4 py-3 text-[13px]">
          <strong>Taslak.</strong> İhtarname metni otomatik hazırlandı; avukat kontrolünden geçmeden noterden gönderilmemelidir. Faiz oranı dosya açılırken girilen yıllık %{(f.interest_rate * 100).toLocaleString("tr-TR")} değeridir.
          {f.kind === "eksik_beyan" && !invoiced ? (
            <>
              {" "}
              <strong>Kira farkı henüz faturalanmadı:</strong> tahakkuk{" "}
              <Link href="/ciro-kirasi" className="text-brand-500 underline">
                Ciro kirası
              </Link>{" "}
              ekranında onaylanıp ERP&apos;ye aktarılmadan ihtar gönderilemez.
            </>
          ) : null}
        </p>
      ) : null}
      {isOpen && left != null && left < 0 && totals.balance > 0 ? (
        <p className="mb-4 rounded-[6px] border border-critical/40 bg-critical-bg px-4 py-3 text-[13px]">
          <strong>İhtar süresi {-left} gün önce doldu</strong> ve {formatTL(totals.balance)} bakiye ödenmedi.{" "}
          {f.kind === "odeme_ihtari" ? "Sözleşmenin feshi ve tahliye için dava ya da icra yolu değerlendirilmeli (TBK 315)." : "Alacak için icra takibi ya da dava değerlendirilmeli."}
        </p>
      ) : null}
      {f.kind === "odeme_ihtari" && notices.count >= 2 ? (
        <p className="mb-4 rounded-[6px] border border-critical/40 bg-critical-bg px-4 py-3 text-[13px]">
          <strong>İki haklı ihtar:</strong> bu kira yılında ({formatDate(notices.yearFrom)}–{formatDate(notices.yearTo)}) {notices.count} ödeme ihtarı tebliğ edildi. Kira yılının bitiminden itibaren bir ay içinde, en geç {formatDate(notices.suitUntil)} tarihine kadar tahliye davası açılabilir (TBK 352/2).
        </p>
      ) : null}

      <ol className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
        {STEPS.map((s, i) => (
          <li key={s}>
            <ToneMark tone={stepIndex > i || s === "odendi" && stepIndex === i ? "good" : stepIndex === i ? "warn" : "neutral"} label={<span className={stepIndex === i ? "font-semibold" : "text-ink-3"}>{LEGAL_STATUS_INFO[s].label}</span>} />
          </li>
        ))}
        {stepIndex < 0 ? (
          <li>
            <ToneMark tone={LEGAL_STATUS_INFO[f.status].tone} label={<span className="font-semibold">{LEGAL_STATUS_INFO[f.status].label}</span>} />
          </li>
        ) : null}
        {f.deadline ? (
          <li className="text-ink-3">
            Son gün {formatDate(f.deadline)}
            {isOpen && left != null && left >= 0 ? ` (${left} gün)` : ""}
          </li>
        ) : null}
      </ol>

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Alacak dökümü" description={`Faiz basit, yıllık %${(f.interest_rate * 100).toLocaleString("tr-TR")}, vadeden ${f.closed_at ? "kapanışa" : "bugüne"}`} />
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Kalem</TH>
                    <TH>Vade</TH>
                    <TH numeric>Tutar</TH>
                    <TH numeric>Gün</TH>
                    <TH numeric>Faiz</TH>
                  </tr>
                </THead>
                <tbody>
                  {totals.lines.map((l, i) => (
                    <TR key={i}>
                      <TD>{l.label}</TD>
                      <TD className="whitespace-nowrap">{l.due ? formatDate(l.due) : "—"}</TD>
                      <TD numeric>{formatTL(l.amount)}</TD>
                      <TD numeric>{l.days || "—"}</TD>
                      <TD numeric>{l.interest ? formatTL(l.interest) : "—"}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-t border-line px-4 py-3 text-[13px] sm:grid-cols-5">
              <Sum label="Asıl alacak" value={totals.principal} />
              <Sum label="Cezai şart" value={totals.penalty} />
              <Sum label="Faiz" value={totals.interest} />
              <Sum label="Tahsilat" value={-totals.paid} />
              <Sum label="Bakiye" value={totals.balance} strong />
            </dl>
          </Card>

          <Card>
            <CardHeader title="İhtarname" description={f.status === "taslak" ? "Taslak; gönderilmeden önce düzenlenebilir" : `Gönderildi ${f.sent_at ? formatDate(f.sent_at) : ""}${f.notary ? ` · ${f.notary}` : ""}`} />
            <CardBody>
              {f.status === "taslak" && canManage ? (
                <ActionForm action={saveNotice} submitLabel="Metni kaydet" variant="secondary" resetOnSuccess={false}>
                  <input type="hidden" name="fileId" value={f.id} />
                  <Textarea name="noticeText" defaultValue={f.notice_text} rows={22} className="font-mono text-[12px] leading-[1.55]" aria-label="İhtarname metni" />
                </ActionForm>
              ) : (
                <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap rounded-[6px] border border-line bg-surface-2 p-3 font-mono text-[12px] leading-[1.55]">{f.notice_text}</pre>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          {canManage && f.status !== "kapandi" ? (
            <Card>
              <CardHeader title="Süreç" />
              <CardBody>
                <ActionForm action={legalStep} submitLabel="Kaydet" resetOnSuccess>
                  <input type="hidden" name="fileId" value={f.id} />
                  <Field label="Adım" htmlFor="step">
                    <Select id="step" name="step" defaultValue={f.status === "taslak" ? "gonderildi" : f.status === "gonderildi" ? "teblig_edildi" : "tahsilat"}>
                      {f.status === "taslak" ? <option value="gonderildi">Noterden gönderildi</option> : null}
                      {f.status === "gonderildi" ? <option value="teblig_edildi">Muhataba tebliğ edildi</option> : null}
                      <option value="tahsilat">Tahsilat</option>
                      {f.status !== "taslak" ? <option value="icra">İcra takibi başlatıldı</option> : null}
                      {f.status !== "taslak" ? <option value="dava">Dava açıldı</option> : null}
                      <option value="kapandi">Dosyayı kapat</option>
                      <option value="not">Not</option>
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Tarih" htmlFor="date">
                      <Input id="date" name="date" type="date" max={today} defaultValue={today} required />
                    </Field>
                    <Field label="Tutar (tahsilat)" htmlFor="amount">
                      <Input id="amount" name="amount" type="number" min={0} step={0.01} />
                    </Field>
                  </div>
                  <Field label="Açıklama" htmlFor="note" hint="Gönderimde noter ve yevmiye no; dava/icrada daire ve esas no">
                    <Input id="note" name="note" />
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Geçmiş" />
            <ol className="divide-y divide-line text-[13px]">
              {events.map((e) => (
                <li key={e.id} className="px-4 py-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{formatDate(e.event_date)}</span>
                    <span className="text-[12px] text-ink-3">{e.user_name ?? ""}</span>
                  </div>
                  <p className="text-ink-2">{e.body}</p>
                </li>
              ))}
            </ol>
          </Card>

          {siblings.length > 1 ? (
            <Card>
              <CardHeader title="Bu sözleşmenin dosyaları" />
              <ul className="divide-y divide-line text-[13px]">
                {siblings.map((s) => (
                  <li key={s.id} className="flex items-baseline justify-between gap-3 px-4 py-1.5">
                    <Link href={`/hukuki/${s.id}`} className={s.id === f.id ? "font-semibold" : "text-brand-500 hover:underline"}>
                      #{s.id} {LEGAL_KIND_INFO[s.kind].short}
                    </Link>
                    <ToneMark tone={LEGAL_STATUS_INFO[s.status].tone} label={LEGAL_STATUS_INFO[s.status].label} className="text-[12px]" />
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Sum({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div>
      <dt className="text-[12px] text-ink-3">{label}</dt>
      <dd className={`num ${strong ? "text-[15px] font-semibold" : ""}`}>{value < 0 ? `−${formatTL(-value)}` : formatTL(value)}</dd>
    </div>
  );
}
