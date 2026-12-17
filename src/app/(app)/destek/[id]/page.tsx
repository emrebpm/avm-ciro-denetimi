import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleDot, Paperclip } from "lucide-react";
import { getCurrentUser, requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSupportAgents, getTicket, roleLabel, type MessageRow } from "@/server/queries/support";
import { takeTicket, updateTicket } from "@/server/actions/support";
import { getT } from "@/lib/i18n/server";
import { formatDateTime, formatMonth } from "@/lib/format";
import { cn, param, toId, type SearchParams } from "@/lib/utils";
import { Duration } from "@/components/domain/support-duration";
import { CATEGORIES, CATEGORY_INFO, canWrite, OUTCOME_INFO, PRIORITIES, PRIORITY_INFO, RATING_LABELS, STATUS_INFO, ticketCode, type SupportOutcome } from "@/domain/support";
import { HeaderLinks, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Callout } from "@/components/ui/callout";
import { Badge } from "@/components/ui/badge";
import { Field, Select } from "@/components/ui/form";
import { ActionForm } from "@/components/forms/action-form";
import { CloseTicketForm, ReopenTicketForm, SupportComposer } from "@/components/forms/support-forms";
import { PriorityLabel, SlaCell, SupportStatusBadge, TicketCode } from "@/components/domain/support";
import { withScope } from "@/db/scoped";
import { sql } from "drizzle-orm";
import { one } from "@/server/queries/common";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const id = toId((await params).id);
  if (!user || !id) return { title: "Destek talebi" };
  const r = await withScope(user.scope, (tx) => one<{ subject: string }>(tx, sql`select subject from support_tickets where id = ${id}`)).catch(() => null);
  return { title: r ? `${ticketCode(id)} · ${r.subject}` : "Destek talebi" };
}

const fmtSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`);

export default async function TicketPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const user = await requirePermission("destek.kullan");
  const id = toId((await params).id);
  if (!id) notFound();
  const data = await getTicket(user, id);
  if (!data) notFound();
  const sp = await searchParams;
  const t = await getT();
  const { ticket: k, messages, files, access, party, unreadBefore } = data;
  const now = new Date();
  const manage = access.manage;
  const writable = canWrite(k.status, { manage, party });
  const agents = manage ? await getSupportAgents(user) : [];
  const justCreated = param(sp, "yeni") === "1";
  const staffSees = !access.tenant;
  const filesByMsg = new Map<number, typeof files>();
  for (const f of files) filesByMsg.set(f.message_id, [...(filesByMsg.get(f.message_id) ?? []), f]);
  // "Yeni mesajlar" ayracı: kullanıcının son okumasından sonra karşı taraftan gelen ilk mesajın önü.
  const mySide = manage ? "destek" : "taraf";
  const firstNew = unreadBefore ? messages.find((m) => m.kind !== "olay" && m.side !== mySide && m.side !== "sistem" && new Date(m.created_at) > new Date(unreadBefore))?.id : null;
  const partyName = k.tenant ?? k.requester;
  const sideLabel = (m: MessageRow) => {
    if (m.side === "destek") return t("Denetim ekibi");
    if (k.tenant) return k.tenant;
    return t(roleLabel(m.author_role));
  };
  const related = [
    k.case_id && staffSees && can(user.role, "denetim.gor") ? { href: `/vakalar/${k.case_id}`, label: `${t("Vaka")} #${k.case_id}` } : null,
    k.unit_id && staffSees && can(user.role, "magaza.gor") ? { href: `/magazalar/${k.unit_id}`, label: `${t("Mağaza")} ${k.unit_code ?? ""}`.trim() } : null,
    k.request_id && access.tenant ? { href: "/portal/talepler", label: t("Belge talebi") } : null,
  ];

  return (
    <>
      <PageHeader
        title={k.subject}
        breadcrumbs={[{ label: "Destek", href: "/destek" }, { label: ticketCode(k.id) }]}
        meta={
          <>
            <TicketCode id={k.id} className="text-ink-2" />
            <SupportStatusBadge status={k.status} />
            <span>{t(CATEGORY_INFO[k.category]?.label ?? k.category)}</span>
            <span aria-hidden>·</span>
            <span>
              {t("Açılış")} {formatDateTime(k.created_at)}
            </span>
          </>
        }
        actions={related.some(Boolean) ? <HeaderLinks links={related} /> : null}
      />

      {justCreated && k.origin === "kullanici" ? (
        <Callout tone="good" title={t("Talebiniz alındı: {c}", { c: ticketCode(k.id) })} className="mb-4">
          {t("Denetim ekibi ilk yanıtı en geç {s} içinde verir. Yanıt geldiğinde e-postayla ve üst çubuktaki Bekleyen işler ile bildirilir.", { s: t(PRIORITY_INFO[k.priority].target) })}
        </Callout>
      ) : justCreated ? (
        <Callout tone="good" title={t("Yazışma başlatıldı: {c}", { c: ticketCode(k.id) })} className="mb-4">
          {t("Kiracı yazışmayı portalında görür; yanıt verdiğinde “Yanıt bekleyen” sekmesine düşer.")}
        </Callout>
      ) : null}
      {party && k.status === "bilgi_bekleniyor" ? (
        <Callout tone="warn" title="Denetim ekibi sizden bilgi bekliyor" className="mb-4">
          {t("Aşağıdaki yanıt kutusundan açıklamanızı yazın ve gerekiyorsa belge ekleyin.")}
        </Callout>
      ) : null}
      {k.status === "cozuldu" ? (
        <Callout tone="info" title={t("Sonuç: {o}", { o: t(OUTCOME_INFO[k.outcome as SupportOutcome]?.label ?? "Çözüldü") })} className="mb-4">
          {party ? t("Sonucu onaylayıp kapatabilir ya da gerekçesiyle yeniden açabilirsiniz (sağ sütun).") : t("Talep eden tarafın onayı bekleniyor.")}
        </Callout>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Yazışma" description={t("{n} mesaj", { n: messages.filter((m) => m.kind === "mesaj").length })} />
            <ol aria-label={t("Yazışma")}>
              {messages.map((m) => {
                const att = filesByMsg.get(m.id) ?? [];
                if (m.kind === "olay")
                  return (
                    <li key={m.id} className="flex items-start gap-2 border-b border-line-soft px-4 py-1.5 text-[12px] text-ink-3 last:border-b-0">
                      <CircleDot className="mt-[2px] size-3 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 whitespace-pre-line">
                        {m.body}
                        {m.author ? <span className="text-ink-4"> · {m.author}</span> : null}
                      </span>
                      <time className="num shrink-0" dateTime={new Date(m.created_at).toISOString()}>
                        {formatDateTime(m.created_at)}
                      </time>
                    </li>
                  );
                const support = m.side === "destek";
                const note = m.kind === "ic_not";
                return (
                  <li key={m.id} className="border-b border-line last:border-b-0">
                    {firstNew === m.id ? (
                      <div className="flex items-center gap-2 px-4 pt-2 text-[11.5px] font-semibold tracking-[0.02em] text-brand-500 uppercase">
                        <span className="h-px flex-1 bg-brand-200" aria-hidden />
                        {t("Yeni mesajlar")}
                        <span className="h-px flex-1 bg-brand-200" aria-hidden />
                      </div>
                    ) : null}
                    <article className={cn("border-l-[3px] px-4 py-3", note ? "border-l-warn bg-warn-bg" : support ? "border-l-brand-500" : "border-l-transparent")}>
                      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                          <span className="text-[13.5px] font-semibold text-ink">{m.author ?? t("Sistem")}</span>
                          <span className="text-[12px] text-ink-3">
                            {[m.author_title, sideLabel(m)].filter(Boolean).join(" · ")}
                          </span>
                          {note ? <Badge tone="warn">{t("İç not · talep eden görmez")}</Badge> : null}
                        </div>
                        <time className="num text-[12px] text-ink-3" dateTime={new Date(m.created_at).toISOString()}>
                          {formatDateTime(m.created_at)}
                        </time>
                      </header>
                      <div className="mt-1.5 max-w-[78ch] text-[13.5px] leading-relaxed whitespace-pre-line text-ink [overflow-wrap:anywhere]">{m.body}</div>
                      {att.length ? (
                        <ul className="mt-2 flex flex-wrap gap-2">
                          {att.map((f) => (
                            <li key={f.id}>
                              <a
                                href={`/api/destek/ek/${f.id}`}
                                title={`SHA-256 ${f.sha256}`}
                                className="inline-flex max-w-[320px] items-center gap-1.5 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 py-1 text-[12.5px] text-ink hover:border-brand-500 hover:text-brand-600"
                              >
                                <Paperclip className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                                <span className="truncate">{f.file_name}</span>
                                <span className="num shrink-0 text-ink-3">{fmtSize(f.size_bytes)}</span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </article>
                  </li>
                );
              })}
            </ol>
          </Card>

          {writable ? (
            <Card id="yanit">
              <CardHeader title={manage ? "Yanıt yaz" : "Mesaj yaz"} description={manage ? t("Talep eden: {n}", { n: partyName }) : t("Denetim ekibine gider")} />
              <CardBody className="py-3">
                <SupportComposer ticketId={k.id} manage={manage} category={k.category} status={k.status} />
              </CardBody>
            </Card>
          ) : k.status === "kapandi" ? (
            <p className="text-[13px] text-ink-3">
              {t("Talep kapandı; yeni mesaj yazılamaz.")}{" "}
              {party || manage ? (
                <Link href={`/destek/yeni?tur=${k.category}${k.unit_id ? `&magaza=${k.unit_id}` : ""}`} className="font-medium text-brand-500 hover:underline">
                  {t("Aynı konuda yeni talep aç")}
                </Link>
              ) : null}
            </p>
          ) : access.watch ? (
            <p className="text-[13px] text-ink-3">{t("Bu talebi izliyorsunuz; yazışma talep eden ile denetim ekibi arasındadır.")}</p>
          ) : null}
        </div>

        <aside className="space-y-4">
          {party && k.status === "cozuldu" ? (
            <Card>
              <CardHeader title="Sonucu onayla" />
              <CardBody className="space-y-4">
                <CloseTicketForm ticketId={k.id} party />
                <div className="border-t border-line pt-3">
                  <p className="mb-2 text-[13px] font-semibold text-ink">{t("Sonuç yeterli değil mi?")}</p>
                  <ReopenTicketForm ticketId={k.id} />
                </div>
              </CardBody>
            </Card>
          ) : party && k.status === "kapandi" && !k.rating ? (
            <Card>
              <CardHeader title="Değerlendirin" />
              <CardBody>
                <CloseTicketForm ticketId={k.id} party rateOnly />
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Talep bilgileri" />
            <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 px-4 py-3 text-[13px]">
              <Row label={t("Talep no")}>
                <TicketCode id={k.id} />
              </Row>
              <Row label={t("Durum")}>
                <SupportStatusBadge status={k.status} />
              </Row>
              <Row label={t("Tür")}>{t(CATEGORY_INFO[k.category]?.short ?? k.category)}</Row>
              <Row label={t("Öncelik")}>
                <PriorityLabel priority={k.priority} />
              </Row>
              <Row label={t(k.origin === "denetci" ? "Başlatan" : "Talep eden")}>
                <span className="font-medium">{k.requester}</span>
                <span className="block text-[12px] text-ink-3">{k.origin === "denetci" ? t("Denetim ekibi") : k.tenant ?? t(roleLabel(k.requester_role))}</span>
              </Row>
              {k.origin === "denetci" && k.tenant ? <Row label={t("Kiracı")}>{k.tenant}</Row> : null}
              {k.mall ? <Row label={t("AVM")}>{k.mall}</Row> : null}
              {k.unit_code ? (
                <Row label={t("Mağaza")}>
                  {k.brand ? `${k.brand} · ` : ""}
                  <span className="code">{k.unit_code}</span>
                </Row>
              ) : null}
              {k.case_id && staffSees ? (
                <Row label={t("Vaka")}>
                  {can(user.role, "denetim.gor") ? (
                    <Link href={`/vakalar/${k.case_id}`} className="text-brand-500 hover:underline">
                      #{k.case_id}
                    </Link>
                  ) : (
                    `#${k.case_id}`
                  )}
                  {k.case_title ? <span className="block truncate text-[12px] text-ink-3" title={k.case_title}>{k.case_title}</span> : null}
                </Row>
              ) : null}
              {k.request_id ? <Row label={t("Belge talebi")}>{k.request_month ? formatMonth(k.request_month) : `#${k.request_id}`}</Row> : null}
              {k.period_month && !k.request_id ? <Row label={t("Dönem")}>{formatMonth(k.period_month)}</Row> : null}
              <Row label={t("Sorumlu")}>{k.assignee ?? <span className="text-ink-3">{t("Atanmamış")}</span>}</Row>
              {k.origin === "kullanici" ? (
                <Row label={t("İlk yanıt")}>
                  {k.first_response_at ? (
                    <>
                      {formatDateTime(k.first_response_at)}
                      <span className="block text-[12px] text-ink-3"><Duration minutes={(new Date(k.first_response_at).getTime() - new Date(k.created_at).getTime()) / 60_000} /> · <SlaCell t={k} now={now} /></span>
                    </>
                  ) : (
                    <SlaCell t={k} now={now} />
                  )}
                </Row>
              ) : null}
              {k.outcome ? <Row label={t("Sonuç")}>{t(OUTCOME_INFO[k.outcome as SupportOutcome]?.label ?? k.outcome)}</Row> : null}
              {k.rating ? (
                <Row label={t("Değerlendirme")}>
                  <span className="num font-medium">{k.rating}/5</span> <span className="text-ink-3">· {t(RATING_LABELS[k.rating])}</span>
                </Row>
              ) : null}
            </dl>
          </Card>

          {manage ? (
            <Card>
              <CardHeader title="Denetim ekibi" actions={k.assigned_to !== user.id && k.status !== "kapandi" ? <TakeButton id={k.id} /> : null} />
              <CardBody>
                <ActionForm action={updateTicket} submitLabel="Kaydet" variant="secondary" resetOnSuccess={false} className="space-y-3">
                  <input type="hidden" name="ticketId" value={k.id} />
                  <Field label="Sorumlu" htmlFor="destek-sorumlu">
                    <Select id="destek-sorumlu" name="assignedTo" defaultValue={k.assigned_to ? String(k.assigned_to) : "yok"}>
                      <option value="yok">{t("Atanmamış")}</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                          {a.id === user.id ? ` (${t("ben")})` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Öncelik" htmlFor="destek-oncelik-y">
                      <Select id="destek-oncelik-y" name="priority" defaultValue={k.priority}>
                        {[...PRIORITIES].reverse().map((p) => (
                          <option key={p} value={p}>
                            {t(PRIORITY_INFO[p].label)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Tür" htmlFor="destek-tur-y">
                      <Select id="destek-tur-y" name="category" defaultValue={k.category}>
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {t(CATEGORY_INFO[c].short)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                </ActionForm>
                {k.status !== "kapandi" ? (
                  <div className="mt-3 border-t border-line pt-3">
                    <p className="mb-2 text-[12px] text-ink-3">{t(k.status === "cozuldu" ? "Talep eden onaylamadan kapatabilirsiniz." : "Yinelenen ya da yanıtsız kalan talebi kapatın; sonuç bildirmek için yanıtta “Çözüldü” seçin.")}</p>
                    <CloseTicketForm ticketId={k.id} party={false} />
                  </div>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          {manage && k.context ? (
            <Card>
              <CardHeader title="Teknik bilgi" description={t("yalnız denetim ekibi görür")} />
              <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 px-4 py-3 text-[12.5px]">
                {k.context.page ? <Row label={t("Sayfa")}><span className="break-all">{k.context.page}</span></Row> : null}
                {k.context.error ? <Row label={t("Hata kodu")}><span className="font-mono break-all">{k.context.error}</span></Row> : null}
                <Row label={t("Sürüm")}><span className="font-mono">{k.context.version ?? "—"}</span></Row>
                {k.context.userAgent ? <Row label={t("Tarayıcı")}><span className="break-all text-ink-2">{k.context.userAgent}</span></Row> : null}
              </dl>
            </Card>
          ) : null}

          <p className="px-1 text-[12px] text-ink-3">
            {t((party && !manage ? STATUS_INFO[k.status]?.hint : STATUS_INFO[k.status]?.staffHint) ?? "")}. {t("Mesajlar ve ekler değiştirilemez; her işlem denetim izine yazılır.")}
          </p>
        </aside>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-ink-3">{label}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </>
  );
}

function TakeButton({ id }: { id: number }) {
  return (
    <ActionForm action={takeTicket} submitLabel="Üstlen" variant="secondary" className="space-y-0">
      <input type="hidden" name="ticketId" value={id} />
    </ActionForm>
  );
}
