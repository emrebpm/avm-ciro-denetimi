import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Bot, ListChecks, ListOrdered } from "lucide-react";
import { desc, eq, and } from "drizzle-orm";
import { aiRuns } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { AUTO_STEPS, RUN_STATUS } from "@/domain/wizard/autopilot";
import { WIZARD_STEPS, type Persona } from "@/domain/wizard/personas";
import type { PortfolioFacts } from "@/domain/wizard/facts";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getT } from "@/lib/i18n/server";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { stepHref } from "./ortak";

/** Sihirbazın girişi: "AI ile yap" (tüm adımlar otomatik) ya da "Kendim yapacağım" (normal akış). */
export async function ChoiceStep({ user, persona, f }: { user: AuthUser; persona: Persona; f: PortfolioFacts }) {
  const t = await getT();
  const [last] = await withScope(user.scope, (tx) =>
    tx
      .select({ id: aiRuns.id, status: aiRuns.status, startedAt: aiRuns.startedAt, steps: aiRuns.steps })
      .from(aiRuns)
      .where(and(eq(aiRuns.orgId, user.orgId), eq(aiRuns.startedBy, user.id)))
      .orderBy(desc(aiRuns.id))
      .limit(1),
  );
  const st = last ? (RUN_STATUS[last.status as keyof typeof RUN_STATUS] ?? RUN_STATUS.hata) : null;

  const manualHref = stepHref(persona.steps[0]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border-2 border-action bg-surface shadow-[0_2px_6px_rgba(24,24,120,0.12)]">
        <ChoiceHead
          href="/sihirbaz/otomatik"
          icon={<Bot className="size-5" aria-hidden />}
          strong
          title={t("AI ile yap")}
          tag={t("Önerilen")}
          text={t("Verileri toplu yükleyin; sihirbaz tüm denetim testlerini, adımları ve panelleri sırayla çalıştırır, ekranları doldurur ve sonuca ulaşır.")}
        />
        <ol className="grid flex-1 gap-x-4 gap-y-1 px-5 py-3 text-[12.5px] text-ink-2 sm:grid-cols-2">
          {AUTO_STEPS.map((s, i) => (
            <li key={s.key} className="flex gap-2">
              <span className="num w-4 shrink-0 text-right text-ink-3">{i + 1}.</span>
              <span>{t(s.title)}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-surface-2 px-5 py-3">
          <LinkButton href="/sihirbaz/otomatik" variant="primary" arrow>
            {f.hasData ? t("AI ile başlat") : t("Verileri yükle ve başlat")}
          </LinkButton>
          {last && st ? (
            <Link href={`/sihirbaz/otomatik?kosu=${last.id}`} className="flex items-center gap-2 text-[12.5px] font-medium text-brand-500 hover:underline">
              {t("Son koşu #{id}", { id: last.id })} · {formatDateTime(last.startedAt)}
              <Badge tone={st.tone}>{t(st.label)}</Badge>
            </Link>
          ) : null}
          <p className="w-full text-[11.5px] text-ink-3">{t("E-posta, kiracıya talep ve ihtar sizin onayınız olmadan gitmez.")}</p>
        </div>
      </section>

      <section className="flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line-strong bg-surface shadow-[var(--shadow-card)]">
        <ChoiceHead
          href={manualHref}
          icon={<ListChecks className="size-5" aria-hidden />}
          title={t("Kendim yapacağım")}
          text={t("Normal akış: adımları sırayla siz yürütür, her ekranda kararı siz verirsiniz.")}
        />
        <ol className="grid flex-1 gap-x-4 gap-y-1 px-5 py-3 text-[12.5px] sm:grid-cols-2">
          {persona.steps.map((s, i) => (
            <li key={s} className="flex gap-2">
              <span className="num w-4 shrink-0 text-right text-ink-3">{i + 1}.</span>
              <Link href={stepHref(s)} className="font-medium text-brand-500 hover:underline">
                {t(WIZARD_STEPS[s].title)}
              </Link>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface-2 px-5 py-3">
          <LinkButton href={manualHref} arrow>
            {t("Sihirbazla adım adım")}
          </LinkButton>
          <LinkButton href="/veri-yukleme">
            <ListOrdered aria-hidden />
            {t("Menüdeki 5 adımlı denetim akışı")}
          </LinkButton>
        </div>
      </section>
    </div>
  );
}

/**
 * Seçim kartının başlığı: tamamı tek tıklanabilir alan (simge, başlık, açıklama ve sağda ok kutusu).
 * Üzerine gelince zemin ve ok kutusu laciverte döner; başlık gibi değil seçenek düğmesi gibi okunur.
 */
function ChoiceHead({ href, icon, title, text, tag, strong }: { href: string; icon: ReactNode; title: string; text: string; tag?: string; strong?: boolean }) {
  return (
    <Link href={href} className="group flex items-start gap-3 border-b border-line px-5 py-4 hover:bg-brand-50 focus-visible:outline-offset-[-3px]">
      <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-[4px]", strong ? "bg-action text-white" : "border border-brand-200 bg-brand-50 text-brand-600")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[17px] font-semibold text-brand-600 group-hover:underline group-hover:underline-offset-4">{title}</span>
          {tag ? <span className="rounded-[3px] border border-brand-200 bg-brand-50 px-1.5 text-[11px] leading-[18px] font-semibold text-brand-600">{tag}</span> : null}
        </span>
        <span className="mt-0.5 block text-[13px] text-ink-2">{text}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          "mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] border transition-colors",
          strong ? "border-action bg-action text-white group-hover:bg-action-hover" : "border-brand-200 bg-surface text-brand-600 group-hover:border-action group-hover:bg-action group-hover:text-white",
        )}
      >
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
