"use client";

import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { approveAndSend, cancelDraft, rejectDraft, reopenDraft, saveDraft, submitDraft } from "@/server/actions/wizard";
import { useT } from "@/lib/i18n/client";

type Draft = { id: number; status: string; subject: string; body: string; recipients: string[]; cc: string[]; attachments: string[]; audience: string; lease_id: number | null };

/** Taslak düzenleyici: konu, alıcılar, metin ve ekler. */
export function DraftEditor({ draft, audiences, attachments, suggestions }: { draft: Draft; audiences: Record<string, string>; attachments: Record<string, string>; suggestions: { name: string; email: string; role: string }[] }) {
  const t = useT();
  return (
    <ActionForm action={saveDraft} submitLabel="Taslağı kaydet" variant="secondary" resetOnSuccess={false} key={`${draft.id}:${draft.status}`}>
      <input type="hidden" name="id" value={draft.id} />
      <div className="grid gap-3 md:grid-cols-[1fr_220px]">
        <Field label={t("Konu")} htmlFor="d-subject">
          <Input id="d-subject" name="subject" defaultValue={draft.subject} required maxLength={200} />
        </Field>
        <Field label={t("Alıcı grubu")} htmlFor="d-aud">
          <Select id="d-aud" name="audience" defaultValue={draft.audience}>
            {Object.entries(audiences).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t("Alıcılar")} htmlFor="d-to" hint={t("Virgülle ayırın. Her alıcıya ayrı e-posta gider.")}>
        <Input id="d-to" name="recipients" defaultValue={draft.recipients.join(", ")} list="d-oneriler" placeholder="ad.soyad@firma.com.tr" />
      </Field>
      <Field label={t("Bilgi (CC)")} htmlFor="d-cc">
        <Input id="d-cc" name="cc" defaultValue={draft.cc.join(", ")} list="d-oneriler" />
      </Field>
      <datalist id="d-oneriler">
        {suggestions.map((s) => (
          <option key={s.email} value={s.email}>
            {s.name}
          </option>
        ))}
      </datalist>
      <Field label={t("Metin")} htmlFor="d-body">
        <Textarea id="d-body" name="body" defaultValue={draft.body} required rows={18} className="font-[inherit] text-[13.5px] leading-relaxed" />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium text-ink">{t("Ekler")}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1.5">
          {Object.entries(attachments)
            .filter(([k]) => k !== "magaza_docx" || draft.lease_id)
            .map(([k, v]) => (
              <label key={k} className="flex items-center gap-2 text-[13px] text-ink-2">
                <input type="checkbox" name="attachments" value={k} defaultChecked={draft.attachments.includes(k)} className="size-4 accent-[var(--color-action)]" />
                {t(v)}
              </label>
            ))}
        </div>
      </fieldset>
    </ActionForm>
  );
}

/** Onayla ve gönder: açık onay kutusu, kullanıcının gördüğü içeriğin özeti. */
export function ApproveForm({ id, sha, legal, recipients }: { id: number; sha: string; legal: boolean; recipients: number }) {
  const t = useT();
  return (
    <ActionForm action={approveAndSend} submitLabel="Onayla ve gönder" resetOnSuccess={false}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="sha" value={sha} />
      <label className="flex items-start gap-2 text-[13px] text-ink">
        <input type="checkbox" name="confirm" required className="mt-0.5 size-4 accent-[var(--color-action)]" />
        <span>{t("Metni, {n} alıcıyı ve ekleri kontrol ettim; bu e-postanın kurum adına gönderilmesini onaylıyorum.", { n: recipients })}</span>
      </label>
      {legal ? (
        <label className="flex items-start gap-2 text-[13px] text-ink">
          <input type="checkbox" name="hukuk" required className="mt-0.5 size-4 accent-[var(--color-action)]" />
          <span>{t("İhtarname taslağı avukat kontrolünden geçmeden kiracıya gönderilmeyecek.")}</span>
        </label>
      ) : null}
    </ActionForm>
  );
}

export function SubmitForm({ id }: { id: number }) {
  return (
    <ActionForm action={submitDraft} submitLabel="Onaya sun" resetOnSuccess={false}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

export function RejectForm({ id }: { id: number }) {
  const t = useT();
  return (
    <ActionForm action={rejectDraft} submitLabel="Düzeltme iste" variant="secondary">
      <input type="hidden" name="id" value={id} />
      <Field label={t("Düzeltme notu")} htmlFor="d-note">
        <Textarea id="d-note" name="note" required minLength={5} maxLength={1000} rows={2} placeholder={t("Ör. Tutarları rapordaki tabloyla eşleştirin")} />
      </Field>
    </ActionForm>
  );
}

export function CancelForm({ id }: { id: number }) {
  return (
    <ActionForm action={cancelDraft} submitLabel="Taslağı iptal et" variant="danger" resetOnSuccess={false}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}

export function ReopenForm({ id }: { id: number }) {
  return (
    <ActionForm action={reopenDraft} submitLabel="Taslağa geri al" variant="secondary" resetOnSuccess={false}>
      <input type="hidden" name="id" value={id} />
    </ActionForm>
  );
}
