"use client";

import { useKeepForm } from "./use-keep-form";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AlertOctagon, CheckCircle2, X } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatTL } from "@/lib/format";
import { AMOUNT_HINT, parseAmount } from "@/lib/number";
import type { PortalState } from "@/server/actions/portal";

export type CorrectionTarget = { id: number; label: string; gross: number; refunds: number; discounts: number; net: number; vat: number; cash: number; card: number; other: number; receipts: number };

const F = [
  ["brut", "Brüt satış", "gross"],
  ["iade", "İade", "refunds"],
  ["indirim", "İndirim", "discounts"],
  ["kdv", "KDV", "vat"],
  ["fisAdedi", "Fiş adedi", "receipts"],
  ["nakit", "Nakit", "cash"],
  ["kart", "Kredi / banka kartı", "card"],
  ["diger", "Diğer tahsilat", "other"],
] as const;
type Key = (typeof F)[number][0];

const fmt = (n: number, int = false) => n.toLocaleString("tr-TR", { minimumFractionDigits: int ? 0 : 2, maximumFractionDigits: int ? 0 : 2 });

/**
 * Düzeltme talebi: sağdan açılan panelde beyanın tüm alanları mevcut değerlerle dolu gelir.
 * Talep AVM finans onayına gider; onaylanırsa beyanın yeni sürümü oluşur, eski sürüm silinmez.
 */
