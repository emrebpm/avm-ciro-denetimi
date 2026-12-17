"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { Loader2, Search } from "lucide-react";
import { askWizard, type ChatState } from "@/server/actions/wizard";
import type { WizardAnswer } from "@/server/wizard/answer";
import { buttonClass } from "@/components/ui/button";
import { controlClass } from "@/components/ui/form";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

/**
 * Sihirbaz soru-cevap: soru sunucuda niyete çevrilir, cevap bilgi föyünden hesaplanır (metin, tablo, bağlantı).
 * Son 8 soru-cevap ekranda kalır; sayfa yenilenince sıfırlanır.
 */
export function WizardChat({ examples, mode }: { examples: string[]; mode: "demo" | "claude" }) {
  const t = useT();
  const [state, action, pending] = useActionState<ChatState, FormData>(askWizard, { items: [] });
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pending && state.items.length) {
      formRef.current?.reset();
      endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [pending, state.items.length]);
  const ask = (q: string) => {
    if (!inputRef.current || !formRef.current) return;
    inputRef.current.value = q;
    formRef.current.requestSubmit();
  };

  return (
    <div className="space-y-3">
      {state.items.length ? (
        <ol className="space-y-3" aria-live="polite">
          {state.items.map((a, i) => (
            <li key={i}>
              <AnswerCard a={a} />
            </li>
          ))}
        </ol>
      ) : (
        <div className="rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3">
          <p className="text-[13px] text-ink-2">{t("Mağaza, risk, kira kaybı, beyan, ödeme, ayrılma riski, kategori ya da ciro göstergeleriyle ilgili Türkçe soru yazın. Rakamlar veritabanından hesaplanır.")}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {examples.map((e) => (
              <button key={e} type="button" onClick={() => ask(e)} disabled={pending} className="rounded-[3px] border border-line bg-surface-2 px-2.5 py-0.5 text-left text-[12.5px] text-ink-2 hover:border-line-strong hover:bg-hover">
                {t(e)}
              </button>
            ))}
          </div>
        </div>
      )}
      <div ref={endRef} />
      <form ref={formRef} action={action} className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t("Sorunuz")}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input ref={inputRef} name="q" required minLength={3} maxLength={500} placeholder={t("Ör. Vadi neden riskli? Ne yapmalıyız?")} className={cn(controlClass, "h-10 w-full pl-9 text-[14px]")} />
        </label>
        <button type="submit" disabled={pending} className={buttonClass("primary", "md", "h-10")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {t("Sor")}
        </button>
        {state.items.length ? (
          <button type="submit" name="temizle" value="1" formNoValidate className={buttonClass("ghost", "md", "h-10")}>
            {t("Temizle")}
          </button>
        ) : null}
      </form>
      {state.error ? (
        <p role="alert" className="text-[13px] text-critical">
          {t(state.error)}
        </p>
      ) : null}
      <p className="text-[12px] text-ink-3">
        {mode === "claude"
          ? t("Soru yapay zekâyla sınıflandırılır; kiracı adları modele takma adla gider, rakamlar platformda hesaplanır.")
          : t("Demo modu: sorular kurallarla anlaşılır, cevaplar örnek veriden hesaplanır. Yapay zekâ hizmeti bağlanınca serbest sorular da yanıtlanır.")}
      </p>
    </div>
  );
}

function AnswerCard({ a }: { a: WizardAnswer }) {
  const t = useT();
  return (
    <article className="rounded-[var(--radius-card)] border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2 px-4 py-2">
        <p className="min-w-0 text-[13px] text-ink-2">
          <span className="text-ink-3">{t("Soru")}:</span> {a.question}
        </p>
        <span className="flex items-center gap-1.5">
          <Badge tone="neutral">{t(a.intentLabel)}</Badge>
          <Badge tone={a.by === "claude" ? "brand" : "neutral"}>{a.by === "claude" ? "Claude" : t("Kural tabanlı")}</Badge>
        </span>
      </header>
      <div className="space-y-2 px-4 py-3">
        <h3 className="text-[14px] font-semibold text-ink">{a.title}</h3>
        {a.text.map((p, i) => (
          <p key={i} className="text-[13.5px] leading-relaxed text-ink">
            {p}
          </p>
        ))}
        {a.table && a.table.rows.length ? (
          <div className="overflow-x-auto rounded-[6px] border border-line">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-surface-2">
                  {a.table.columns.map((c) => (
                    <th key={c.key} scope="col" className={cn("border-b border-line px-2.5 py-1.5 font-semibold whitespace-nowrap text-ink-2", c.numeric ? "text-right" : "text-left")}>
                      {t(c.label)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {a.table.rows.map((r, ri) => {
                  const href = a.table!.hrefs?.[ri];
                  return (
                    <tr key={ri} className="even:bg-[var(--color-zebra)]">
                      {a.table!.columns.map((c, ci) => (
                        <td key={c.key} className={cn("border-b border-line px-2.5 py-[var(--row-py)] align-top", c.numeric ? "num text-right whitespace-nowrap" : "")}>
                          {ci === 0 && href ? (
                            <Link href={href} className="font-medium text-brand-500 hover:underline">
                              {r[c.key]}
                            </Link>
                          ) : (
                            r[c.key]
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {a.links.length ? (
          <p className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[13px]">
            {a.links.map((l) => (
              <Link key={l.href} href={l.href} className="font-medium text-brand-500 hover:underline">
                {t(l.label)}
              </Link>
            ))}
          </p>
        ) : null}
        {a.note ? <p className="text-[12px] text-ink-3">{t(a.note)}</p> : null}
      </div>
    </article>
  );
}
