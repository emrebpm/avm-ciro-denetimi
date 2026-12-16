"use client";

import { useActionState, useMemo, useState } from "react";
import { AlertOctagon, CheckCircle2, Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatTL } from "@/lib/format";
import type { PortalState } from "@/server/actions/portal";

const num = (s: string) => {
  const t = s.trim();
  if (!t) return 0;
  const v = Number(t.replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(v) ? v : NaN;
};

/**
 * Günlük beyan formu: net ciro ve tahsilat toplamı yazarken hesaplanır, tutarsızlık gönderimden önce gösterilir.
 * Aynı kontroller sunucuda tekrarlanır.
 */
export function DeclarationForm({
  action,
  units,
  defaultDate,
  missing,
}: {
  action: (s: PortalState, f: FormData) => Promise<PortalState>;
  units: { code: string; label: string }[];
  defaultDate: string;
  missing: { code: string; date: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [unit, setUnit] = useState(missing[0]?.code ?? units[0]?.code ?? "");
  const [date, setDate] = useState(missing[0]?.date ?? defaultDate);
  const [v, setV] = useState({ brut: "", iade: "", indirim: "", kdv: "", nakit: "", kart: "", diger: "", fisAdedi: "" });
  const calc = useMemo(() => {
    const brut = num(v.brut), iade = num(v.iade), indirim = num(v.indirim), kdv = num(v.kdv);
    const net = brut - iade - indirim;
    const paid = num(v.nakit) + num(v.kart) + num(v.diger);
    const gross = net + kdv;
    const payOk = paid === 0 || Math.abs(paid - gross) <= Math.max(5, gross * 0.01);
    return { net, paid, gross, payOk, vatRate: net > 0 ? kdv / net : null };
  }, [v]);
  const fe = state.fieldErrors ?? {};
  const field = (name: keyof typeof v, label: string, hint?: string) => (
    <label className="block text-[13px]">
      <span className="mb-1.5 block font-medium text-ink-2">{label}</span>
      <input
        name={name}
        inputMode="decimal"
        value={v[name]}
        onChange={(e) => setV({ ...v, [name]: e.target.value })}
        aria-invalid={!!fe[name]}
        className={cn(
          "num h-9 w-full rounded-[var(--radius-control)] border bg-surface px-3 text-right text-sm focus:outline-none focus:ring-2 focus:ring-brand-100",
          fe[name] ? "border-critical" : "border-line-strong focus:border-brand-500",
        )}
      />
      {fe[name] ? <span className="mt-1 block text-[12px] text-critical">{fe[name]}</span> : hint ? <span className="mt-1 block text-[12px] text-ink-3">{hint}</span> : null}
    </label>
  );
  const control = "h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";

  return (
    <form
      action={(fd) => {
        fd.set("net", String(Math.round(calc.net * 100) / 100));
        formAction(fd);
      }}
      className="space-y-5"
    >
      {missing.length ? (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="text-ink-3">Eksik günler:</span>
          {missing.slice(0, 8).map((m) => (
            <button
              type="button"
              key={`${m.code}${m.date}`}
              onClick={() => {
                setUnit(m.code);
                setDate(m.date);
              }}
              className={cn("rounded-full border px-2.5 py-0.5", unit === m.code && date === m.date ? "border-brand-600 bg-brand-50 text-brand-700" : "border-line-strong hover:bg-surface-2")}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">Mağaza</span>
          <select name="birimKodu" value={unit} onChange={(e) => setUnit(e.target.value)} className={control}>
            {units.map((u) => (
              <option key={u.code} value={u.code}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">İş günü</span>
          <input type="date" name="isGunu" value={date} max={defaultDate} onChange={(e) => setDate(e.target.value)} className={control} required />
          {fe.isGunu ? <span className="mt-1 block text-[12px] text-critical">{fe.isGunu}</span> : null}
        </label>
      </div>
      <fieldset>
        <legend className="mb-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-3">Satış (KDV hariç)</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          {field("brut", "Brüt satış")}
          {field("iade", "İade")}
          {field("indirim", "İndirim")}
        </div>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <div className="text-[13px]">
            <span className="mb-1.5 block font-medium text-ink-2">Net ciro (hesaplanan)</span>
            <div className={cn("num flex h-9 items-center justify-end rounded-[var(--radius-control)] border px-3 font-semibold", calc.net < 0 || Number.isNaN(calc.net) ? "border-critical bg-critical-bg text-critical" : "border-line bg-surface-2")}>
              {Number.isNaN(calc.net) ? "—" : formatTL(calc.net, 2)}
            </div>
            <span className="mt-1 block text-[12px] text-ink-3">Brüt − iade − indirim</span>
          </div>
          {field("kdv", "KDV", calc.vatRate != null ? `Net cironun %${(calc.vatRate * 100).toFixed(1).replace(".", ",")}'i` : undefined)}
          {field("fisAdedi", "Fiş adedi")}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-3">Tahsilat (KDV dahil)</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          {field("nakit", "Nakit")}
          {field("kart", "Kredi / banka kartı")}
          {field("diger", "Diğer", "Yemek kartı, hediye çeki…")}
        </div>
        <p className={cn("mt-2 flex items-center gap-1.5 text-[12.5px]", calc.payOk ? "text-ink-3" : "text-critical")}>
          {calc.payOk ? <CheckCircle2 className="size-3.5 text-good" aria-hidden /> : <AlertOctagon className="size-3.5" aria-hidden />}
          Tahsilat toplamı {formatTL(calc.paid, 2)} · net + KDV {formatTL(calc.gross, 2)}
          {calc.payOk ? "" : " · tutarlar uyuşmuyor"}
        </p>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <button disabled={pending || !calc.payOk || calc.net < 0} className={buttonClass("primary", "md")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          Beyanı gönder
        </button>
        <span className="text-[12px] text-ink-3">Gönderilen beyan kilitlenir; değişiklik yalnız düzeltme talebiyle yapılır.</span>
      </div>
      {state.error ? (
        <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
          <AlertOctagon className="size-4" aria-hidden /> {state.error}
        </p>
      ) : state.ok ? (
        <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
          <CheckCircle2 className="size-4" aria-hidden /> {state.message}
        </p>
      ) : null}
    </form>
  );
}
