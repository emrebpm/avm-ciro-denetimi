"use client";

import { useState } from "react";
import { AlertOctagon, CheckCircle2, Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { formatTL } from "@/lib/format";
import { useKeepForm } from "./use-keep-form";
import type { FormState } from "./action-form";

type Action = (s: FormState, f: FormData) => Promise<FormState>;

type Totals = {
  draft: number;
  draftSum: number;
  draftBillable: number;
  draftPenalty: number;
  draftNoCase: number;
  draftNoCaseSum: number;
  draftNoCaseBillable: number;
  draftNoCasePenalty: number;
  draftHash: string;
  draftNoCaseHash: string;
};

function Result({ state }: { state: FormState }) {
  if (state.error)
    return (
      <p role="alert" className="flex items-center gap-1.5 text-[12.5px] text-critical">
        <AlertOctagon className="size-3.5 shrink-0" aria-hidden /> {state.error}
      </p>
    );
  if (state.ok && state.message)
    return (
      <p role="status" className="flex items-center gap-1.5 text-[12.5px] text-good">
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden /> {state.message}
      </p>
    );
  return null;
}

/**
 * Toplu onay kutusu: "açık vakalıları çıkar" seçimi satır sayısını, kira toplamını, faturalanacak tutarı ve düğme metnini
 * anında değiştirir. Sunucu aynı kümeyi sayar; sayı değiştiyse onaylamaz.
 */
export function ApproveBox({ action, kind, month, mallIds, scopeLabel, totals, openCases, missing }: { action: Action; kind: string; month: string | null; mallIds: string; scopeLabel: string; totals: Totals; openCases: string[]; missing: number }) {
  const [skip, setSkip] = useState(openCases.length > 0);
  const { state, onSubmit, pending, ref } = useKeepForm(action, {} as FormState);
  const n = skip ? totals.draftNoCase : totals.draft;
  const sum = skip ? totals.draftNoCaseSum : totals.draftSum;
  const bill = skip ? totals.draftNoCaseBillable : totals.draftBillable;
  const pen = skip ? totals.draftNoCasePenalty : totals.draftPenalty;
  if (state.ok)
    return (
      <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
        <CheckCircle2 className="size-4" aria-hidden /> {state.message}
      </p>
    );
  return (
    <form ref={ref} onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="kind" value={kind} />
      {month ? <input type="hidden" name="month" value={month} /> : null}
      <input type="hidden" name="mallIds" value={mallIds} />
      <input type="hidden" name="expected" value={n} />
      <input type="hidden" name="expectedTotal" value={bill.toFixed(2)} />
      <input type="hidden" name="expectedHash" value={skip ? totals.draftNoCaseHash : totals.draftHash} />
      {/* Onaylanacak tutar sayfanın en ağır rakamı: ERP'ye gidecek net tutar (faturalanacak ek kira + geç beyan cezası). */}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-brand-700">Onaylanacak tutar</p>
          <p className="kpi-value mt-1 text-[28px] leading-[1.05] font-bold text-ink sm:text-[34px]">{formatTL(bill + pen)}</p>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-3">
            ERP&apos;ye gidecek: faturalanacak ek kira <span className="num font-medium text-ink-2">{formatTL(bill)}</span>
            {pen > 0 ? (
              <>
                {" "}
                + geç beyan cezası <span className="num font-medium text-serious">{formatTL(pen)}</span>
              </>
            ) : null}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-[auto_auto_auto]">
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-ink-3">Kapsam</dt>
            <dd className="font-medium">{scopeLabel}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Onaylanacak satır</dt>
            <dd className="num font-semibold">{n}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Ödenecek kira (asgari dahil)</dt>
            <dd className="num font-medium">{formatTL(sum)}</dd>
          </div>
        </dl>
      </div>
      {missing ? <p className="text-[12.5px] text-ink-3">Beyanı gelmemiş {missing} satır onaya alınmaz.</p> : null}
      {openCases.length ? (
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" name="acikVakaHaric" checked={skip} onChange={(e) => setSkip(e.target.checked)} className="mt-0.5" />
          <span>
            Açık vakası olan {openCases.length} sözleşmeyi onaydan çıkar ({openCases.join(", ")})
          </span>
        </label>
      ) : null}
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" name="teyit" required className="mt-0.5" />
        <span>Satır adedini ve toplamı kontrol ettim. Onaylanan tahakkuk değiştirilmez; düzeltme ters kayıtla yapılır ve işlem denetim izine yazılır.</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || n === 0} className={buttonClass("primary", "md")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {n} tahakkuku onayla · {formatTL(bill + pen)}
        </button>
        <Result state={state} />
      </div>
    </form>
  );
}

/** Satır işlemleri: tek satır onayı, ret (gerekçeyle) ve ters kayıt. Gerekçe alanı yalnız açılınca görünür. */
export function RowActions({ id, status, kind, approve, reject, reverse, approvalBlocked, fingerprint }: { id: number; status: string; kind: string; approve: Action; reject: Action; reverse: Action; approvalBlocked?: boolean; fingerprint?: string }) {
  const [mode, setMode] = useState<"" | "ret" | "ters">("");
  const { state: aState, onSubmit: aSubmit, pending: aPending, ref: aRef } = useKeepForm(approve, {} as FormState);
  const { state: rejState, onSubmit: rejSubmit, pending: rejPending, ref: rejRef } = useKeepForm(reject, {} as FormState);
  const { state: revState, onSubmit: revSubmit, pending: revPending, ref: revRef } = useKeepForm(reverse, {} as FormState);
  const rState = mode === "ters" ? revState : rejState;
  const done = aState.ok ? aState : rejState.ok ? rejState : revState.ok ? revState : null;
  if (done) return <p className="text-[12px] text-good">{done.message}</p>;
  const canReject = status === "taslak" && kind !== "aylik" && kind !== "yil_sonu";
  const canReverse = status === "onaylandi" || status === "aktarildi";
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        {status === "taslak" && !approvalBlocked ? (
          <form ref={aRef} onSubmit={aSubmit}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="mallIds" value="0" />
            {fingerprint ? <input type="hidden" name="expectedHash" value={fingerprint} /> : null}
            <button type="submit" disabled={aPending} className={buttonClass("secondary", "sm")} title="Yalnız bu satırı onayla">
              Onayla
            </button>
          </form>
        ) : null}
        {canReject ? (
          <button type="button" onClick={() => setMode(mode === "ret" ? "" : "ret")} className={buttonClass("ghost", "sm")}>
            Reddet
          </button>
        ) : null}
        {canReverse ? (
          <button type="button" onClick={() => setMode(mode === "ters" ? "" : "ters")} className={buttonClass("ghost", "sm")}>
            Ters kayıt
          </button>
        ) : null}
      </div>
      {mode ? (
        <form ref={mode === "ters" ? revRef : rejRef} onSubmit={mode === "ters" ? revSubmit : rejSubmit} className="flex w-64 flex-col gap-1">
          <input type="hidden" name="id" value={id} />
          <input
            name="reason"
            required
            minLength={5}
            autoFocus
            placeholder={mode === "ret" ? "Ret gerekçesi (denetçiye gider)" : "Ters kayıt gerekçesi"}
            aria-label="Gerekçe"
            className="h-8 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-[12.5px]"
          />
          <button type="submit" disabled={rejPending || revPending} className={buttonClass(mode === "ret" ? "danger" : "primary", "sm")}>
            {mode === "ret" ? "Taslağı reddet" : "Ters kaydı aç"}
          </button>
        </form>
      ) : null}
      <Result state={aState.error ? aState : rState} />
    </div>
  );
}

