"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { AlertOctagon, CheckCircle2, Loader2, X } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/*
 * Listelerde klavye ve toplu işlem.
 * Satır: data-row özniteliği; satırın ana bağlantısı data-row-link (yoksa ilk bağlantı);
 * seçim kutusu data-row-check ve form="<toplu form id>". Kutular tablonun içinde, form ise alt çubukta:
 * iç içe form olmaz, satırdaki tekil formlar (ör. "Vaka aç") çalışmaya devam eder.
 *
 * j / k: sonraki / önceki satır · Enter: aç · x: seç · Shift+A: tümünü seç / bırak · Esc: seçimi bırak
 */

const TYPING = new Set(["TEXTAREA", "SELECT"]);
function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el?.tagName) return false;
  if (el.isContentEditable || TYPING.has(el.tagName)) return true;
  if (el.tagName === "INPUT") return !["checkbox", "radio", "button", "submit"].includes((el as HTMLInputElement).type);
  return false;
}

const visible = (el: Element) => (el as HTMLElement).offsetParent !== null;

function checks(formId: string) {
  return Array.from(document.querySelectorAll<HTMLInputElement>(`input[data-row-check][form="${formId}"]`)).filter(visible);
}

function setAll(formId: string, on: boolean) {
  for (const c of checks(formId)) if (c.checked !== on) c.click();
}

