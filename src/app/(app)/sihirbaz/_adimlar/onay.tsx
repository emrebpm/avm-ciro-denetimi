import Link from "next/link";
import type { AuthUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { ATTACHMENTS, AUDIENCES, DRAFT_KINDS, DRAFT_STATUS, isEditable, type Persona } from "@/domain/wizard/personas";
import { draftSha, getDraft, listDrafts } from "@/server/wizard/drafts";
import { recipientSuggestions } from "@/server/wizard/facts";
import { channelReady } from "@/server/notify/channels";
import { formatDateTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Callout, EmptyState } from "@/components/ui/callout";
import { ApproveForm, CancelForm, DraftEditor, RejectForm, ReopenForm, SubmitForm } from "@/components/wizard/draft-forms";
import { DraftButton, stepHref } from "./ortak";

const label = (m: Record<string, string>, k: string) => m[k] ?? k;
const statusOf = (s: string) => DRAFT_STATUS[s as keyof typeof DRAFT_STATUS] ?? { label: s, tone: "neutral" as const };

/** Gönderim ve onay: e-posta taslakları, onay akışı ve gönderim kaydı. */
export async function OnayStep({ user, ids, persona, draftId }: { user: AuthUser; ids: number[]; persona: Persona; draftId: number | null }) {
  const t = await getT();
  const live = channelReady.eposta();
  const demoNote = live
    ? t("E-posta servisi bağlı: onaylanan e-posta alıcılara gider. Örnek (example.com) adreslere hiçbir zaman gönderilmez.")
    : t("Demo modu: e-posta servisi bağlı değil. Onaylanan e-posta gönderilmez, metni Yönetim > Bildirimler kaydına yazılır.");
  const draft = draftId ? await getDraft(user, draftId) : null;
  if (draft) return <DraftView user={user} persona={persona} draft={draft} demoNote={demoNote} />;
  const list = await listDrafts(user, ids);
  return (
    <div className="space-y-4">
      <Callout tone={live ? "info" : "warn"} title={t("E-posta kendiliğinden gönderilmez")}>
        <p>{t("Sihirbaz taslak hazırlar; metni, alıcıları ve ekleri kontrol edip “Onayla ve gönder” dediğinizde gider. Analist taslağı onaya sunar. Her adım denetim izine yazılır.")}</p>
        <p className="mt-1">{demoNote}</p>
      </Callout>
      <Card>
        <CardHeader title="E-posta taslakları" description={t("{n} taslak", { n: list.length })} actions={<DraftButton kind="serbest" label="Boş taslak" variant="ghost" />} />
        {list.length ? (
          <TableWrap label="E-posta taslakları">
            <Table>
              <THead>
                <tr>
                  <TH>Durum</TH>
                  <TH>Konu</TH>
                  <TH>Tür</TH>
                  <TH>Alıcılar</TH>
                  <TH>Hazırlayan</TH>
                  <TH>Son işlem</TH>
                </tr>
              </THead>
              <tbody>
                {list.map((d) => {
                  const st = statusOf(d.status);
                  return (
                    <TR key={d.id}>
                      <TD>
                        <Badge tone={st.tone}>{t(st.label)}</Badge>
                      </TD>
                      <TD className="max-w-0 min-w-64">
                        <Link href={stepHref("onay", { taslak: d.id })} className="block truncate font-medium text-brand-500 hover:underline" title={d.subject}>
                          {d.subject || t("(konu yok)")}
                        </Link>
                        {d.store ? <span className="block truncate text-[12px] text-ink-3">{d.store}</span> : null}
                      </TD>
                      <TD className="whitespace-nowrap text-ink-2">{t(label(DRAFT_KINDS, d.kind))}</TD>
                      <TD className="max-w-0 min-w-40">
                        <span className="block truncate text-[12.5px]" title={d.recipients.join(", ")}>
                          {d.recipients.length ? d.recipients.join(", ") : <span className="text-ink-3">{t("Alıcı yok")}</span>}
                        </span>
                      </TD>
                      <TD className="whitespace-nowrap">{d.created_by_name ?? "—"}</TD>
                      <TD className="num whitespace-nowrap text-ink-2">{formatDateTime(d.sent_at ?? d.approved_at ?? d.rejected_at ?? d.submitted_at ?? d.updated_at ?? d.created_at)}</TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <EmptyState title="Henüz e-posta taslağı yok">{t("Yönetici özeti, derin denetim ya da yazışma adımlarından taslak hazırlayın.")}</EmptyState>
        )}
      </Card>
    </div>
  );
}

async function DraftView({ user, persona, draft: d, demoNote }: { user: AuthUser; persona: Persona; draft: NonNullable<Awaited<ReturnType<typeof getDraft>>>; demoNote: string }) {
  const t = await getT();
  const st = statusOf(d.status);
  const editable = isEditable(d.status);
  const approver = can(user.role, "sihirbaz.onayla");
  const fourEyes = process.env.SIHIRBAZ_DORT_GOZ?.trim() === "true" && d.created_by === user.id;
  const sugg = await recipientSuggestions(user, d.mall_ids, null);
  const timeline = [
    { label: "Hazırlandı", who: d.created_by_name, at: d.created_at },
    d.submitted_at ? { label: "Onaya sunuldu", who: null, at: d.submitted_at } : null,
    d.rejected_at ? { label: "Düzeltme istendi", who: d.rejected_by_name, at: d.rejected_at } : null,
    d.approved_at ? { label: "Onaylandı", who: d.approved_by_name, at: d.approved_at } : null,
    d.sent_at ? { label: "Gönderildi", who: null, at: d.sent_at } : null,
  ].filter((x): x is { label: string; who: string | null; at: string } => !!x);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Link href={stepHref("onay")} className="font-medium text-brand-500 hover:underline">
          {t("Tüm taslaklar")}
        </Link>
        <span aria-hidden className="text-ink-4">/</span>
        <span className="text-ink-2">#{d.id}</span>
        <Badge tone={st.tone}>{t(st.label)}</Badge>
        <Badge tone="neutral">{t(label(DRAFT_KINDS, d.kind))}</Badge>
        {d.store ? <span className="text-ink-3">{d.store}</span> : null}
      </div>
      {d.status === "reddedildi" && d.reject_note ? (
        <Callout tone="warn" title={t("Düzeltme istendi")}>
          {d.reject_note} <span className="text-ink-3">· {d.rejected_by_name}</span>
        </Callout>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="min-w-0">
          <CardHeader title={editable ? "Taslak" : "Gönderilen e-posta"} description={d.generator === "demo" ? t("Kural tabanlı metin") : `Claude · ${d.generator.replace(/^claude:/, "")}`} />
          <CardBody>
            {editable ? (
              <DraftEditor draft={d} audiences={AUDIENCES} attachments={ATTACHMENTS} suggestions={[...sugg.mgmt]} />
            ) : (
              <div className="space-y-2 text-[13px]">
                <p>
                  <span className="text-ink-3">{t("Konu")}:</span> <span className="font-medium">{d.subject}</span>
                </p>
                <p>
                  <span className="text-ink-3">{t("Alıcılar")}:</span> {d.recipients.join(", ")}
                  {d.cc.length ? <span className="text-ink-3"> · {t("Bilgi")}: {d.cc.join(", ")}</span> : null}
                </p>
                <p>
                  <span className="text-ink-3">{t("Ekler")}:</span> {d.attachments.length ? d.attachments.map((a) => t(label(ATTACHMENTS, a))).join(", ") : "—"}
                </p>
                <div className="rounded-[6px] border border-line bg-surface-2 px-3 py-2.5 leading-relaxed whitespace-pre-wrap">{d.body}</div>
              </div>
            )}
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Onay" />
            <CardBody className="space-y-3">
              {editable && approver && !fourEyes ? (
                d.recipients.length ? (
                  <ApproveForm id={d.id} sha={draftSha(d)} legal={d.audience === "hukuk"} recipients={d.recipients.length} />
                ) : (
                  <p className="text-[13px] text-ink-3">{t("Onaylamak için önce alıcı ekleyip taslağı kaydedin.")}</p>
                )
              ) : editable && fourEyes ? (
                <p className="text-[13px] text-ink-2">{t("Dört göz kuralı açık: bu taslağı başka bir yetkili onaylamalı.")}</p>
              ) : null}
              {editable && !persona.canApprove && d.status !== "onay_bekliyor" ? <SubmitForm id={d.id} /> : null}
              {editable && !persona.canApprove && d.status === "onay_bekliyor" ? <p className="text-[13px] text-ink-2">{t("Taslak onayda: denetçi ya da AVM yönetimi onaylayınca gönderilir.")}</p> : null}
              {editable && approver && d.status === "onay_bekliyor" ? <RejectForm id={d.id} /> : null}
              {d.status === "hata" ? <ReopenForm id={d.id} /> : null}
              {!editable ? <p className="text-[13px] text-ink-2">{t("Bu e-posta artık değiştirilemez.")}</p> : null}
              <p className="text-[12px] text-ink-3">{demoNote}</p>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Geçmiş" />
            <ol className="divide-y divide-line text-[13px]">
              {timeline.map((x, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 px-4 py-2">
                  <span>
                    {t(x.label)}
                    {x.who ? <span className="text-ink-3"> · {x.who}</span> : null}
                  </span>
                  <span className="num text-[12px] whitespace-nowrap text-ink-3">{formatDateTime(x.at)}</span>
                </li>
              ))}
            </ol>
            {d.approved_sha256 ? (
              <CardBody className="border-t border-line text-[12px] text-ink-3">
                {t("Onaylanan içeriğin özeti")} (SHA-256): <span className="font-mono break-all">{d.approved_sha256}</span>
              </CardBody>
            ) : null}
          </Card>
          {editable ? (
            <Card>
              <CardBody>
                <CancelForm id={d.id} />
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
      {d.send_log?.length ? (
        <Card>
          <CardHeader title="Gönderim kaydı" />
          <TableWrap label="Gönderim kaydı">
            <Table>
              <THead>
                <tr>
                  <TH>Alıcı</TH>
                  <TH>Durum</TH>
                  <TH>Zaman</TH>
                  <TH>Ekler</TH>
                  <TH>Not</TH>
                </tr>
              </THead>
              <tbody>
                {d.send_log.map((x, i) => (
                  <TR key={i}>
                    <TD>{x.to}</TD>
                    <TD>
                      <Badge tone={x.status === "gonderildi" ? "good" : x.status === "hata" ? "critical" : "neutral"}>{t(x.status === "gonderildi" ? "Gönderildi" : x.status === "demo" ? "Demo (gönderilmedi)" : x.status === "atlandi" ? "Atlandı (örnek adres)" : "Hata")}</Badge>
                    </TD>
                    <TD className="num whitespace-nowrap">{formatDateTime(x.at)}</TD>
                    <TD className="max-w-0 min-w-56 text-[12px]">
                      {(x.attachments ?? []).map((a) => (
                        <span key={a.file} className="block truncate" title={`SHA-256 ${a.sha256}`}>
                          {a.file} <span className="text-ink-3">({Math.round(a.bytes / 1024)} KB)</span>
                        </span>
                      ))}
                    </TD>
                    <TD className="text-[12px] text-ink-3">{x.error ?? ""}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Card>
      ) : null}
    </div>
  );
}
