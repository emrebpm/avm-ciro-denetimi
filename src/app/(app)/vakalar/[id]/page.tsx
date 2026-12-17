import Link from "next/link";
import type { ReactNode } from "react";
import { toId } from "@/lib/utils";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { can, ROLE_LABELS, type Role } from "@/lib/auth/rbac";
import { getCase } from "@/server/queries/cases";
import { addCaseNote, decideCase, recordFieldAudit, reopenCase, requestDocuments } from "@/server/actions/cases";
import { formatDate, formatDateTime, formatMonth, formatNumber, formatTL } from "@/lib/format";
import { addDays, todayIstanbul } from "@/lib/dates";
import { ACCRUAL_STATUS_LABELS, CASE_DECISION_LABELS, CASE_EVENT_LABELS, CASE_ORIGIN_LABELS, EVIDENCE_KIND_LABELS, type CaseDecision } from "@/domain/labels";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { HeaderLinks, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, CertaintyBadge, RiskBadge } from "@/components/ui/badge";
import { Callout } from "@/components/ui/callout";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ActionForm } from "@/components/forms/action-form";
import { FillFieldsButton } from "@/components/forms/fill-fields-button";
import { DOC_KINDS, type DocKind } from "@/domain/reconciliation/documents";
import { CaseStatusBadge, CaseStepper } from "@/components/domain/case-status";
import { Tx } from "@/components/ui/tx";
import { CaseSupportCard } from "@/components/domain/support-case";
import { DOC_ITEMS, DOC_LABEL, docRequestMessage, nextCaseStep, suggestDocuments } from "@/domain/case-flow";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Vaka #${toId((await params).id) ?? ""}` };
}