/** Klavyeyle gezilebilen liste kabı. formId verilirse x ve Shift+A seçim yapar. */
export function KeyList({ children, formId, className }: { children: ReactNode; formId?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const active = useRef(-1);
  const lastG = useRef(0);

  useEffect(() => {
    const rows = () => Array.from(ref.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []).filter(visible);
    const mark = (i: number) => {
      const list = rows();
      list.forEach((r) => r.removeAttribute("data-active"));
      if (i < 0 || !list.length) {
        active.current = -1;
        return;
      }
      active.current = Math.max(0, Math.min(list.length - 1, i));
      const row = list[active.current];
      row.setAttribute("data-active", "");
      row.scrollIntoView({ block: "nearest" });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      // "g" ardından gelen harf sayfa kısayoludur (g k: Kiracı karnesi), listeyi oynatmasın.
      if (e.key === "g") {
        lastG.current = Date.now();
        return;
      }
      if (Date.now() - lastG.current < 1500) return;
      const list = rows();
      if (!list.length) return;
      const key = e.key;
      if (key === "j" || key === "k") {
        e.preventDefault();
        mark(active.current < 0 ? 0 : active.current + (key === "j" ? 1 : -1));
      } else if (key === "Enter" && active.current >= 0 && !(e.target as HTMLElement)?.closest?.("a,button")) {
        const row = list[active.current];
        const link = row?.querySelector<HTMLAnchorElement>("a[data-row-link]") ?? row?.querySelector<HTMLAnchorElement>("a[href]");
        if (link) {
          e.preventDefault();
          link.click();
        }
      } else if (key === "x" && formId && active.current >= 0) {
        const box = list[active.current]?.querySelector<HTMLInputElement>("input[data-row-check]");
        if (box) {
          e.preventDefault();
          box.click();
        }
      } else if (key === "A" && e.shiftKey && formId) {
        e.preventDefault();
        const all = checks(formId);
        setAll(formId, all.some((c) => !c.checked));
      } else if (key === "Escape") {
        mark(-1);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [formId]);

  return (
    <div ref={ref} className={cn("[&_[data-active]]:bg-brand-50 [&_[data-active]]:shadow-[inset_3px_0_0_var(--color-brand-500)]", className)}>
      {children}
    </div>
  );
}

/** Başlıktaki "tümünü seç" kutusu; satırlar tek tek seçilince kendini günceller (kısmi seçimde ara durum). */
export function SelectAll({ formId }: { formId: string }) {
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const sync = (e: Event) => {
      const el = e.target as HTMLInputElement | null;
      if (!ref.current || !el?.matches?.(`input[data-row-check][form="${formId}"]`)) return;
      const all = checks(formId);
      const on = all.filter((c) => c.checked).length;
      ref.current.checked = on > 0 && on === all.length;
      ref.current.indeterminate = on > 0 && on < all.length;
    };
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, [formId]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={t("Tümünü seç")}
      title={t("Tümünü seç (Shift+A)")}
      className="size-4 accent-ink"
      onChange={(e) => setAll(formId, e.currentTarget.checked)}
    />
  );
}

/** Satır seçim kutusu (sunucu bileşeninden de kullanılabilir). */
export function RowCheck({ formId, value, label }: { formId: string; value: string | number; label: string }) {
  return <input type="checkbox" name="sec" value={value} form={formId} data-row-check aria-label={label} className="size-4 accent-ink" />;
}

export type BulkOp = { value: string; label: string; primary?: boolean; confirm?: string };

/**
 * Toplu işlem çubuğu: satır seçilince ekranın altında belirir. Onay isteyen işlem (ör. kiracıya belge talebi)
 * önce sayıyı söyleyen ikinci bir düğme gösterir.
 */
export function BulkBar({
  formId,
  action,
  ops,
  hidden,
}: {
  formId: string;
  action: (s: { ok?: boolean; error?: string; message?: string }, fd: FormData) => Promise<{ ok?: boolean; error?: string; message?: string }>;
  ops: BulkOp[];
  hidden?: Record<string, string>;
}) {
  const t = useT();
  const [count, setCount] = useState(0);
  const [confirming, setConfirming] = useState<BulkOp | null>(null);
  const [state, formAction] = useActionState(async (prev: { ok?: boolean; error?: string; message?: string }, fd: FormData) => {
    const r = await action(prev, fd);
    if (r.ok) {
      setAll(formId, false);
      setCount(0);
    }
    setConfirming(null);
    return r;
  }, {});

  useEffect(() => {
    const onChange = (e: Event) => {
      const el = e.target as HTMLInputElement | null;
      if (el?.matches?.(`input[data-row-check][form="${formId}"]`)) setCount(checks(formId).filter((c) => c.checked).length);
    };
    document.addEventListener("change", onChange);
    return () => document.removeEventListener("change", onChange);
  }, [formId]);

  const show = count > 0 || state.error || state.message;
  return (
    <form id={formId} action={formAction} className={cn("no-print sticky bottom-3 z-20 mt-3", !show && "hidden")}>
      {hidden ? Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />) : null}
      <div className="flex flex-wrap items-center gap-2 rounded-[6px] border border-line-strong bg-surface px-3 py-2 shadow-pop">
        {count > 0 ? (
          <>
            <span className="text-[13px] font-semibold text-ink">{t("{n} seçili", { n: count })}</span>
            {confirming ? (
              <>
                <span className="text-[13px] text-ink-2">{t(confirming.confirm ?? "", { n: count })}</span>
                <OpButton op={confirming} primary label={t("Evet, uygula")} />
                <button type="button" onClick={() => setConfirming(null)} className={buttonClass("ghost", "sm")}>
                  {t("Vazgeç")}
                </button>
              </>
            ) : (
              ops.map((op) =>
                op.confirm ? (
                  <button key={op.value} type="button" onClick={() => setConfirming(op)} className={buttonClass(op.primary ? "primary" : "secondary", "sm")}>
                    {t(op.label)}
                  </button>
                ) : (
                  <OpButton key={op.value} op={op} primary={op.primary} label={t(op.label)} />
                ),
              )
            )}
            <button type="button" onClick={() => setAll(formId, false)} className={cn(buttonClass("ghost", "sm"), "ml-auto")} aria-label={t("Seçimi kaldır")}>
              <X className="size-4" aria-hidden /> <span className="hidden sm:inline">{t("Seçimi kaldır")}</span>
            </button>
          </>
        ) : null}
        {state.error ? (
          <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
            <AlertOctagon className="size-4" aria-hidden /> {state.error}
          </p>
        ) : state.message && count === 0 ? (
          <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
            <CheckCircle2 className="size-4" aria-hidden /> {state.message}
          </p>
        ) : null}
      </div>
      <p className="mt-1 hidden text-right text-[11.5px] text-ink-3 sm:block">{t("j / k satır · x seç · Shift+A tümü · Enter aç")}</p>
    </form>
  );
}

function OpButton({ op, primary, label }: { op: BulkOp; primary?: boolean; label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name="islem" value={op.value} disabled={pending} className={buttonClass(primary ? "primary" : "secondary", "sm")}>
      {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      {label}
    </button>
  );
}
