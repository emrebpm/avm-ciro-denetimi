"use client";

import { useActionState, useRef } from "react";
import { LogIn } from "lucide-react";
import { login, type LoginState } from "./actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";

type DemoAccount = { email: string; label: string; role: string };

export function LoginForm({ donus, demoAccounts, demoPassword }: { donus?: string; demoAccounts: DemoAccount[]; demoPassword?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);

  const fill = (email: string) => {
    if (emailRef.current) emailRef.current.value = email;
    if (passRef.current && demoPassword) passRef.current.value = demoPassword;
    passRef.current?.form?.requestSubmit();
  };

  return (
    <div className="space-y-6">
      <form action={action} className="space-y-4" noValidate>
        {donus ? <input type="hidden" name="donus" value={donus} /> : null}
        <Field label="E-posta" htmlFor="email">
          <Input ref={emailRef} id="email" name="email" type="email" autoComplete="username" defaultValue={state.email} required />
        </Field>
        <Field label="Şifre" htmlFor="password">
          <Input ref={passRef} id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        {state.error ? (
          <p role="alert" className="rounded-[var(--radius-control)] bg-critical-bg px-3 py-2 text-[13px] text-critical">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={pending}>
          <LogIn className="size-4" aria-hidden />
          {pending ? "Giriş yapılıyor…" : "Giriş yap"}
        </Button>
      </form>

      {demoAccounts.length ? (
        <div className="rounded-[var(--radius-card)] border border-line bg-surface-2 p-4">
          <p className="text-[13px] font-semibold text-ink">Demo hesapları</p>
          <p className="mt-0.5 text-[12.5px] text-ink-3">Tek tıkla ilgili rolle giriş yapın. Şifre: {demoPassword}</p>
          <div className="mt-3 grid gap-1.5">
            {demoAccounts.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => fill(a.email)}
                disabled={pending}
                className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2 text-left text-[13px] hover:border-brand-200 hover:bg-brand-50"
              >
                <span className="font-medium text-ink">{a.label}</span>
                <span className="truncate text-ink-3">{a.role}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
