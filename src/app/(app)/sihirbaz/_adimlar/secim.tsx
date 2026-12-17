import Link from "next/link";
import { Bot, ListChecks } from "lucide-react";
import { desc, eq, and } from "drizzle-orm";
import { aiRuns } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { AUTO_STEPS, RUN_STATUS } from "@/domain/wizard/autopilot";
import { WIZARD_STEPS, type Persona } from "@/domain/wizard/personas";
import type { PortfolioFacts } from "@/domain/wizard/facts";
import { formatDateTime } from "@/lib/format";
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

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="flex flex-col rounded-[var(--radius-card)] border border-action bg-surface">
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[4px] bg-action text-white">
            <Bot className="size-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-ink">{t("AI ile yap")}</h2>
            <p className="text-[13px] text-ink-2">{t("Verileri toplu yükleyin; sihirbaz tüm denetim testlerini, adımları ve panelleri sırayla çalıştırır, ekranları doldurur ve sonuca ulaşır.")}</p>
          </div>
        </div>
        <ol className="grid flex-1 gap-x-4 gap-y-1 px-5 py-3 text-[12.5px] text-ink-2 sm:grid-cols-2">
          {AUTO_STEPS.map((s, i) => (
            <li key={s.key} className="flex gap-2">
              <span className="num w-4 shrink-0 text-right text-ink-3">{i + 1}.</span>
              <span>{t(s.title)}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
          <LinkButton href="/sihirbaz/otomatik" variant="primary">
            {f.hasData ? t("AI ile başlat") : t("Verileri yükle ve başlat")}
          </LinkButton>
          {last && st ? (
            <Link href={`/sihirbaz/otomatik?kosu=${last.id}`} className="flex items-center gap-2 text-[12.5px] text-brand-500 hover:underline">
              {t("Son koşu #{id}", { id: last.id })} · {formatDateTime(last.startedAt)}
              <Badge tone={st.tone}>{t(st.label)}</Badge>
            </Link>
          ) : null}
          <p className="w-full text-[11.5px] text-ink-3">{t("E-posta, kiracıya talep ve ihtar sizin onayınız olmadan gitmez.")}</p>
        </div>
      </section>

      <section className="flex flex-col rounded-[var(--radius-card)] border border-line bg-surface">
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[4px] border border-line-strong text-ink-2">
            <ListChecks className="size-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold text-ink">{t("Kendim yapacağım")}</h2>
            <p className="text-[13px] text-ink-2">{t("Normal akış: adımları sırayla siz yürütür, her ekranda kararı siz verirsiniz.")}</p>
          </div>
        </div>
        <ol className="grid flex-1 gap-x-4 gap-y-1 px-5 py-3 text-[12.5px] text-ink-2 sm:grid-cols-2">
          {persona.steps.map((s, i) => (
            <li key={s} className="flex gap-2">
              <span className="num w-4 shrink-0 text-right text-ink-3">{i + 1}.</span>
              <Link href={stepHref(s)} className="hover:text-brand-500 hover:underline">
                {t(WIZARD_STEPS[s].title)}
              </Link>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
          <LinkButton href={stepHref(persona.steps[0])}>{t("Sihirbazla adım adım")}</LinkButton>
          <Link href="/veri-yukleme" className="text-[12.5px] font-medium text-brand-500 hover:underline">
            {t("Menüdeki 5 adımlı denetim akışı")} →
          </Link>
        </div>
      </section>
    </div>
  );
}
