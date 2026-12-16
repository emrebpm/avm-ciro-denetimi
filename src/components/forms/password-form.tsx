"use client";

import { useActionState } from "react";
import { AlertOctagon, CheckCircle2, Loader2 } from "lucide-react";
import { Field, Input } from "@/components/ui/form";
import { buttonClass } from "@/components/ui/button";
import { changePassword, type AccountState } from "@/server/actions/account";

export function PasswordForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(changePassword, {});
  const err = (f: AccountState["field"]) => (state.field === f ? state.error : undefined);
  return (
    <form action={action} className="max-w-sm space-y-3">
      <Field label="Mevcut şifre" htmlFor="current" error={err("current")}>
        <Input id="current" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="Yeni şifre" htmlFor="next" error={err("next")} hint="En az 10 karakter, harf ve rakam">
        <Input id="next" name="next" type="password" autoComplete="new-password" required />
      </Field>
      <Field label="Yeni şifre (tekrar)" htmlFor="again" error={err("again")}>
        <Input id="again" name="again" type="password" autoComplete="new-password" required />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={buttonClass("primary", "md")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Şifreyi değiştir
        </button>
        {state.ok ? (
          <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
            <CheckCircle2 className="size-4" aria-hidden /> {state.message}
          </p>
        ) : state.error && !state.field ? (
          <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
            <AlertOctagon className="size-4" aria-hidden /> {state.error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
