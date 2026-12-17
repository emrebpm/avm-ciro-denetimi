import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getPortfolioFacts } from "@/server/wizard/facts";
import { wizardMode, wizardModel } from "@/server/wizard/ai";
import { personaFor, resolveStep, WIZARD_STEPS, type WizardStep } from "@/domain/wizard/personas";
import { parseScenario } from "@/domain/wizard/simulate";
import { WIZARD_EXAMPLES } from "@/domain/wizard/qa";
import { formatMonth } from "@/lib/format";
import { cn, param, toId, type SearchParams } from "@/lib/utils";
import { getT } from "@/lib/i18n/server";
import { ArrowLeft, ArrowRight, Bot } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/callout";
import { WizardChat } from "@/components/wizard/chat";
import { OzetStep } from "./_adimlar/ozet";
import { AnalizStep, PlanStep, VeriStep } from "./_adimlar/analiz";
import { DerinStep } from "./_adimlar/derin";
import { HukukStep, SenaryoStep } from "./_adimlar/senaryo";
import { RaporStep, YazismaStep } from "./_adimlar/belgeler";
import { OnayStep } from "./_adimlar/onay";
import { ChoiceStep } from "./_adimlar/secim";
import { stepHref } from "./_adimlar/ortak";

export const metadata = { title: "Denetim sihirbazı" };

/** Veri gerektirmeyen adımlar (boş veritabanında da çalışır). */
const NO_DATA_OK: WizardStep[] = ["onay", "soru", "hukuk"];

/**
 * AI denetim sihirbazı: ciro denetçisinin işini adım adım yürütür. Görünüm role göre değişir (personas.ts).
 * Rakamlar her zaman veritabanından hesaplanır; metin demo modunda kural tabanlı, yapay zekâ bağlıysa Claude yazar.
 * Müşteriye giden her e-posta kullanıcı onayından geçer.
 */
