"use client";

import { useActionState } from "react";
import { ArrowRight, MailCheck } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { authField } from "@/components/layout/auth-shell";
import { requestReset, type LinkState } from "@/server/actions/password-links";

export function ResetRequestForm() {
  const t = useT();
  const [state, action, pending] = useActionState<LinkState, FormData>(requestReset, {});
  if (state.ok) {
    return (
      <div role="status" className="mt-6 flex gap-3 rounded-[12px] border border-[#3cc6b3]/30 bg-[#0e7c73]/15 px-4 py-3.5 text-[14px] leading-relaxed text-white/85">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-[#6fd6c7]" aria-hidden />
        <span>{t(state.message ?? "")}</span>
      </div>
    );
  }
  return (
    <form action={action} noValidate className="mt-6 space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="sifirla-eposta" className="block text-[13px] font-medium text-white/80">
          {t("E-posta adresi")}
        </label>
        <input
          id="sifirla-eposta"
          name="email"
          type="email"
          autoComplete="username"
          autoFocus
          required
          placeholder="ad.soyad@sirket.com.tr"
          aria-invalid={state.field === "email" || undefined}
          className={cn(authField, state.field === "email" && "border-[#ff6b5e]/70")}
        />
      </div>
      {state.error ? (
        <p role="alert" className="rounded-[10px] border border-[#ff6b5e]/35 bg-[#ff6b5e]/10 px-3.5 py-2.5 text-[13px] text-[#ffb4ac]">
          {t(state.error)}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-white text-[14.5px] font-semibold text-[#0f1b33] transition-colors hover:bg-white/90 disabled:opacity-60">
        {pending ? t("Gönderiliyor…") : t("Sıfırlama bağlantısı gönder")}
        {pending ? null : <ArrowRight className="size-4" aria-hidden />}
      </button>
    </form>
  );
}
