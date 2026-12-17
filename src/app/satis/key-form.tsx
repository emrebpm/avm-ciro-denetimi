"use client";

import { useActionState } from "react";
import { openSales } from "./actions";
import { buttonClass } from "@/components/ui/button";

export function SalesKeyForm() {
  const [state, action, pending] = useActionState<{ error?: string }, FormData>(openSales, {});
  return (
    <form action={action} className="mt-6 space-y-3">
      <label className="block">
        <span className="mb-1 block text-[13px] font-medium">Anahtar</span>
        <input
          name="anahtar"
          type="password"
          autoComplete="current-password"
          required
          className="h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-[14px] outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-500/15"
        />
      </label>
      {state.error ? (
        <p role="alert" className="text-[13px] text-critical">
          {state.error}
        </p>
      ) : null}
      <button disabled={pending} className={buttonClass("primary", "md")}>
        Aç
      </button>
    </form>
  );
}
