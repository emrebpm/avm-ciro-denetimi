"use client";

import { useActionState, useMemo, useState } from "react";
import { AlertOctagon, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime, formatPercent, formatTL } from "@/lib/format";
import { addMonths } from "@/lib/dates";
import { AMOUNT_HINT, parseAmount } from "@/lib/number";
import { PERIOD_LABELS, periodEnd, periodLabel, type PeriodType } from "@/domain/periods";
import type { PortalState } from "@/server/actions/portal";
import { CorrectionDialog, type CorrectionTarget } from "./correction-dialog";
import { DeclarationCheck } from "./declaration-check";
import { possessive } from "@/lib/tr";

/** Seçilebilir dönemler: bitmiş son 24 ay, son 8 çeyrek, son 3 yıl (yeniden eskiye). */
function periodOptions(type: PeriodType, today: string): string[] {
  const thisMonth = `${today.slice(0, 7)}-01`;
  if (type === "aylik") return Array.from({ length: 24 }, (_, i) => addMonths(thisMonth, -(i + 1)));
  if (type === "uc_aylik") {
    const m = Number(today.slice(5, 7));
    const q = `${today.slice(0, 4)}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
    return Array.from({ length: 8 }, (_, i) => addMonths(q, -3 * (i + 1)));
  }
  const y = Number(today.slice(0, 4));
  return [1, 2, 3].map((k) => `${y - k}-01-01`);
}

const FIELDS = ["brut", "iade", "indirim", "kdv", "fisAdedi", "nakit", "kart", "diger"] as const;
type Field = (typeof FIELDS)[number];
const REQUIRED: Field[] = ["brut", "kdv", "fisAdedi"];
const LABELS: Record<Field, string> = { brut: "Brüt satış", iade: "İade", indirim: "İndirim", kdv: "KDV", fisAdedi: "Fiş adedi", nakit: "Nakit", kart: "Kredi / banka kartı", diger: "Diğer" };

export type DeclaredPeriod = CorrectionTarget & { code: string; type: PeriodType; start: string; submittedAt: string; version: number; isLate: boolean; pending: boolean };

const fmtInput = (n: number, int: boolean) => n.toLocaleString("tr-TR", { minimumFractionDigits: int ? 0 : 2, maximumFractionDigits: int ? 0 : 2 });

/**
 * Dönem beyanı formu (aylık, 3 aylık, yıllık). Verilmiş dönem listede "gönderildi" diye işaretlenir; seçilirse
 * form yerine kaydın durumu ve düzeltme talebi gösterilir. Alan hataları yazarken gösterilir, tüm kontroller
 * sunucuda tekrarlanır.
 */
export function DeclarationForm({
  action,
  correctionAction,
  units,
  today,
  open,
  declared,
  upcoming,
}: {
  action: (s: PortalState, f: FormData) => Promise<PortalState>;
  correctionAction: (s: PortalState, f: FormData) => Promise<PortalState>;
  units: { code: string; label: string; from: string }[];
  today: string;
  open: { code: string; type: PeriodType; start: string; label: string; due: string; overdue: boolean }[];
  declared: DeclaredPeriod[];
  upcoming: { label: string; opensOn: string; due: string } | null;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const done = useMemo(() => new Map(declared.map((d) => [`${d.code}|${d.type}|${d.start}`, d])), [declared]);
  // Seçilebilir dönemler sözleşme başlangıcından sonra biten dönemlerdir.
  const optionsFor = (code: string, t: PeriodType) => {
    const from = units.find((u) => u.code === code)?.from ?? "0000";
    const list = periodOptions(t, today).filter((o) => periodEnd(t, o) >= from);
    return list.length ? list : periodOptions(t, today).slice(0, 1);
  };
  // Açık dönem varsa o; yoksa en son dönem (verilmişse durumu ve düzeltme talebi gösterilir).
  const firstFree = (code: string, t: PeriodType) => open.find((o) => o.code === code && o.type === t)?.start ?? optionsFor(code, t)[0];
  const first = open.find((o) => o.overdue) ?? open[0];
  const [unit, setUnit] = useState(first?.code ?? units[0]?.code ?? "");
  const [type, setType] = useState<PeriodType>(first?.type ?? "aylik");
  const [start, setStart] = useState(first?.start ?? firstFree(units[0]?.code ?? "", "aylik"));
  const [v, setV] = useState<Record<Field, string>>({ brut: "", iade: "", indirim: "", kdv: "", nakit: "", kart: "", diger: "", fisAdedi: "" });
  const [touched, setTouched] = useState<Set<Field>>(new Set());
  const options = optionsFor(unit, type);
  const existing = done.get(`${unit}|${type}|${start}`);

  const calc = useMemo(() => {
    const errors: Partial<Record<Field, string>> = {};
    const n: Record<Field, number> = { brut: 0, iade: 0, indirim: 0, kdv: 0, nakit: 0, kart: 0, diger: 0, fisAdedi: 0 };
    const missing: Field[] = [];
    for (const f of FIELDS) {
      const raw = v[f].trim();
      if (!raw) {
        if (REQUIRED.includes(f)) missing.push(f);
        continue;
      }
      const x = parseAmount(raw);
      if (x == null) errors[f] = `Sayı olarak yazın. ${AMOUNT_HINT}`;
      else if (x < 0) errors[f] = "Negatif olamaz";
      else if (f === "fisAdedi" && !Number.isInteger(x)) errors[f] = "Tam sayı olmalı";
      else n[f] = x;
    }
    const net = n.brut - n.iade - n.indirim;
    if (!errors.iade && !errors.indirim && net < 0) errors.indirim = `İade ve indirim toplamı brüt satışı ${formatTL(-net, 2)} aşıyor`;
    const vatRate = net > 0 ? n.kdv / net : null;
    if (!errors.kdv && vatRate != null && vatRate > 0.21) errors.kdv = `KDV net cironun ${possessive(formatPercent(vatRate, 1))}; en çok %20 olabilir`;
    if (!errors.fisAdedi && v.fisAdedi.trim() && net > 0 && n.fisAdedi === 0) errors.fisAdedi = "Satış varken fiş adedi sıfır olamaz";
    const paid = n.nakit + n.kart + n.diger;
    const gross = net + n.kdv;
    const payOk = paid === 0 || Math.abs(paid - gross) <= Math.max(5, gross * 0.01);
    const blocking = Object.keys(errors).length > 0 || missing.length > 0 || !payOk;
    return { n, net, paid, gross, payOk, vatRate, errors, missing, blocking };
  }, [v]);

  const fe = state.fieldErrors ?? {};
  const field = (name: Field, hint?: string) => {
    const err = (touched.has(name) ? calc.errors[name] ?? (calc.missing.includes(name) ? `${LABELS[name]} gerekli` : undefined) : undefined) ?? fe[name];
    return (
      <label className="block text-[13px]">
        <span className="mb-1.5 block font-medium text-ink-2">
          {LABELS[name]}
          {REQUIRED.includes(name) ? null : <span className="ml-1 font-normal text-ink-3">(boşsa 0)</span>}
        </span>
        <input
          name={name}
          inputMode={name === "fisAdedi" ? "numeric" : "decimal"}
          autoComplete="off"
          value={v[name]}
          onChange={(e) => setV({ ...v, [name]: e.target.value })}
          onBlur={() => {
            setTouched(new Set(touched).add(name));
            const x = parseAmount(v[name]);
            if (x != null && x >= 0 && v[name].trim()) setV({ ...v, [name]: fmtInput(x, name === "fisAdedi") });
          }}
          aria-invalid={!!err}
          className={cn(
            "num h-9 w-full rounded-[var(--radius-control)] border bg-surface px-3 text-right text-sm focus:outline-none focus:ring-2 focus:ring-brand-100",
            err ? "border-critical" : "border-line-strong focus:border-brand-500",
          )}
        />
        {err ? <span className="mt-1 block text-[12px] text-critical">{err}</span> : hint ? <span className="mt-1 block text-[12px] text-ink-3">{hint}</span> : null}
      </label>
    );
  };
  const control = "h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";
  const pick = (code: string, t: PeriodType, s?: string) => {
    setUnit(code);
    setType(t);
    setStart(s ?? firstFree(code, t));
  };

  return (
    <form
      action={(fd) => {
        fd.set("net", String(Math.round(calc.net * 100) / 100));
        formAction(fd);
      }}
      className="space-y-5"
    >
      {open.length ? (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="text-ink-3">Verilecek beyanlar:</span>
          {open.slice(0, 8).map((m) => {
            const active = unit === m.code && type === m.type && start === m.start;
            return (
              <button
                type="button"
                key={`${m.code}${m.type}${m.start}`}
                title={`Son gün ${m.due}`}
                onClick={() => pick(m.code, m.type, m.start)}
                className={cn(
                  "rounded-[3px] border px-2 py-0.5",
                  active ? "border-brand-600 bg-brand-50 text-brand-700" : m.overdue ? "border-critical/40 text-critical hover:bg-critical-bg" : "border-line-strong hover:bg-surface-2",
                )}
              >
                {m.label}
                <span className="ml-1 text-ink-3">· son gün {m.due}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-[12.5px] text-ink-2">
          <CheckCircle2 className="mr-1.5 inline size-3.5 -translate-y-px text-good" aria-hidden />
          Verilmemiş beyan yok.
          {upcoming ? (
            <span className="ml-1.5 text-ink-3">
              Sıradaki: {upcoming.label}, {formatDate(upcoming.opensOn)} tarihinde açılır, son gün {formatDate(upcoming.due)}.
            </span>
          ) : null}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr_1fr] xl:grid-cols-[0.8fr_1.2fr] 2xl:grid-cols-[1.4fr_1fr_1fr]">
        <label className="block text-[13px] xl:col-span-2 2xl:col-span-1">
          <span className="mb-1.5 block font-medium text-ink-2">Mağaza</span>
          <select name="birimKodu" value={unit} onChange={(e) => pick(e.target.value, type)} className={control}>
            {units.map((u) => (
              <option key={u.code} value={u.code}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">Dönem türü</span>
          <select name="donemTuru" value={type} onChange={(e) => pick(unit, e.target.value as PeriodType)} className={control}>
            {(Object.keys(PERIOD_LABELS) as PeriodType[]).map((t) => (
              <option key={t} value={t}>
                {PERIOD_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">Dönem</span>
          <select name="donem" value={start.slice(0, 7)} onChange={(e) => setStart(`${e.target.value}-01`)} className={control}>
            {type === "aylik" && upcoming ? (
              <option disabled value="">
                {upcoming.label} · {formatDate(upcoming.opensOn)}&apos;de açılır
              </option>
            ) : null}
            {(options.includes(start) ? options : [start, ...options]).map((o) => (
              <option key={o} value={o.slice(0, 7)}>
                {periodLabel(type, o)}
                {done.has(`${unit}|${type}|${o}`) ? " · gönderildi" : ""}
              </option>
            ))}
          </select>
          {fe.donem ? <span className="mt-1 block text-[12px] text-critical">{fe.donem}</span> : null}
        </label>
      </div>

      {existing ? (
        <div className="rounded-[var(--radius-control)] border border-line bg-surface-2 px-4 py-3 text-[13px]">
          <p className="flex items-center gap-1.5 font-medium text-ink">
            <CheckCircle2 className="size-4 text-good" aria-hidden />
            {periodLabel(type, start)} {PERIOD_LABELS[type].toLocaleLowerCase("tr-TR")} beyanı gönderildi
          </p>
          <p className="mt-1 text-ink-2">
            {formatDateTime(existing.submittedAt)} · net {formatTL(existing.net, 2)} · {existing.receipts.toLocaleString("tr-TR")} fiş
            {existing.version > 1 ? ` · ${existing.version}. sürüm` : ""}
            {existing.isLate ? " · geç beyan" : ""}
          </p>
          <div className="mt-2 flex items-center gap-3">
            {existing.pending ? (
              <span className="inline-flex items-center gap-1 text-[12.5px] text-warn">
                <Clock className="size-3.5" aria-hidden /> Düzeltme talebi AVM finans onayında
              </span>
            ) : (
              <CorrectionDialog action={correctionAction} target={existing} variant="button" />
            )}
            <span className="text-[12px] text-ink-3">Gönderilen beyan kilitlidir; değişiklik düzeltme talebiyle yapılır.</span>
          </div>
        </div>
      ) : (
        <>
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-ink-2">Dönem satışı (KDV hariç)</legend>
            <div className="grid gap-4 sm:grid-cols-3">
              {field("brut")}
              {field("iade")}
              {field("indirim")}
            </div>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <div className="text-[13px]">
                <span className="mb-1.5 block font-medium text-ink-2">Net ciro (hesaplanan)</span>
                <div className={cn("num flex h-9 items-center justify-end rounded-[var(--radius-control)] border px-3 font-semibold", calc.net < 0 ? "border-critical bg-critical-bg text-critical" : "border-line bg-surface-2")}>
                  {formatTL(calc.net, 2)}
                </div>
                <span className="mt-1 block text-[12px] text-ink-3">Brüt − iade − indirim</span>
              </div>
              {field("kdv", calc.vatRate != null ? `Net cironun ${possessive(formatPercent(calc.vatRate, 1))}` : undefined)}
              {field("fisAdedi", "Dönemdeki toplam fiş")}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-ink-2">Dönem tahsilatı (KDV dahil)</legend>
            <div className="grid gap-4 sm:grid-cols-3">
              {field("nakit")}
              {field("kart")}
              {field("diger", "Yemek kartı, hediye çeki…")}
            </div>
            <p className={cn("mt-2 flex flex-wrap items-center gap-1.5 text-[12.5px]", calc.payOk ? "text-ink-3" : "text-critical")}>
              {calc.payOk ? <CheckCircle2 className="size-3.5 text-good" aria-hidden /> : <AlertOctagon className="size-3.5" aria-hidden />}
              Tahsilat toplamı {formatTL(calc.paid, 2)} · net + KDV {formatTL(calc.gross, 2)}
              {calc.payOk ? "" : ` · fark ${formatTL(calc.paid - calc.gross, 2)}; tahsilat net + KDV'ye eşit olmalı (en çok %1 sapma)`}
            </p>
          </fieldset>
          <DeclarationCheck type={type} start={start} net={calc.net} receipts={calc.n.fisAdedi} history={declared.filter((d) => d.code === unit)} />
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <button disabled={pending || calc.blocking} className={buttonClass("primary", "md")}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              Beyanı gönder
            </button>
            <span className="text-[12px] text-ink-3">
              {calc.missing.length
                ? `Göndermek için girin: ${calc.missing.map((f) => LABELS[f]).join(", ")}`
                : Object.keys(calc.errors).length
                  ? "İşaretli alanları düzeltin"
                  : "Gönderilen beyan kilitlenir; değişiklik yalnız düzeltme talebiyle yapılır."}
            </span>
          </div>
        </>
      )}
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
