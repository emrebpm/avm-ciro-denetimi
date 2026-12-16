"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { resetUserPassword, type AdminState } from "@/server/actions/admin";

/** Kullanıcı listesinde "Şifre sıfırla": yeni geçici şifre bir kez, satırın içinde gösterilir. */
export function ResetPasswordButton({ id }: { id: number }) {
  const [state, action, pending] = useActionState<AdminState, FormData>(resetUserPassword, {});
  if (state.ok && state.password)
    return (
      <span className="text-[12px] text-ink-2" role="status">
        Yeni şifre: <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-ink select-all">{state.password}</code>
      </span>
    );
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <Button size="sm" variant="ghost" disabled={pending} title={state.error}>
        {state.error ? "Sıfırlanamadı" : "Şifre sıfırla"}
      </Button>
    </form>
  );
}
