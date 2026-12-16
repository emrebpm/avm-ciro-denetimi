"use client";

import { useState } from "react";
import { Input } from "@/components/ui/form";
import { useT } from "@/lib/i18n/client";

/*
 * Bildirim tercihi alanları denetimli (controlled): React form eylemi bittiğinde denetimsiz alanları sıfırlar,
 * hata mesajında kullanıcının yazdığı numara kaybolmasın.
 */

export function DigestField({ initial }: { initial: boolean }) {
  const t = useT();
  const [on, setOn] = useState(initial);
  return (
    <label className="flex items-start gap-2 text-[13px]">
      <input type="checkbox" name="haftalikOzet" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand-600)]" />
      <span>
        <span className="font-medium text-ink">{t("Haftalık özet e-postası")}</span>
        <span className="block text-ink-3">{t("Her pazartesi 08:30'da: riskli kiracılar, eksik beyanlar, süresi geçen belge talepleri; her satır tek tıkla ilgili ekranı açar.")}</span>
      </span>
    </label>
  );
}

export function ReminderFields({ phone: phone0, channel: channel0, consent: consent0 }: { phone: string; channel: string; consent: boolean }) {
  const t = useT();
  const [phone, setPhone] = useState(phone0);
  const [channel, setChannel] = useState(channel0);
  const [consent, setConsent] = useState(consent0);
  return (
    <>
      <label className="block text-[13px]">
        <span className="mb-1.5 block font-medium text-ink-2">{t("Cep telefonu")}</span>
        <Input name="telefon" type="tel" inputMode="tel" autoComplete="tel" placeholder="05xx xxx xx xx" value={phone} onChange={(e) => setPhone(e.target.value)} className="max-w-60" />
      </label>
      <fieldset className="text-[13px]">
        <legend className="mb-1.5 font-medium text-ink-2">{t("Kanal")}</legend>
        <div className="flex flex-wrap gap-4">
          {(
            [
              ["whatsapp", "WhatsApp"],
              ["sms", "SMS"],
              ["yok", "Kapalı"],
            ] as const
          ).map(([v, label]) => (
            <label key={v} className="flex items-center gap-1.5">
              <input type="radio" name="kanal" value={v} checked={channel === v} onChange={() => setChannel(v)} className="size-4 accent-[var(--color-brand-600)]" />
              {t(label)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-start gap-2 text-[12.5px] text-ink-2">
        <input type="checkbox" name="onay" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand-600)]" />
        <span>{t("Beyan son günü yaklaşınca bu numaraya bilgilendirme mesajı gönderilmesini kabul ediyorum. Numaram yalnız bu hatırlatma için kullanılır; buradan istediğim zaman kapatabilirim.")}</span>
      </label>
    </>
  );
}
