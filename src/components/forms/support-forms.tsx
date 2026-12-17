"use client";

import { useState } from "react";
import { ActionForm } from "./action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { formatMonth } from "@/lib/format";
import {
  BODY_MAX,
  CATEGORIES,
  CATEGORY_INFO,
  MAX_ATTACHMENTS,
  OUTCOME_INFO,
  outcomesFor,
  PRIORITIES,
  PRIORITY_INFO,
  RATING_LABELS,
  SUBJECT_MAX,
  type SupportCategory,
} from "@/domain/support";
import { closeTicket, createTicket, reopenTicket, replyTicket } from "@/server/actions/support";

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.csv,.xml,.zip";

type UnitOption = { unit_id: number; unit_code: string; brand: string; mall: string };

/** Seçilen dosyaların adı ve boyutu (gönderimden önce kullanıcı neyi eklediğini görsün). */
function FilePick({ name = "files" }: { name?: string }) {
  const t = useT();
  const [files, setFiles] = useState<{ name: string; size: number }[]>([]);
  const over = files.length > MAX_ATTACHMENTS;
  return (
    <div className="space-y-1.5">
      <input
        type="file"
        name={name}
        multiple
        accept={ACCEPT}
        className="block w-full text-[13px]"
        onChange={(e) => setFiles(Array.from(e.currentTarget.files ?? []).map((f) => ({ name: f.name, size: f.size })))}
      />
      {files.length ? (
        <ul className="space-y-0.5 text-[12px] text-ink-2">
          {files.map((f, i) => (
            <li key={i} className={cn("flex gap-2", f.size > 5 * 1024 * 1024 && "text-critical")}>
              <span className="truncate">{f.name}</span>
              <span className="num shrink-0 text-ink-3">{(f.size / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className={cn("text-[12px]", over ? "text-critical" : "text-ink-3")}>{t("PDF, JPG, PNG, Excel, CSV, XML veya ZIP · en çok {n} dosya, dosya başına 5 MB", { n: MAX_ATTACHMENTS })}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Yeni talep                                                           */
/* ------------------------------------------------------------------ */

export function NewTicketForm({
  mode,
  initialCategory,
  units,
  months,
  fixedRef,
  hidden,
  initialUnit,
  initialPeriod,
  page,
  version,
}: {
  /** taraf: kullanıcı denetim ekibine yazar; denetci: denetim ekibi kiracıyla yazışma başlatır. */
  mode: "taraf" | "denetci";
  initialCategory: SupportCategory | "";
  units: UnitOption[];
  months: string[];
  /** Adresten gelen bağlı kayıt (vaka ya da belge talebi): seçim yerine sabit satır. */
  fixedRef: string | null;
  hidden: Record<string, string>;
  initialUnit: string;
  initialPeriod: string;
  page: string;
  version: string | null;
}) {
  const t = useT();
  const [category, setCategory] = useState<SupportCategory | "">(initialCategory);
  const [priority, setPriority] = useState("normal");
  // Sistem sorununda sayfa adresi: adresle gelmediyse önceki sayfa (aynı site) önerilir.
  const suggestPage = (el: HTMLInputElement | null) => {
    if (!el || el.value || page || !document.referrer) return;
    try {
      const u = new URL(document.referrer);
      if (u.origin === window.location.origin && !u.pathname.startsWith("/destek")) el.value = u.pathname + u.search;
    } catch {
      /* yok sayılır */
    }
  };
  const showPeriod = category === "beyan" || category === "bulgu";
  return (
    <ActionForm action={createTicket} submitLabel={mode === "denetci" ? "Yazışmayı başlat" : "Talebi gönder"} resetOnSuccess={false} className="space-y-4">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold text-ink">
          {t("Konu türü")}
          <span aria-hidden className="text-critical"> *</span>
        </legend>
        <div className="divide-y divide-line-soft overflow-hidden rounded-[var(--radius-control)] border border-line-strong">
          {CATEGORIES.map((c) => (
            <label key={c} className={cn("flex cursor-pointer items-start gap-3 px-3 py-2 hover:bg-hover-soft", category === c && "bg-brand-50 hover:bg-brand-50")}>
              <input type="radio" name="category" value={c} required checked={category === c} onChange={() => setCategory(c)} className="mt-[3px] size-3.5 accent-brand-600" />
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium text-ink">{t(CATEGORY_INFO[c].label)}</span>
                <span className="block text-[12px] text-ink-3">{t(CATEGORY_INFO[c].hint)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {fixedRef ? (
        <div className="rounded-[var(--radius-control)] border border-line bg-surface-2 px-3 py-2 text-[13px]">
          <span className="text-ink-3">{t("İlgili kayıt")}: </span>
          <span className="font-medium text-ink">{fixedRef}</span>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={mode === "denetci" ? "Kiracı / mağaza" : "İlgili mağaza"} htmlFor="destek-magaza" hint={mode === "denetci" ? "Yazışmayı mağazanın kiracısı portalda görür" : "İsteğe bağlı"}>
            <Select id="destek-magaza" name="unitId" defaultValue={initialUnit} required={mode === "denetci"}>
              <option value="">{t(mode === "denetci" ? "Mağaza seçin" : "Mağazaya bağlı değil")}</option>
              {units.map((u) => (
                <option key={u.unit_id} value={u.unit_id}>
                  {u.brand} · {u.unit_code} · {u.mall}
                </option>
              ))}
            </Select>
          </Field>
          {showPeriod || initialPeriod ? (
            <Field label="Dönem" htmlFor="destek-donem" hint="İsteğe bağlı">
              <Select id="destek-donem" name="period" defaultValue={initialPeriod}>
                <option value="">{t("Döneme bağlı değil")}</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {formatMonth(m)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
        <Field label="Konu" htmlFor="destek-konu" hint={category === "sistem" ? "Ör. Excel yüklemesinde “satır 4: dönem hatalı” uyarısı" : category === "bulgu" ? "Ör. Kasım 2026 Z raporu farkına itiraz" : undefined}>
          <Input id="destek-konu" name="subject" required minLength={5} maxLength={SUBJECT_MAX} autoComplete="off" />
        </Field>
        <Field label="Öncelik" htmlFor="destek-oncelik" hint={t("İlk yanıt hedefi: {s}", { s: t(PRIORITY_INFO[priority as keyof typeof PRIORITY_INFO]?.target ?? "") })}>
          <Select id="destek-oncelik" name="priority" value={priority} onChange={(e) => setPriority(e.target.value)}>
            {[...PRIORITIES].reverse().map((p) => (
              <option key={p} value={p}>
                {t(PRIORITY_INFO[p].label)}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field
        label="Mesaj"
        htmlFor="destek-mesaj"
        hint={
          category === "sistem"
            ? "Ne yapmak istediniz, ne bekliyordunuz, ne oldu? Ekran görüntüsü eklemek çözümü hızlandırır."
            : category === "bulgu"
              ? "İtirazınızın gerekçesini ve dayanağını (Z raporu, POS ekstresi, fatura) yazın; belgeleri ekleyin."
              : category === "oneri"
                ? "Hangi işi kolaylaştıracağını ve kimlerin kullanacağını yazın."
                : "Şifre, kart numarası gibi gizli bilgileri yazmayın."
        }
      >
        <Textarea id="destek-mesaj" name="body" required minLength={5} maxLength={BODY_MAX} rows={8} className="min-h-40" />
      </Field>

      {category === "sistem" ? (
        <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
          <Field label="Sorunun yaşandığı sayfa" htmlFor="destek-sayfa" hint="Önceki sayfanın adresi önerildi; değiştirebilirsiniz">
            <Input id="destek-sayfa" name="page" ref={suggestPage} defaultValue={page} maxLength={300} placeholder="/portal/beyan" />
          </Field>
          <Field label="Sürüm" htmlFor="destek-surum" hint="Otomatik eklenir">
            <Input id="destek-surum" value={version ?? t("Geliştirme")} disabled readOnly />
          </Field>
        </div>
      ) : null}

      <Field label="Ekler" hint={undefined}>
        <FilePick />
      </Field>
    </ActionForm>
  );
}

/* ------------------------------------------------------------------ */
/* Yazışma: yanıt kutusu                                                */
/* ------------------------------------------------------------------ */

export function SupportComposer({ ticketId, manage, category, status }: { ticketId: number; manage: boolean; category: SupportCategory; status: string }) {
  const t = useT();
  const [internal, setInternal] = useState(false);
  const [next, setNext] = useState("");
  const outcomes = outcomesFor(category);
  return (
    <ActionForm action={replyTicket} submitLabel={internal ? "İç notu kaydet" : next === "cozuldu" ? "Gönder ve sonuçlandır" : next === "bilgi_bekleniyor" ? "Gönder ve bilgi iste" : "Gönder"} className="space-y-3">
      <input type="hidden" name="ticketId" value={ticketId} />
      <label htmlFor="destek-yanit" className="sr-only">
        {t("Mesajınız")}
      </label>
      <Textarea
        id="destek-yanit"
        name="body"
        rows={5}
        maxLength={BODY_MAX}
        placeholder={t(internal ? "Yalnız denetim ekibinin göreceği not" : manage ? "Talep edene yanıtınız" : "Denetim ekibine mesajınız")}
        className={cn("min-h-28", internal && "border-warn/60 bg-warn-bg")}
      />
      <FilePick />
      {manage ? (
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 border-t border-line-soft pt-3">
          <label className="flex items-center gap-2 text-[13px] text-ink-2">
            <input type="checkbox" name="internal" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="size-3.5 accent-brand-600" />
            {t("İç not (talep eden görmez)")}
          </label>
          {!internal ? (
            <label className="flex items-center gap-2 text-[13px] text-ink-2">
              <span className="whitespace-nowrap">{t("Gönderdikten sonra")}</span>
              <Select name="next" value={next} onChange={(e) => setNext(e.target.value)} className="h-8 w-auto text-[13px]">
                <option value="">{t(status === "yeni" ? "İncelemeye al" : "Durumu koru")}</option>
                <option value="bilgi_bekleniyor">{t("Bilgi bekleniyor")}</option>
                <option value="cozuldu">{t("Çözüldü")}</option>
              </Select>
            </label>
          ) : null}
          {!internal && next === "cozuldu" ? (
            <label className="flex items-center gap-2 text-[13px] text-ink-2">
              <span className="whitespace-nowrap">
                {t("Sonuç")}
                <span aria-hidden className="text-critical"> *</span>
              </span>
              <Select name="outcome" required defaultValue="" className="h-8 w-auto text-[13px]">
                <option value="" disabled>
                  {t("Seçin")}
                </option>
                {outcomes.map((o) => (
                  <option key={o} value={o}>
                    {t(OUTCOME_INFO[o].label)}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
        </div>
      ) : null}
    </ActionForm>
  );
}

/* ------------------------------------------------------------------ */
/* Kapatma, değerlendirme, yeniden açma                                  */
/* ------------------------------------------------------------------ */

function RatingField() {
  const t = useT();
  const [v, setV] = useState(0);
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-semibold text-ink">{t("Yanıttan memnun kaldınız mı?")}</legend>
      <div className="inline-flex overflow-hidden rounded-[var(--radius-control)] border border-line-strong">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} title={t(RATING_LABELS[n])} className={cn("flex h-8 w-10 cursor-pointer items-center justify-center border-l border-line-strong text-[13px] font-medium first:border-l-0 hover:bg-hover", v === n ? "bg-brand-600 text-white hover:bg-brand-600" : "bg-surface text-ink")}>
            <input type="radio" name="rating" value={n} className="sr-only" checked={v === n} onChange={() => setV(n)} />
            {n}
          </label>
        ))}
      </div>
      <p className="mt-1 text-[12px] text-ink-3">{v ? t(RATING_LABELS[v]) : t("1 = hiç memnun değilim, 5 = çok memnunum · isteğe bağlı")}</p>
    </fieldset>
  );
}

export function CloseTicketForm({ ticketId, party, rateOnly }: { ticketId: number; party: boolean; rateOnly?: boolean }) {
  const t = useT();
  return (
    <ActionForm action={closeTicket} submitLabel={rateOnly ? "Değerlendirmeyi gönder" : party ? "Onayla ve kapat" : "Talebi kapat"} variant={party ? "primary" : "secondary"} resetOnSuccess={false}>
      <input type="hidden" name="ticketId" value={ticketId} />
      {party ? (
        <>
          <RatingField />
          <label htmlFor="destek-degerlendirme" className="sr-only">
            {t("Görüşünüz")}
          </label>
          <Textarea id="destek-degerlendirme" name="ratingNote" rows={2} maxLength={1000} placeholder={t("Görüşünüz (isteğe bağlı)")} className="min-h-14" />
        </>
      ) : null}
    </ActionForm>
  );
}

export function ReopenTicketForm({ ticketId }: { ticketId: number }) {
  const t = useT();
  return (
    <ActionForm action={reopenTicket} submitLabel="Yeniden aç" variant="secondary">
      <input type="hidden" name="ticketId" value={ticketId} />
      <label htmlFor="destek-yeniden" className="sr-only">
        {t("Yeniden açma gerekçesi")}
      </label>
      <Textarea id="destek-yeniden" name="reason" rows={3} minLength={10} maxLength={BODY_MAX} required placeholder={t("Sonuç neden yeterli değil? (en az 10 karakter)")} className="min-h-20" />
    </ActionForm>
  );
}
