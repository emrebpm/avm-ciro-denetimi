"use client";

import { useActionState, useRef } from "react";
import { ArrowRight } from "lucide-react";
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
          <Input ref={emailRef} className="h-9" id="email" name="email" type="email" autoComplete="username" defaultValue={state.email} required />
        </Field>
        <Field label="Şifre" htmlFor="password">
          <Input ref={passRef} className="h-9" id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        {state.error ? (
          <p role="alert" className="rounded-[6px] border border-[#f7cbc6] bg-critical-bg px-3 py-2 text-[12.5px] text-critical">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" className="h-9 w-full" disabled={pending}>
          {pending ? "Giriş yapılıyor…" : "Giriş yap"}
        </Button>
      </form>

      {demoAccounts.length ? (
        <div>
          <div className="flex items-center gap-3 text-[12px] text-ink-3">
            <span className="h-px flex-1 bg-line" />
            Demo hesapları · şifre <span className="code text-ink-2">{demoPassword}</span>
            <span className="h-px flex-1 bg-line" />
          </div>
          <div className="mt-3 divide-y divide-line overflow-hidden rounded-[8px] border border-line">
            {demoAccounts.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => fill(a.email)}
                disabled={pending}
                className="group flex w-full items-center gap-3 bg-surface px-3 py-2 text-left text-[13px] transition-colors hover:bg-surface-2 disabled:opacity-60"
              >
                <span className="w-[118px] shrink-0 font-medium text-ink">{a.label}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-3">{a.role}</span>
                <ArrowRight className="size-3.5 shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
