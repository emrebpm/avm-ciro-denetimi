"use client";

import { useActionState, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { authField } from "@/components/layout/auth-shell";
import type { LinkState } from "@/server/actions/password-links";

/**
 * Yeni şifre formu (davet bağlantısı, sıfırlama bağlantısı ve ilk girişte zorunlu şifre belirleme). Başarılı olunca
 * sunucu doğrudan kullanıcının ana ekranına yönlendirir.
 */
export function NewPasswordForm({
  action,
  token,
  email,
  submitLabel,
}: {
  action: (p: LinkState, f: FormData) => Promise<LinkState>;
  token?: string;
  email: string;
  submitLabel: string;
}) {
  const t = useT();
  const [state, formAction, pending] = useActionState<LinkState, FormData>(action, {});
  const [show, setShow] = useState(false);
  const bad = "border-[#ff6b5e]/70 hover:border-[#ff6b5e]/80";
  return (
    <form action={formAction} noValidate className="mt-6 space-y-4">
      {token ? <input type="hidden" name="token" value={token} /> : null}
      {/* Şifre yöneticileri yeni şifreyi doğru hesaba kaydetsin diye e-posta da formda durur. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="space-y-1.5">
        <label htmlFor="yeni-sifre" className="block text-[13px] font-medium text-white/80">
          {t("Yeni şifre")}
        </label>
        <div className="relative">
          <input
            id="yeni-sifre"
            name="next"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            autoFocus
            required
            minLength={10}
            aria-invalid={state.field === "next" || undefined}
            aria-describedby="sifre-kurali"
            className={cn(authField, "pr-20", state.field === "next" && bad)}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-pressed={show}
            className="absolute inset-y-0 right-2 my-auto h-7 rounded-[6px] px-2 text-[12px] font-medium text-white/60 hover:bg-white/10 hover:text-white"
          >
            {show ? t("Gizle") : t("Göster")}
          </button>
        </div>
        <p id="sifre-kurali" className="text-[12.5px] text-white/50">
          {t("En az 10 karakter; en az bir harf ve bir rakam.")}
        </p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="yeni-sifre-tekrar" className="block text-[13px] font-medium text-white/80">
          {t("Yeni şifre (tekrar)")}
        </label>
        <input
          id="yeni-sifre-tekrar"
          name="again"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          aria-invalid={state.field === "again" || undefined}
          className={cn(authField, state.field === "again" && bad)}
        />
      </div>
      {state.error ? (
        <p role="alert" className="rounded-[10px] border border-[#ff6b5e]/35 bg-[#ff6b5e]/10 px-3.5 py-2.5 text-[13px] text-[#ffb4ac]">
          {t(state.error)}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-white text-[14.5px] font-semibold text-[#0f1b33] transition-colors hover:bg-white/90 disabled:opacity-60">
        {pending ? t("Kaydediliyor…") : submitLabel}
        {pending ? null : <ArrowRight className="size-4" aria-hidden />}
      </button>
    </form>
  );
}
