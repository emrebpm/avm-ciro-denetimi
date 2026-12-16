"use client";

import { useActionState, useState } from "react";
import { AlertOctagon, CheckCircle2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { formatTL } from "@/lib/format";
import type { PortalState } from "@/server/actions/portal";

/** Satır içi düzeltme talebi: açılır panel, mevcut değerler önceden dolu. */
export function CorrectionDialog({ action, id, net, receipts }: { action: (s: PortalState, f: FormData) => Promise<PortalState>; id: number; net: number; receipts: number }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(action, {});
  if (state.ok) {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] text-good">
        <CheckCircle2 className="size-3.5" aria-hidden /> Talep iletildi
      </span>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-[12.5px] font-medium text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
        Düzeltme iste
      </button>
    );
  }
  const control = "h-8 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-[13px] focus:border-brand-500 focus:outline-none";
  return (
    <form action={formAction} className="w-72 space-y-2 rounded-[var(--radius-control)] border border-line bg-surface p-3 text-left shadow-[var(--shadow-pop)]">
      <input type="hidden" name="declarationId" value={id} />
      <p className="text-[12px] text-ink-3">Mevcut net {formatTL(net, 2)} · {receipts} fiş</p>
      <label className="block text-[12px] text-ink-2">
        Doğru net ciro (KDV hariç)
        <input name="net" type="number" step="0.01" min={0} defaultValue={net} className={control} required />
      </label>
      <label className="block text-[12px] text-ink-2">
        Doğru fiş adedi
        <input name="receiptCount" type="number" min={0} defaultValue={receipts} className={control} />
      </label>
      <label className="block text-[12px] text-ink-2">
        Gerekçe
        <textarea name="reason" required minLength={10} className={`${control} h-16 py-1`} placeholder="Ör. ikinci kasanın Z raporu eklenmemiş" />
      </label>
      <label className="block text-[12px] text-ink-2">
        Belge (Z raporu, fatura)
        <input name="attachment" type="file" accept=".pdf,.jpg,.jpeg,.png" className="mt-1 block w-full text-[12px]" />
      </label>
      {state.error ? (
        <p role="alert" className="flex items-center gap-1 text-[12px] text-critical">
          <AlertOctagon className="size-3.5" aria-hidden /> {state.error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button disabled={pending} className={buttonClass("primary", "sm")}>Gönder</button>
        <button type="button" onClick={() => setOpen(false)} className={buttonClass("ghost", "sm")}>Vazgeç</button>
      </div>
    </form>
  );
}