export default async function WizardPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("sihirbaz.kullan");
  const persona = personaFor(user.role);
  if (!persona) redirect("/");
  const sp = await searchParams;
  // Giriş: hiçbir adım seçilmediyse önce "AI ile yap / Kendim yapacağım" seçimi.
  const choosing = !param(sp, "adim") && !param(sp, "sozlesme") && !param(sp, "taslak");
  const step = resolveStep(persona, param(sp, "adim"));
  const leaseId = toId(param(sp, "sozlesme") ?? "");
  const t = await getT();
  const { ids } = await getSelectedMallIds(user);
  const f = await getPortfolioFacts(user, ids);
  const mode = wizardMode();
  const canDraft = can(user.role, "sihirbaz.kullan");
  const idx = persona.steps.indexOf(step);
  const next = persona.steps[idx + 1];
  const prev = persona.steps[idx - 1];
  const keep = (s: WizardStep) => (s === "derin" || s === "yazisma" || s === "rapor" ? { sozlesme: leaseId } : undefined);

  const header = (
    <PageHeader
      title="Denetim sihirbazı"
      description={persona.focus}
      meta={
        <>
          <Badge tone="brand">{t("Görünüm")}: {t(persona.label)}</Badge>
          <Badge tone="neutral" title={mode === "claude" ? wizardModel() : undefined}>
            {mode === "claude" ? t("Metin: Claude") : t("Metin: kural tabanlı (demo)")}
          </Badge>
          {f.hasData ? (
            <span>
              {t("Dönem")} {formatMonth(f.month)} · {f.mallNames.join(", ")}
            </span>
          ) : null}
        </>
      }
    />
  );
  if (choosing) {
    return (
      <>
        {header}
        <h2 className="mb-3 text-[15px] font-semibold text-ink">{t("Denetimi nasıl yürütmek istersiniz?")}</h2>
        <ChoiceStep user={user} persona={persona} f={f} />
      </>
    );
  }

  let body: React.ReactNode;
  if (!f.hasData && !NO_DATA_OK.includes(step)) {
    body = (
      <Card>
        <EmptyState title="Henüz denetlenecek veri yok">
          {t("Sözleşmeler ve aylık beyanlar içe aktarıldığında sihirbaz analizleri çalıştırır.")}{" "}
          {can(user.role, "kullanici.yonet") ? (
            <Link href="/yonetim/veri-aktarimi" className="font-medium text-brand-500 hover:underline">
              {t("Veri aktarımı")}
            </Link>
          ) : null}
        </EmptyState>
      </Card>
    );
  } else {
    switch (step) {
      case "ozet":
        body = <OzetStep user={user} f={f} canDraft={canDraft} />;
        break;
      case "veri":
        body = <VeriStep f={f} canDraft={canDraft} />;
        break;
      case "analiz":
        body = <AnalizStep f={f} filter={param(sp, "filtre") ?? "tum"} />;
        break;
      case "derin":
        body = <DerinStep user={user} f={f} leaseId={leaseId} canDraft={canDraft} />;
        break;
      case "simulasyon":
        body = <SenaryoStep user={user} ids={ids} f={f} s={parseScenario((k) => param(sp, k))} />;
        break;
      case "soru":
        body = <WizardChat examples={WIZARD_EXAMPLES} mode={mode} />;
        break;
      case "plan":
        body = <PlanStep f={f} capacity={Math.max(2, Math.min(200, Number(param(sp, "kapasite")) || 20))} />;
        break;
      case "hukuk":
        body = <HukukStep user={user} ids={ids} canDraft={canDraft} />;
        break;
      case "yazisma":
        body = <YazismaStep user={user} f={f} leaseId={leaseId} canDraft={canDraft} />;
        break;
      case "rapor":
        body = <RaporStep user={user} ids={ids} canDraft={canDraft} leaseId={leaseId} />;
        break;
      case "onay":
        body = <OnayStep user={user} ids={ids} persona={persona} draftId={toId(param(sp, "taslak") ?? "")} />;
        break;
    }
  }

  return (
    <>
      {header}
      <div className="grid gap-5 lg:grid-cols-[232px_minmax(0,1fr)]">
        <nav aria-label={t("Sihirbaz adımları")} className="lg:sticky lg:top-16 lg:self-start">
          <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:gap-0 lg:overflow-visible lg:rounded-[var(--radius-card)] lg:border lg:border-line lg:bg-surface lg:pb-0">
            {persona.steps.map((s, i) => {
              const active = s === step;
              return (
                <li key={s} className="shrink-0 lg:border-b lg:border-line lg:last:border-b-0">
                  <Link
                    href={stepHref(s, keep(s))}
                    aria-current={active ? "step" : undefined}
                    className={cn(
                      "flex items-start gap-2.5 rounded-[6px] border border-line px-2.5 py-1.5 text-[13px] lg:rounded-none lg:border-0 lg:border-l-[3px] lg:px-3 lg:py-2",
                      active ? "border-action bg-surface font-semibold text-ink lg:border-l-action lg:bg-hover-soft" : "bg-surface text-ink-2 hover:bg-hover lg:border-l-transparent",
                    )}
                  >
                    <span className={cn("num mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-[3px] border text-[11.5px] font-semibold", active ? "border-action bg-action text-white" : "border-line-strong text-ink-3")}>{i + 1}</span>
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap lg:whitespace-normal">{t(WIZARD_STEPS[s].title)}</span>
                      <span className="hidden text-[11.5px] leading-snug font-normal text-ink-3 lg:block">{t(WIZARD_STEPS[s].short)}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
          <Link
            href="/sihirbaz/otomatik"
            className="group mt-2 hidden items-start gap-2.5 rounded-[var(--radius-card)] border border-brand-200 bg-surface px-3 py-2.5 text-[12.5px] shadow-[0_1px_2px_rgba(24,24,120,0.08)] hover:border-brand-500 hover:bg-brand-50 lg:flex"
          >
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-[4px] bg-action text-white">
              <Bot className="size-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-brand-600">{t("AI ile yap")}</span>
              <span className="block text-ink-3">{t("Tüm adımları sırayla otomatik çalıştır")}</span>
            </span>
            <ArrowRight className="mt-1.5 size-4 shrink-0 text-brand-600 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
          <details className="mt-3 hidden rounded-[var(--radius-card)] border border-line bg-surface text-[12.5px] lg:block">
            <summary className="disclosure px-3 py-2 font-medium text-ink-2 hover:text-ink">{t("Bu görünümde sihirbaz neler yapar")}</summary>
            <ul className="list-disc space-y-1 px-3 pb-3 pl-7 text-ink-2">
              {persona.capabilities.map((c) => (
                <li key={c}>{t(c)}</li>
              ))}
            </ul>
          </details>
        </nav>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-line pb-2">
            <div>
              <p className="text-[12px] font-medium tracking-wide text-ink-3 uppercase">
                {t("Adım {i} / {n}", { i: idx + 1, n: persona.steps.length })}
              </p>
              <h2 className="text-[17px] font-semibold text-ink">{t(WIZARD_STEPS[step].title)}</h2>
              <p className="text-[12.5px] text-ink-3">{t(WIZARD_STEPS[step].short)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {prev ? (
                <LinkButton href={stepHref(prev, keep(prev))} title={t("Önceki adım")}>
                  <ArrowLeft aria-hidden />
                  {t(WIZARD_STEPS[prev].title)}
                </LinkButton>
              ) : null}
              {next ? (
                <LinkButton href={stepHref(next, keep(next))} variant="primary" arrow title={t("Sonraki adım")}>
                  {t(WIZARD_STEPS[next].title)}
                </LinkButton>
              ) : null}
            </div>
          </div>
          {body}
        </div>
      </div>
    </>
  );
}
