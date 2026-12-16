"use client";

import { useActionState } from "react";
import { AlertOctagon, CheckCircle2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import type { FormState } from "./action-form";

/** Onay / ret kararı: tek form, iki düğme (düğmenin değeri karar olarak gönderilir). */
export function DecisionForm({
  action,
  hidden,
  approveLabel = "Onayla",
  rejectLabel = "Reddet",
  approveValue = "onaylandi",
  rejectValue = "reddedildi",
  notePlaceholder = "Not (ret için zorunlu)",
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  hidden: Record<string, string | number>;
  approveLabel?: string;
  rejectLabel?: string;
  approveValue?: string;
  rejectValue?: string;
  notePlaceholder?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  if (state.ok) {
    return (
      <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
        <CheckCircle2 className="size-4" aria-hidden /> {state.message}
      </p>
    );
  }
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input
        name="note"
        placeholder={notePlaceholder}
        aria-label="Karar notu"
        className="h-8 min-w-48 flex-1 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2.5 text-[13px] focus:border-brand-500 focus:outline-none"
      />
      <button name="decision" value={approveValue} disabled={pending} className={buttonClass("primary", "sm")}>
        {approveLabel}
      </button>
      <button name="decision" value={rejectValue} disabled={pending} className={buttonClass("secondary", "sm")}>
        {rejectLabel}
      </button>
      {state.error ? (
        <p role="alert" className="flex w-full items-center gap-1.5 text-[12.5px] text-critical">
          <AlertOctagon className="size-3.5" aria-hidden /> {state.error}
        </p>
      ) : null}
    </form>
  );
}
