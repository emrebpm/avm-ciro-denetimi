"use client";

import { useEffect } from "react";
import { useKeepForm } from "./use-keep-form";
import { AlertOctagon, CheckCircle2, Loader2, Upload } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import type { PortalState } from "@/server/actions/portal";

/** Dosya yükleme. Başarı iletisi yalnız yüklenen parti hâlâ onay bekliyorsa gösterilir (onay veya iptal sonrası kalkar). */
export function UploadForm({ action, accept, label, limit, pendingBatchId }: { action: (s: PortalState, f: FormData) => Promise<PortalState>; accept: string; label: string; limit: string; pendingBatchId?: number | null }) {
  // Hata dönünce seçilen dosya silinmez (React 19 form sıfırlaması); kullanıcı aynı dosyayı yeniden seçmek zorunda kalmaz.
  const { state, onSubmit, pending, ref } = useKeepForm(action, {} as PortalState);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state, ref]);
  return (
    <form ref={ref} onSubmit={onSubmit} className="space-y-3">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface-2 px-6 py-8 text-center hover:border-brand-500">
        <Upload className="size-6 text-ink-3" aria-hidden />
        <span className="text-sm font-medium">{label}</span>
        <span className="text-[12px] text-ink-3">{limit}</span>
        <input type="file" name="file" accept={accept} required className="text-[12.5px]" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={buttonClass("primary", "md")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Yükle ve doğrula
        </button>
        {state.error ? (
          <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
            <AlertOctagon className="size-4" aria-hidden /> {state.error}
          </p>
        ) : state.ok && state.batchId != null && state.batchId === pendingBatchId ? (
          <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
            <CheckCircle2 className="size-4" aria-hidden /> {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
