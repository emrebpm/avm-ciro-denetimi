"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarCheck, CheckCircle2, Loader2, X } from "lucide-react";
import { requestMeeting, type LeadState } from "@/server/actions/demo-lead";
import { useT } from "@/lib/i18n/client";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MEETING_EVENT } from "./events";


const inputClass =
  "h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-[14px] text-ink outline-none placeholder:text-ink-3 focus:border-brand-500 focus:ring-[3px] focus:ring-brand-500/15 aria-[invalid=true]:border-critical";

/**
 * Demo içindeki "Görüşme talep edin" düğmesi ve penceresi (yalnız demo ortamında, sunum modunda değil).
 * Talep src/server/actions/demo-lead.ts ile demo sıfırlamasından etkilenmeyen satis şemasına yazılır.
 * Alanlar denetimli: hata dönünce yazılanlar kaybolmaz.
 */
export function MeetingRequest() {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState<LeadState, FormData>(requestMeeting, {});
  const [v, setV] = useState({ ad: "", kurum: "", iletisim: "", notlar: "" });

  useEffect(() => {
    const open = () => ref.current?.showModal();
    window.addEventListener(MEETING_EVENT, open);
    return () => window.removeEventListener(MEETING_EVENT, open);
  }, []);

  const field = (name: keyof typeof v, label: string, opts: { type?: string; autoComplete?: string; placeholder?: string } = {}) => (
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium text-ink">{t(label)}</span>
      <input
        name={name}
        type={opts.type ?? "text"}
        autoComplete={opts.autoComplete}
        placeholder={opts.placeholder ? t(opts.placeholder) : undefined}
        value={v[name]}
        onChange={(e) => setV((x) => ({ ...x, [name]: e.target.value }))}
        aria-invalid={state.field === name}
        required
        className={inputClass}
      />
    </label>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.showModal()}
        title={t("Kendi AVM'nizin verisiyle görmek için görüşme talep edin")}
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-action bg-action px-2.5 text-[13px] font-semibold text-white transition-colors hover:border-action-hover hover:bg-action-hover xl:px-3"
      >
        <CalendarCheck className="size-4" strokeWidth={2} aria-hidden />
        {/* xl altında yalnız simge: üst çubukta AVM seçicinin üstüne binmesin (1024 px ve tablet). */}
        <span className="hidden xl:inline">{t("Görüşme talep edin")}</span>
        <span className="sr-only xl:hidden">{t("Görüşme talep edin")}</span>
      </button>
      <dialog
        ref={ref}
        aria-labelledby="gorusme-baslik"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="m-auto w-[460px] max-w-[calc(100vw-24px)] rounded-[var(--radius-card)] border border-line bg-surface p-0 text-ink shadow-[var(--shadow-pop)] backdrop:bg-[rgba(1,4,9,0.55)]"
      >
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="gorusme-baslik" className="font-display text-[19px] font-bold tracking-[-0.01em]">
                {t("Kendi verinizle görün")}
              </h2>
              <p className="mt-1 text-[13px] text-ink-2">{t("30 dakikalık görüşmede AVM'nizin sözleşme ve beyan dosyasıyla nasıl çalışacağını gösterelim.")}</p>
            </div>
            <button type="button" onClick={() => ref.current?.close()} className="flex size-8 shrink-0 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink" aria-label={t("Kapat")}>
              <X className="size-4" aria-hidden />
            </button>
          </div>
          {state.ok ? (
            <div role="status" className="mt-5 flex items-start gap-2.5 rounded-[10px] border border-good/30 bg-good-bg px-3.5 py-3 text-[13.5px]">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
              <p>{t(state.message ?? "")}</p>
            </div>
          ) : (
            <form
              action={(fd) => {
                // E-postadaki bağlantının kaynak kodu (açılış sayfasında oturuma yazılır).
                fd.set("kaynak", sessionStorage.getItem("avm_demo_kaynak") ?? "");
                action(fd);
              }}
              className="mt-5 space-y-3"
            >
              {field("ad", "Ad soyad", { autoComplete: "name" })}
              {field("kurum", "AVM ya da şirket", { autoComplete: "organization" })}
              {field("iletisim", "Telefon ya da e-posta", { autoComplete: "email", placeholder: "05xx xxx xx xx ya da ad@firma.com" })}
              <label className="block">
                <span className="mb-1 block text-[13px] font-medium text-ink">
                  {t("Not")} <span className="font-normal text-ink-3">{t("(isteğe bağlı)")}</span>
                </span>
                <textarea
                  name="notlar"
                  rows={2}
                  value={v.notlar}
                  onChange={(e) => setV((x) => ({ ...x, notlar: e.target.value }))}
                  placeholder={t("Örneğin AVM sayısı, mağaza sayısı, uygun gün")}
                  className={cn(inputClass, "h-auto py-2")}
                />
              </label>
              {state.error ? (
                <p role="alert" className="text-[13px] text-critical">
                  {t(state.error)}
                </p>
              ) : null}
              <button disabled={pending} className={cn(buttonClass("primary", "md"), "w-full justify-center")}>
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {t("Görüşme talep et")}
              </button>
              <p className="text-[12px] leading-relaxed text-ink-3">
                {t("Bilgileriniz yalnız sizinle görüşme planlamak için BPM Türkiye'ye iletilir.")}{" "}
                <Link href="/aydinlatma" className="underline underline-offset-2 hover:text-ink" target="_blank">
                  {t("Aydınlatma metni")}
                </Link>
                {" · support@bpmturkey.com"}
              </p>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
