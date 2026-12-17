"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useKeepForm } from "./use-keep-form";
import { CheckCircle2, AlertOctagon, Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

export type FormState = { ok?: boolean; error?: string; message?: string; vars?: Record<string, string | number> };

/**
 * Server Action formu: gönderim sırasında düğmeyi kilitler, sonucu (başarı/hata) ikon ve metinle gösterir.
 * Başarılı gönderimden sonra form sıfırlanır; hata durumunda yazılan değerler korunur.
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  variant = "primary",
  className,
  resetOnSuccess = true,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel: string;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const { state, onSubmit, pending, ref } = useKeepForm(action, {} as FormState);
  const t = useT();
  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess, ref]);
  // Başarı mesajı 10 sn sonra kalkar: sonraki işlemlerle çelişen eski bir "onaylandı" ekranda kalmasın.
  const [dismissed, setDismissed] = useState<FormState | null>(null);
  useEffect(() => {
    if (!state.ok || !state.message) return;
    const timer = setTimeout(() => setDismissed(state), 10_000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <form ref={ref} onSubmit={onSubmit} aria-busy={pending} className={cn("space-y-3", className)}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Submit label={submitLabel} variant={variant} pending={pending} />
        {state.error ? (
          <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
            <AlertOctagon className="size-4" aria-hidden /> {t(state.error, state.vars)}
          </p>
        ) : state.ok && state.message && dismissed !== state ? (
          <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
            <CheckCircle2 className="size-4" aria-hidden /> {t(state.message, state.vars)}
          </p>
        ) : null}
      </div>
    </form>
  );
}

function Submit({ label, variant, pending }: { label: string; variant: "primary" | "secondary" | "danger"; pending: boolean }) {
  const t = useT();
  return (
    <button type="submit" disabled={pending} className={buttonClass(variant, "md")}>
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      {t(label)}
    </button>
  );
}
