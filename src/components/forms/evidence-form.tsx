"use client";

import { useActionState, useState } from "react";
import { AlertOctagon, CheckCircle2, Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PortalState } from "@/server/actions/portal";

type Device = { id: number; kind: string; serial_no: string; terminal_id: string | null; unit_code: string; bank: string | null; model: string | null };

/** Z raporu / POS gün sonu girişi: kâğıt rapordaki değerler ve isteğe bağlı taranmış dosya. */
export function EvidenceForm({ action, devices, defaultDate }: { action: (s: PortalState, f: FormData) => Promise<PortalState>; devices: Device[]; defaultDate: string }) {
  const [kind, setKind] = useState<"z_raporu" | "pos_gun_sonu">("z_raporu");
  const [state, formAction, pending] = useActionState(action, {});
  const fe = state.fieldErrors ?? {};
  const list = devices.filter((d) => (kind === "z_raporu" ? d.kind === "okc" : d.kind === "banka_pos"));
  const control = (err?: string) =>
    cn("h-9 w-full rounded-[var(--radius-control)] border bg-surface px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-100", err ? "border-critical" : "border-line-strong focus:border-brand-500");
  const f = (name: string, label: string, type = "text") => (
    <label className="block text-[13px]">
      <span className="mb-1.5 block font-medium text-ink-2">{label}</span>
      <input name={name} type={type} inputMode={type === "text" ? "decimal" : undefined} className={control(fe[name])} />
      {fe[name] ? <span className="mt-1 block text-[12px] text-critical">{fe[name]}</span> : null}
    </label>
  );
  return (
    <form action={formAction} className="space-y-4" key={kind}>
      <input type="hidden" name="kind" value={kind} />
      <div className="inline-flex rounded-[var(--radius-control)] border border-line-strong p-0.5" role="radiogroup" aria-label="Belge türü">
        {(["z_raporu", "pos_gun_sonu"] as const).map((k) => (
          <button
            type="button"
            key={k}
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn("rounded-[6px] px-3 py-1 text-[13px] font-medium", kind === k ? "bg-brand-600 text-white" : "text-ink-2 hover:bg-surface-2")}
          >
            {k === "z_raporu" ? "ÖKC Z raporu" : "Banka POS gün sonu"}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">{kind === "z_raporu" ? "Yazarkasa (ÖKC)" : "POS terminali"}</span>
          <select name={kind === "z_raporu" ? "cihazSeriNo" : "terminalId"} className={control()}>
            {list.map((d) => (
              <option key={d.id} value={kind === "z_raporu" ? d.serial_no : (d.terminal_id ?? d.serial_no)}>
                {d.unit_code} · {kind === "z_raporu" ? `${d.serial_no}${d.model ? ` (${d.model})` : ""}` : `${d.terminal_id} (${d.bank})`}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">İş günü</span>
          <input name="isGunu" type="date" defaultValue={defaultDate} max={defaultDate} className={control(fe.isGunu)} />
        </label>
      </div>
      {kind === "z_raporu" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {f("zNo", "Z no", "number")}
            {f("kumulatifToplam", "Kümülatif toplam")}
            {f("fisAdedi", "Fiş adedi", "number")}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {f("kdvHaricToplam", "KDV hariç toplam")}
            {f("kdvToplam", "KDV toplam")}
            {f("iadeToplam", "İade toplam")}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {f("nakitToplam", "Nakit")}
            {f("kartToplam", "Kart")}
            {f("digerToplam", "Diğer")}
          </div>
        </>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {f("kartToplam", "Kart toplamı (KDV dahil)")}
          {f("islemAdedi", "İşlem adedi", "number")}
          {f("iadeToplam", "İade toplamı")}
        </div>
      )}
      <label className="block text-[13px]">
        <span className="mb-1.5 block font-medium text-ink-2">Taranmış rapor (isteğe bağlı)</span>
        <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" className="text-[12.5px]" />
        <span className="mt-1 block text-[12px] text-ink-3">PDF, JPG veya PNG, en çok 5 MB. Dosya değiştirilemez biçimde saklanır; değerleri yukarıya rapordan aktarın.</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={buttonClass("primary", "md")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Kaydet
        </button>
        {state.error ? (
          <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
            <AlertOctagon className="size-4" aria-hidden /> {state.error}
          </p>
        ) : state.ok ? (
          <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
            <CheckCircle2 className="size-4" aria-hidden /> {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
