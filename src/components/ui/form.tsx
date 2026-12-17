import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tx } from "./tx-node";

export const controlClass =
  "h-[var(--control-h)] w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-2.5 text-[14px] text-ink shadow-[0_1px_1px_rgba(15,27,51,0.03)] placeholder:text-ink-4 focus:border-brand-500 focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-brand-500)_18%,transparent)] focus:outline-none disabled:bg-surface-2 disabled:text-ink-3";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(controlClass, className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(controlClass, "pr-8", className)} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(controlClass, "h-auto min-h-20 py-2", className)} {...props} />;
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-field className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-[13px] font-semibold text-ink">
        {tx(label)}
      </label>
      {children}
      {error ? <p className="text-[12px] text-critical">{error}</p> : hint ? <p className="text-[12px] text-ink-3">{tx(hint)}</p> : null}
    </div>
  );
}