const RULES = new Map(RULE_CATALOG.map((r) => [r.code, r]));
const EVENT_LABELS = CASE_EVENT_LABELS;

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  // Finans, onaylayacağı denetim farkının dayanağını salt okunur görür (karar ve belge bölümleri).
  const user = await requireUser();
  if (!can(user.role, "denetim.gor") && !can(user.role, "kira.onayla")) redirect("/yetkisiz");
  const { id } = await params;
  const caseId = toId(id);
  if (!caseId) notFound();
  const data = await getCase(user, caseId);
  if (!data) notFound();
  const { c, events, docs, fileNames, risk, evidence, accrual, accruals, field, documented, auditDocs } = data;
  const canManage = can(user.role, "vaka.yonet") && c.status !== "kapandi";
  const canReopen = can(user.role, "vaka.yonet") && c.status === "kapandi";
  // Denetçiye yalnız sıradaki adım gösterilir; diğer adımlar "Diğer işlemler" altında kapalı durur.
  const next = nextCaseStep({ status: c.status, docs, eventKinds: events.map((e) => e.kind), today: todayIstanbul() });
  const pending = docs.filter((d) => d.status === "beklemede").at(-1);
  const suggested = suggestDocuments(risk?.explanation.map((e) => e.ruleCode) ?? []);
  const defaultMessage = docRequestMessage(c.month, c.month_to);
  // Belgeden hesaplanan fark: vaka dönemindeki Z raporlarının net toplamı − beyan edilen ciro. Denetçi tek tıkla forma alır.
  const z = evidence.find((e) => e.kind === "z_raporu");
  const zGap = z?.net && risk?.declared ? Math.round((z.net - risk.declared) * 100) / 100 : 0;
  const period = c.month_to !== c.month ? `${formatMonth(c.month)} – ${formatMonth(c.month_to)}` : formatMonth(c.month);
  // Forma önerilen tutar belgeli farktır (belge mutabakatı ya da Z toplamı − beyan); model tahmini önerilmez.
  const zFill: ZFill | null =
    documented.gap > 0
      ? { net: documented.reconGap >= documented.zGap ? documented.declared + documented.reconGap : (z?.net ?? documented.declared + documented.zGap), n: z?.n ?? 0, declared: documented.declared, gap: documented.gap, basis: `${period} · ${documented.basis}`, source: documented.reconGap >= documented.zGap ? "mutabakat" : "z" }
      : z?.net && risk && zGap > 0
        ? { net: z.net, n: z.n, declared: risk.declared, gap: zGap, basis: `${period} Z raporları (${z.n} adet)`, source: "z" }
        : null;
  // Zaman çizelgesi: vaka olayları ve telefondan alınan saha kayıtları tek sırada.
  const timeline = [
    ...events.map((e) => ({ key: `e${e.id}`, at: String(e.created_at), e, f: null as null | (typeof field)[number] })),
    ...field.map((f) => ({ key: `f${f.id}`, at: f.captured_at, e: null, f })),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Vakalar", href: "/vakalar" }, { label: `#${c.id}` }]}
        title={
          <span className="flex flex-wrap items-center gap-3">
            #{c.id} · {c.brand} <CaseStatusBadge status={c.status} />
          </span>
        }
        description={`${c.mall} · ${c.unit_code} · ${c.category} · ${c.month_to !== c.month ? `${formatMonth(c.month)} – ${formatMonth(c.month_to)}` : formatMonth(c.month)} · Kaynak: ${CASE_ORIGIN_LABELS[c.origin as keyof typeof CASE_ORIGIN_LABELS]}`}
        meta={<CaseStepper status={c.status} eventKinds={events.map((e) => e.kind)} />}
        actions={
          <HeaderLinks
            links={[
              { href: `/magazalar/${c.unit_id}?ay=${c.month}`, label: "Mağaza analizi" },
              can(user.role, "karne.gor") && { href: `/kiraci-karnesi/${c.lease_id}`, label: "Kiracı karnesi" },
              can(user.role, "sozlesme.gor") && { href: `/sozlesmeler/${c.lease_id}`, label: "Sözleşme" },
            ]}
          />
        }
      />

      {c.status === "kapandi" ? (
        <Callout tone={c.decision === "dogrulanmadi" ? "info" : "good"} title={`Karar: ${CASE_DECISION_LABELS[c.decision as CaseDecision] ?? "—"}`} className="mb-4">
          <p>{c.decision_note}</p>
          {c.additional_rent ? (
            <p className="mt-1">
              Doğrulanan ek ciro {formatTL(c.additional_turnover)} · ek ciro kirası <strong>{formatTL(c.additional_rent)}</strong>
              {accrual ? ` · tahakkuk: ${ACCRUAL_STATUS_LABELS[accrual.status as keyof typeof ACCRUAL_STATUS_LABELS]}` : ""}
            </p>
          ) : null}
          {accruals.length ? (
            <ul className="mt-1.5 space-y-0.5 text-[12.5px]">
              {accruals.map((a) => (
                <li key={a.id} className={a.status === "iptal" ? "text-ink-3 line-through" : undefined}>
                  #{a.id} · {formatMonth(a.period_start)}
                  {a.period_end.slice(0, 7) !== a.period_start.slice(0, 7) ? `–${formatMonth(a.period_end)}` : ""} · {formatTL(a.additional_rent)} · {ACCRUAL_STATUS_LABELS[a.status as keyof typeof ACCRUAL_STATUS_LABELS]}
                  {a.note ? <span className="text-ink-3"> · {a.note}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {canReopen ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-[12.5px] font-medium text-ink underline decoration-line-strong underline-offset-[3px]">Hatalı karar: vakayı yeniden aç</summary>
              <div className="mt-2 max-w-xl">
                <ActionForm action={reopenCase} submitLabel="Vakayı yeniden aç" variant="danger">
                  <input type="hidden" name="caseId" value={c.id} />
                  <Textarea name="reason" required minLength={10} placeholder="Neden yeniden açılıyor? (taslak tahakkuklar iptal edilir, onaylı olanlar için ters kayıt açılır)" aria-label="Yeniden açma gerekçesi" />
                </ActionForm>
              </div>
            </details>
          ) : null}
        </Callout>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Gerekçe" description={c.month_to !== c.month ? `${formatMonth(c.month)} – ${formatMonth(c.month_to)} toplamı; kural ayrıntısı ilk aydan` : undefined} />
            <CardBody className="space-y-3">
              {risk ? (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
                  <span className="flex items-center gap-2">
                    Risk puanı <strong className="num">{Math.round(risk.probability)}</strong> <RiskBadge probability={risk.probability} />
                  </span>
                  <span>
                    Beyan <strong className="num">{formatTL(risk.declared)}</strong>
                  </span>
                  <span>
                    Belgeli fark <strong className="num">{documented.gap > 0 ? formatTL(documented.gap) : "yok"}</strong>
                    {documented.basis ? <span className="text-ink-3"> ({documented.basis})</span> : null}
                  </span>
                  <span className="text-ink-3">
                    Model tahmini (doğrulanmamış) <span className="num text-ink-2">{formatTL(risk.est_turnover_gap)}</span> · kira etkisi{" "}
                    <span className="num text-ink-2">{formatTL(risk.est_rent_loss)}</span>
                  </span>
                </div>
              ) : null}
              {risk?.explanation.length ? (
                <ul className="divide-y divide-line rounded-[var(--radius-control)] border border-line">
                  {risk.explanation.map((e) => (
                    <li key={e.ruleCode} className="px-3.5 py-2.5 text-[13px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <CertaintyBadge certainty={e.certainty} />
                        <span className="font-semibold">
                          {e.ruleCode} · {RULES.get(e.ruleCode)?.name}
                        </span>
                        <span className="text-[12px] text-ink-3">katkı {Math.round(e.contribution * 100)} puan</span>
                      </div>
                      <p className="mt-1 text-ink-2">{e.message}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-3">Bu vaka için kural bulgusu yok (rastgele örneklem veya manuel vaka).</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Zaman çizelgesi" />
            <ol className="relative px-5 py-4">
              {timeline.map(({ key, e: ev, f }, i) =>
                f ? (
                  <li key={key} className="relative flex gap-3 pb-5 last:pb-0">
                    {i < timeline.length - 1 ? <span aria-hidden className="absolute top-4 bottom-0 left-[4px] w-px bg-line" /> : null}
                    <span className="mt-[5px] size-[9px] shrink-0 rotate-45 bg-serious ring-4 ring-surface" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-ink">
                        Saha kaydı (telefon formu)
                        <span className="ml-2 font-normal text-ink-3">
                          {formatDateTime(f.captured_at)}
                          {f.author ? ` · ${f.author}` : ""}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[13px] text-ink-2">
                        {f.note ?? "Not yok"} · {f.photo_count} fotoğraf{f.distance_m != null ? ` · AVM'ye ${Math.round(f.distance_m)} m` : ""}
                        {f.case_id ? " · vakaya bağlı, karar için kanıt sayılır" : " · vaka dönemindeki saha kaydı"}
                      </p>
                      <Link href={`/saha-kanitlari/${f.id}`} className="text-[12.5px] underline underline-offset-2 hover:text-ink">
                        Kaydı aç
                      </Link>
                    </div>
                  </li>
                ) : (
                  <TimelineEvent key={key} e={ev!} last={i === timeline.length - 1} />
                ),
              )}
            </ol>
          </Card>
          {canManage ? (
            <Card>
              <CardHeader title="Not ekle" />
              <CardBody>
                <ActionForm action={addCaseNote} submitLabel="Notu kaydet" variant="secondary">
                  <input type="hidden" name="caseId" value={c.id} />
                  <Textarea name="body" placeholder="Görüşme, gözlem veya değerlendirme notu" required minLength={3} aria-label="Not" />
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
          <CaseSupportCard user={user} caseId={c.id} />
        </div>

        <div className="order-first space-y-4 xl:order-none">
          {canManage && next ? (
            <Card className="border-brand-500">
              <CardHeader title="Sıradaki adım" description={next.title} />
              <CardBody className="space-y-3">
                <p className="text-[13px] text-ink-2">
                  <Tx vars={next.vars}>{next.reason}</Tx>
                </p>
                {next.step === "belge" ? (
                  <>
                    <ActionForm action={requestDocuments} submitLabel="Belgeleri iste">
                      <input type="hidden" name="caseId" value={c.id} />
                      <input type="hidden" name="message" value={defaultMessage} />
                      <input type="hidden" name="dueDays" value={7} />
                      {suggested.map((d) => (
                        <input key={d} type="hidden" name="items" value={d} />
                      ))}
                      <ul className="space-y-1 text-[13px]">
                        {suggested.map((d) => (
                          <li key={d} className="flex items-center gap-2">
                            <span aria-hidden className="text-good">✓</span> <Tx>{DOC_LABEL.get(d) ?? d}</Tx>
                          </li>
                        ))}
                      </ul>
                      <p className="text-[12px] text-ink-3">
                        <Tx>Yanıt süresi 7 gün; kiracı talebi portalında görür.</Tx>
                      </p>
                    </ActionForm>
                    <details className="group rounded-[var(--radius-control)] border border-line">
                      <summary className="cursor-pointer list-none px-3 py-2 text-[13px] font-medium text-ink-2 select-none hover:bg-hover-soft">
                        <Tx>Belgeleri, mesajı veya süreyi değiştir</Tx>
                      </summary>
                      <div className="border-t border-line p-3">
                        <DocRequestForm caseId={c.id} message={defaultMessage} checked={suggested} />
                      </div>
                    </details>
                  </>
                ) : next.step === "bekle" ? (
                  <p className="text-[12.5px] text-ink-3">
                    {pending ? (
                      <>
                        <Tx>Son tarih</Tx> <span className="font-medium text-ink-2">{formatDate(pending.due_date)}</span>.{" "}
                      </>
                    ) : null}
                    <Tx>Kiracı yanıt verdiğinde sıradaki adım kendiliğinden karara geçer. Beklemeden ilerlemek için aşağıdaki diğer işlemleri kullanın.</Tx>
                  </p>
                ) : next.step === "yerinde" ? (
                  <FieldAuditForm caseId={c.id} />
                ) : (
                  <DecisionForm caseId={c.id} estGap={risk?.est_turnover_gap ?? null} zFill={zFill} />
                )}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Belgeler" description={c.month_to !== c.month ? `${formatMonth(c.month)} – ${formatMonth(c.month_to)}` : formatMonth(c.month)} />
            <CardBody className="space-y-2 text-[13px]">
              {evidence.length ? (
                evidence.map((e) => (
                  <div key={e.kind} className="flex justify-between gap-3">
                    <span className="text-ink-2">{EVIDENCE_KIND_LABELS[e.kind] ?? e.kind}</span>
                    <span className="num text-right text-ink">
                      {e.n} kayıt{e.net ? ` · ${formatTL(e.net)}` : e.card ? ` · kart ${formatTL(e.card)}` : ""}
                      {e.net ? <span className="block text-[11.5px] text-ink-3">net, KDV hariç</span> : e.card ? <span className="block text-[11.5px] text-ink-3">KDV dahil tahsilat · KDV hariç ≈ {formatTL(e.card / 1.2)}</span> : null}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-ink-3">Bu ay için belge yok.</p>
              )}
              {auditDocs.length ? (
                <div className="mt-1 border-t border-line pt-2">
                  <p className="mb-1 text-[12px] font-semibold text-ink-3">Ciro yeniden hesaplama belgeleri</p>
                  {auditDocs.map((d) => (
                    <div key={d.id} className="flex justify-between gap-3">
                      <span className="text-ink-2">
                        {DOC_KINDS[d.kind as DocKind]?.label ?? d.kind}
                        {d.counterparty ? ` · ${d.counterparty}` : ""}
                        {d.file_id ? (
                          <>
                            {" · "}
                            <a href={`/api/dosya/${d.file_id}`} className="underline underline-offset-2 hover:text-ink">
                              {d.file_name ?? "dosya"}
                            </a>
                          </>
                        ) : null}
                      </span>
                      <span className="num shrink-0 text-ink">
                        {d.kind === "sgk_personel" ? (
                          `${formatNumber(d.amount)} kişi`
                        ) : (
                          <>
                            {formatTL(d.amount)} <span className="text-[11.5px] text-ink-3">{d.vat_included ? "KDV dahil" : "KDV hariç"}</span>
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
              {docs.map((d) => (
                <div key={d.id} className="mt-2 rounded-[var(--radius-control)] border border-line p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Belge talebi</span>
                    <Badge tone={d.status === "beklemede" ? "warn" : d.status === "kismen" ? "warn" : d.status === "kapandi" ? "neutral" : "good"}>
                      {d.status === "beklemede" ? `Bekleniyor · ${formatDate(d.due_date)}` : d.status === "kismen" ? "Kısmen yanıtlandı" : d.status === "kapandi" ? "Kapandı (karar verildi)" : "Yanıtlandı"}
                    </Badge>
                  </div>
                  <ul className="mt-1.5 space-y-0.5">
                    {[...d.items, ...(d.item_files?.diger?.length ? ["diger"] : [])].map((i) => {
                      const ids = d.item_files?.[i] ?? [];
                      return (
                        <li key={i} className="flex flex-wrap items-baseline gap-x-2">
                          <span className={ids.length ? "text-ink" : "text-ink-3"}>
                            <span aria-hidden>{ids.length ? "■ " : "□ "}</span>
                            {i === "diger" ? "Diğer ekler" : (DOC_LABEL.get(i) ?? i)}
                          </span>
                          {ids.length ? (
                            ids.map((fid) => (
                              <a key={fid} href={`/api/dosya/${fid}`} className="text-[12px] text-brand-600 hover:underline">
                                {fileNames.get(fid) ?? `dosya #${fid}`}
                              </a>
                            ))
                          ) : (
                            <span className="text-[12px] text-ink-3">{d.status === "kapandi" || d.status === "yanitlandi" ? "gönderilmedi" : "bekleniyor"}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {d.response_text ? <p className="mt-1.5 whitespace-pre-line border-l-2 border-line-strong pl-2 text-ink-2">{d.response_text}</p> : null}
                </div>
              ))}
            </CardBody>
          </Card>

          {canManage && next ? (
            <Card>
              <CardHeader title="Diğer işlemler" description="Sıra dışı bir adım gerekirse" />
              <div className="divide-y divide-line">
                {next.step !== "belge" ? (
                  <OtherStep title="Kiracıdan ek belge iste">
                    <DocRequestForm caseId={c.id} message={defaultMessage} checked={suggested} />
                  </OtherStep>
                ) : null}
                {next.step !== "yerinde" ? (
                  <OtherStep title="Yerinde denetim sonucu gir">
                    <FieldAuditForm caseId={c.id} />
                  </OtherStep>
                ) : null}
                {next.step !== "karar" ? (
                  <OtherStep title="Doğrudan karar ver ve kapat">
                    <DecisionForm caseId={c.id} estGap={risk?.est_turnover_gap ?? null} zFill={zFill} />
                  </OtherStep>
                ) : null}
              </div>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}

type CaseEvent = { id: number; kind: string; body: string; data: Record<string, unknown>; created_at: Date; author: string | null; author_role: string | null };

function TimelineEvent({ e, last }: { e: CaseEvent; last: boolean }) {
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {!last ? <span aria-hidden className="absolute top-4 bottom-0 left-[4px] w-px bg-line" /> : null}

                  <span className={`mt-[5px] size-[9px] shrink-0 rounded-full ring-4 ring-surface ${e.kind === "karar" ? "bg-good" : e.kind === "kiraci_yaniti" ? "bg-[#2b5fd9]" : "bg-ink"}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-ink">
                      {EVENT_LABELS[e.kind] ?? e.kind}
                      <span className="ml-2 font-normal text-ink-3">
                        {formatDateTime(e.created_at)}
                        {e.author ? ` · ${e.author}` : ""}
                        {e.author_role ? ` (${ROLE_LABELS[e.author_role as Role]})` : ""}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[13px] whitespace-pre-line text-ink-2">{e.body}</p>
                    {e.kind === "yerinde_denetim" && e.data?.zMatches ? (
                      <p className={`mt-0.5 text-[12.5px] ${e.data.zMatches === "hayir" ? "font-medium text-critical" : "text-ink-3"}`}>
                        Z raporu beyanla uyumlu mu: {e.data.zMatches === "evet" ? "Evet" : e.data.zMatches === "hayir" ? "Hayır" : "Belirlenmedi"}
                      </p>
                    ) : null}
                    {e.kind === "karar" && (e.data?.belgeliFark != null || e.data?.tahakkuk) ? (
                      <p className="mt-0.5 text-[12.5px] text-ink-3">
                        {e.data.belgeliFark != null ? `Belgeli fark ${formatTL(Number(e.data.belgeliFark))}` : ""}
                        {e.data.asimTeyidi ? " · belgeli farkı aşan tutar teyit edildi" : ""}
                        {e.data.ayniKisi ? " · vakayı açan ve karar veren aynı kişi" : ""}
                        {e.data.tahakkuk ? ` · tahakkuk: ${String(e.data.tahakkuk)}` : ""}
                      </p>
                    ) : null}
                    {Array.isArray(e.data?.files) && e.data.files.some((f: unknown) => typeof f === "object") ? (
                      <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
                        {(e.data.files as { id: number; name: string }[]).map((f) => (
                          <li key={f.id}>
                            <a href={`/api/dosya/${f.id}`} className="underline underline-offset-2 hover:text-ink">
                              {f.name}
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {Array.isArray(e.data?.items) ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {(e.data.items as string[]).map((it) => (
                          <Badge key={it}>{DOC_LABEL.get(it) ?? it}</Badge>
                        ))}
                        {e.data.dueDate ? <Badge tone="warn">Son tarih {formatDate(String(e.data.dueDate))}</Badge> : null}
                      </div>
                    ) : null}
                  </div>
                </li>

  );
}

function OtherStep({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-[13px] font-medium text-ink select-none hover:bg-hover-soft">
        <Tx>{title}</Tx>
        <span aria-hidden className="text-ink-3 transition-transform group-open:rotate-90">›</span>
      </summary>
      <div className="px-4 pt-1 pb-4">{children}</div>
    </details>
  );
}

function DocRequestForm({ caseId, message, checked }: { caseId: number; message: string; checked: string[] }) {
  return (
    <ActionForm action={requestDocuments} submitLabel="Talebi gönder" variant="secondary">
      <input type="hidden" name="caseId" value={caseId} />
      <fieldset className="space-y-1.5">
        <legend className="mb-1 text-[13px] font-medium text-ink-2">
          <Tx>İstenen belgeler</Tx>
        </legend>
        {DOC_ITEMS.map((d) => (
          <label key={d.value} className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" name="items" value={d.value} defaultChecked={checked.includes(d.value)} className="size-4 accent-ink" /> <Tx>{d.label}</Tx>
          </label>
        ))}
      </fieldset>
      <Field label="Kiracıya mesaj" htmlFor="msg">
        <Textarea id="msg" name="message" required defaultValue={message} />
      </Field>
      <Field label="Yanıt süresi (gün)" htmlFor="due">
        <Input id="due" name="dueDays" type="number" min={3} max={30} defaultValue={7} className="w-24" />
      </Field>
    </ActionForm>
  );
}

function FieldAuditForm({ caseId }: { caseId: number }) {
  return (
    <ActionForm action={recordFieldAudit} submitLabel="Sonucu kaydet">
      <input type="hidden" name="caseId" value={caseId} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Ziyaret tarihi" htmlFor="vd">
          <Input id="vd" name="visitDate" type="date" defaultValue={todayIstanbul()} max={todayIstanbul()} min={addDays(todayIstanbul(), -60)} required />
        </Field>
        <Field label="Yöntem" htmlFor="mt">
          <Select id="mt" name="method" defaultValue="test_alisveris">
            <option value="test_alisveris">Test alışverişi</option>
            <option value="yazarkasa_kontrolu">Yazarkasa kontrolü</option>
            <option value="mali_hafiza">Mali hafıza raporu</option>
            <option value="gozlem">Gözlem / sayım</option>
          </Select>
        </Field>
      </div>
      <Field label="Z raporu beyanla uyumlu mu?" htmlFor="zm">
        <Select id="zm" name="zMatches" defaultValue="bilinmiyor">
          <option value="evet">Evet</option>
          <option value="hayir">Hayır</option>
          <option value="bilinmiyor">Belirlenmedi</option>
        </Select>
      </Field>
      <Field label="Gözlemler" htmlFor="ob">
        <Textarea id="ob" name="observed" required placeholder="Fiş kesilip kesilmediği, ikinci kasa, ürün fiyatları, mali hafıza sonucu…" />
      </Field>
    </ActionForm>
  );
}

type ZFill = { net: number; n: number; declared: number; gap: number; basis: string; source: string };

function DecisionForm({ caseId, estGap, zFill }: { caseId: number; estGap: number | null; zFill: ZFill | null }) {
  return (
    <ActionForm action={decideCase} submitLabel="Kararı kaydet">
      <input type="hidden" name="caseId" value={caseId} />
      <Field label="Karar" htmlFor="dc">
        <Select id="dc" name="decision" defaultValue="" required>
          <option value="" disabled>
            Seçin
          </option>
          <option value="dogrulandi">Fark doğrulandı</option>
          <option value="kismen_dogrulandi">Kısmen doğrulandı</option>
          <option value="dogrulanmadi">Fark doğrulanmadı</option>
        </Select>
      </Field>
      {estGap != null ? (
        <p className="text-[12.5px] text-ink-3">
          Model tahmini (doğrulanmamış, yalnız bilgi): <span className="num text-ink-2">{formatTL(estGap)}</span>. Doğrulanan tutar belgeden girilir; belgeli farkı aşan tutar ikinci teyit ister.
        </p>
      ) : null}
      {zFill ? (
        <div className="rounded-[var(--radius-control)] border border-line bg-surface-2 px-3 py-2 text-[12.5px] text-ink-2">
          <p>
            {zFill.source === "mutabakat" ? "Belgelerden yeniden hesaplanan ciro" : "Z net toplamı (KDV hariç)"} <span className="num text-ink">{formatTL(zFill.net)}</span>
            {zFill.n ? ` (${zFill.n} Z raporu)` : ""} − beyan <span className="num text-ink">{formatTL(zFill.declared)}</span> = belgeli fark{" "}
            <strong className="num text-ink">{formatTL(zFill.gap)}</strong>
          </p>
          <div className="mt-1.5">
            <FillFieldsButton fields={{ at: zFill.gap.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), bs: zFill.basis }}>
              Bu farkı forma yaz
            </FillFieldsButton>
          </div>
        </div>
      ) : null}
      <Field label="Doğrulanan ek ciro (TL, KDV hariç)" htmlFor="at" hint="Fark doğrulandıysa zorunlu. Örnek: 1.250.000,50">
        <Input id="at" name="additionalTurnover" inputMode="decimal" autoComplete="off" placeholder="0,00" />
      </Field>
      <Field label="Dayanak belge" htmlFor="bs" hint="Fark doğrulandıysa zorunlu: belge türü, tarih veya numara">
        <Input id="bs" name="basis" placeholder="Ör. ÖKC mali hafıza raporu, 12.12.2026" />
      </Field>
      <Field label="Gerekçe" htmlFor="nt">
        <Textarea id="nt" name="note" required placeholder="Hangi belgeyle doğrulandı, kiracı ne yanıt verdi…" />
      </Field>
      <label className="flex items-start gap-2 text-[12.5px] text-ink-2">
        <input type="checkbox" name="teyitAsim" className="mt-0.5" />
        <span>Belgeli farkı aşan tutarı onaylıyorum (yalnız tutar belgeli farkı ya da beyanın yarısını aşıyorsa gerekir; dayanağı yukarıya yazın).</span>
      </label>
    </ActionForm>
  );
}