/** ERP partisi adım formu (iletildi / kabul / kısmi / ret / iptal). */
export function BatchStep({ action, id, status, sha }: { action: Action; id: number; status: string; sha: string }) {
  const [step, setStep] = useState(status === "hazir" ? "iletildi" : "kabul");
  const { state, onSubmit, pending, ref } = useKeepForm(action, {} as FormState);
  if (state.ok) return <p className="text-[12.5px] text-good">{state.message}</p>;
  if (status !== "hazir" && status !== "iletildi") return null;
  return (
    <form ref={ref} onSubmit={onSubmit} className="flex flex-wrap items-end gap-2 text-[12.5px]">
      <input type="hidden" name="id" value={id} />
      <label className="flex flex-col gap-0.5">
        <span className="text-ink-3">Adım</span>
        <select name="step" value={step} onChange={(e) => setStep(e.target.value)} className="h-8 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2">
          {status === "hazir" ? (
            <>
              <option value="iletildi">ERP&apos;ye iletildi</option>
              <option value="iptal">Partiyi iptal et</option>
            </>
          ) : (
            <>
              <option value="kabul">Kabul edildi</option>
              <option value="kismi">Kısmen kabul</option>
              <option value="ret">Reddedildi</option>
            </>
          )}
        </select>
      </label>
      {step === "iletildi" ? (
        <>
          <label className="flex flex-col gap-0.5">
            <span className="text-ink-3">Dosya özeti (ilk 8 hane, isteğe bağlı)</span>
            <input name="sha" placeholder={sha.slice(0, 8)} className="h-8 w-32 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 font-mono" />
          </label>
          <label className="flex items-center gap-1.5 pb-1.5">
            <input type="checkbox" name="teyit" required /> Dosya ERP&apos;ye yüklendi
          </label>
        </>
      ) : null}
      {step === "kabul" || step === "kismi" ? (
        <label className="flex flex-col gap-0.5">
          <span className="text-ink-3">ERP fiş / işlem no</span>
          <input name="receiverRef" required className="h-8 w-40 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2" />
        </label>
      ) : null}
      {step === "kismi" ? (
        <label className="flex flex-col gap-0.5">
          <span className="text-ink-3">Reddedilen tahakkuk no&apos;ları</span>
          <input name="rejected" required placeholder="1745, 1748" className="h-8 w-40 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2" />
        </label>
      ) : null}
      {step !== "iletildi" ? (
        <label className="flex flex-col gap-0.5">
          <span className="text-ink-3">Not</span>
          <input name="note" className="h-8 w-48 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2" />
        </label>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass(step === "ret" || step === "iptal" ? "danger" : "primary", "sm")}>
        Kaydet
      </button>
      <Result state={state} />
    </form>
  );
}
