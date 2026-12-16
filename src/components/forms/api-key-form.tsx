"use client";

import { useActionState, useState } from "react";
import { AlertOctagon, Check, Copy, KeyRound } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import type { KeyState } from "@/server/actions/api-keys";

const SCOPES = [
  { value: "beyan:donem", label: "Dönem ciro beyanı (aylık, 3 aylık, yıllık)" },
  { value: "okc:z_raporu", label: "ÖKC Z raporu" },
  { value: "pos:gun_sonu", label: "Banka POS gün sonu" },
];

export function ApiKeyForm({
  action,
  malls,
  tenants,
}: {
  action: (s: KeyState, f: FormData) => Promise<KeyState>;
  malls: { id: number; name: string }[];
  tenants?: { id: number; name: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [copied, setCopied] = useState(false);
  const control = "h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";
  return (
    <div className="space-y-3">
      {state.key ? (
        <div className="rounded-[var(--radius-control)] border border-[#cfe7da] bg-good-bg p-3 text-[13px]">
          <p className="font-semibold text-[#0b4a2f]">{state.message}</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 truncate rounded bg-white px-2 py-1.5 font-mono text-[12.5px]">{state.key}</code>
            <button
              type="button"
              className={buttonClass("secondary", "sm")}
              onClick={() => {
                void navigator.clipboard.writeText(state.key!);
                setCopied(true);
              }}
            >
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Kopyalandı" : "Kopyala"}
            </button>
          </div>
        </div>
      ) : null}
      <form action={formAction} className="space-y-3">
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">Ad</span>
          <input name="name" required placeholder="Ör. Merkez ERP entegrasyonu" className={control} />
        </label>
        {tenants ? (
          <label className="block text-[13px]">
            <span className="mb-1.5 block font-medium text-ink-2">Kiracı</span>
            <select name="tenantId" className={control}>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">AVM</span>
          <select name="mallId" className={control}>
            {malls.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="space-y-1.5 text-[13px]">
          <legend className="mb-1 font-medium text-ink-2">Yetkiler <span className="font-normal text-ink-3">(yalnız gerekenleri seçin)</span></legend>
          {SCOPES.map((s) => (
            <label key={s.value} className="flex items-center gap-2">
              <input type="checkbox" name="scopes" value={s.value} className="size-4 accent-ink" /> {s.label}
              <code className="text-[11.5px] text-ink-3">{s.value}</code>
            </label>
          ))}
        </fieldset>
        <div className="flex items-center gap-3">
          <button disabled={pending} className={buttonClass("primary", "md")}>
            <KeyRound className="size-4" aria-hidden /> Anahtar oluştur
          </button>
          {state.error ? (
            <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
              <AlertOctagon className="size-4" aria-hidden /> {state.error}
            </p>
          ) : null}
        </div>
      </form>
    </div>
  );
}