export function CorrectionDialog({ action, target, variant = "link" }: { action: (s: PortalState, f: FormData) => Promise<PortalState>; target: CorrectionTarget; variant?: "link" | "button" }) {
  const [open, setOpen] = useState(false);
  const { state, onSubmit, pending, ref } = useKeepForm(action, {} as PortalState);
  const initial = useMemo(() => Object.fromEntries(F.map(([k, , src]) => [k, fmt(target[src], k === "fisAdedi")])) as Record<Key, string>, [target]);
  const [v, setV] = useState(initial);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const calc = useMemo(() => {
    const n = {} as Record<Key, number>;
    const errors: Partial<Record<Key, string>> = {};
    for (const [k] of F) {
      const x = v[k].trim() ? parseAmount(v[k]) : 0;
      if (x == null) errors[k] = `Sayı olarak yazın. ${AMOUNT_HINT}`;
      else if (x < 0) errors[k] = "Negatif olamaz";
      else if (k === "fisAdedi" && !Number.isInteger(x)) errors[k] = "Tam sayı olmalı";
      n[k] = x ?? 0;
    }
    const net = n.brut - n.iade - n.indirim;
    if (net < 0) errors.indirim ??= "İade ve indirim brüt satışı aşıyor";
    if (net > 0 && n.kdv / net > 0.21) errors.kdv ??= "KDV net cironun %20'sinden fazla olamaz";
    const paid = n.nakit + n.kart + n.diger;
    const payOk = paid === 0 || Math.abs(paid - (net + n.kdv)) <= Math.max(5, (net + n.kdv) * 0.01);
    const changed = F.filter(([k, , src]) => Math.abs(n[k] - target[src]) >= 0.005).length + (Math.abs(net - target.net) >= 0.005 ? 1 : 0);
    return { n, net, paid, payOk, errors, changed };
  }, [v, target]);

  if (state.ok) {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] text-good">
        <CheckCircle2 className="size-3.5" aria-hidden /> Talep iletildi
      </span>
    );
  }
  const control = "num h-9 w-full rounded-[var(--radius-control)] border bg-surface px-3 text-right text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={variant === "button" ? buttonClass("secondary", "sm") : "text-[12.5px] font-medium text-brand-500 underline decoration-brand-200 underline-offset-[3px] hover:decoration-brand-500"}
      >
        Düzeltme iste
      </button>
      {/* Diyalog body'ye taşınır: beyan formunun içinden açıldığında iç içe form olmaz (iç form gönderilemezdi). */}
      {open ? createPortal(
        <div className="fixed inset-0 z-50 flex justify-end font-normal whitespace-normal" role="dialog" aria-modal="true" aria-label={`Düzeltme talebi: ${target.label}`}>
          <button type="button" aria-label="Kapat" className="absolute inset-0 bg-ink/30" onClick={() => setOpen(false)} />
          <form ref={ref} onSubmit={onSubmit} className="relative flex h-full w-full max-w-[440px] flex-col overflow-y-auto border-l border-line bg-surface text-left shadow-[var(--shadow-pop)]">
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Düzeltme talebi</h2>
                <p className="mt-0.5 text-[12.5px] text-ink-3">{target.label}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className={buttonClass("ghost", "sm")} aria-label="Kapat">
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <div className="flex-1 space-y-4 px-5 py-4">
              <input type="hidden" name="declarationId" value={target.id} />
              <p className="text-[12.5px] text-ink-2">Doğru değerleri yazın. Değiştirmediğiniz alanlar aynı kalır. Talep AVM finans ekibinin onayına gider.</p>
              <div className="grid grid-cols-2 gap-3">
                {F.map(([k, label, src]) => {
                  const err = calc.errors[k];
                  const changed = !err && Math.abs(calc.n[k] - target[src]) >= 0.005;
                  return (
                    <label key={k} className="block text-[12.5px]">
                      <span className="mb-1 block font-medium text-ink-2">{label}</span>
                      <input
                        name={k}
                        inputMode={k === "fisAdedi" ? "numeric" : "decimal"}
                        autoComplete="off"
                        value={v[k]}
                        onChange={(e) => setV({ ...v, [k]: e.target.value })}
                        aria-invalid={!!err}
                        className={cn(control, err ? "border-critical" : changed ? "border-brand-500" : "border-line-strong")}
                      />
                      <span className={cn("mt-0.5 block text-[11.5px]", err ? "text-critical" : "text-ink-3")}>
                        {err ?? (changed ? `Mevcut ${k === "fisAdedi" ? fmt(target[src], true) : formatTL(target[src], 2)}` : " ")}
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="rounded-[var(--radius-control)] border border-line bg-surface-2 px-3 py-2 text-[12.5px]">
                <div className="flex justify-between">
                  <span className="text-ink-2">Net ciro (brüt − iade − indirim)</span>
                  <span className="num font-semibold">{formatTL(calc.net, 2)}</span>
                </div>
                <div className="flex justify-between text-ink-3">
                  <span>Mevcut net</span>
                  <span className="num">{formatTL(target.net, 2)}</span>
                </div>
                <p className={cn("mt-1", calc.payOk ? "text-ink-3" : "text-critical")}>
                  Tahsilat {formatTL(calc.paid, 2)} · net + KDV {formatTL(calc.net + calc.n.kdv, 2)}
                  {calc.payOk ? "" : " · tutarlar uyuşmuyor"}
                </p>
              </div>
              <label className="block text-[12.5px]">
                <span className="mb-1 block font-medium text-ink-2">Gerekçe</span>
                <textarea name="reason" required minLength={10} maxLength={1000} className="h-20 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 py-2 text-sm focus:border-brand-500 focus:outline-none" placeholder="Ör. ikinci kasanın Z raporu eklenmemiş" />
              </label>
              <label className="block text-[12.5px]">
                <span className="mb-1 block font-medium text-ink-2">Dayanak belge (PDF, JPG, PNG; en çok 5 MB)</span>
                <input name="attachment" type="file" accept=".pdf,.jpg,.jpeg,.png" className="block w-full text-[12.5px]" />
              </label>
              {state.error ? (
                <p role="alert" className="flex items-center gap-1 text-[12.5px] text-critical">
                  <AlertOctagon className="size-3.5" aria-hidden /> {state.error}
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-2 border-t border-line px-5 py-3">
              <button disabled={pending || Object.keys(calc.errors).length > 0 || !calc.payOk || calc.changed === 0} className={buttonClass("primary", "sm")}>
                Talebi gönder
              </button>
              <button type="button" onClick={() => setOpen(false)} className={buttonClass("ghost", "sm")}>
                Vazgeç
              </button>
              <span className="ml-auto text-[11.5px] text-ink-3">{calc.changed === 0 ? "Değişiklik yok" : `${calc.changed} alan değişti`}</span>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
