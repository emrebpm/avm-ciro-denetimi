import Link from "next/link";
import { ArrowRight, Bot } from "lucide-react";
import { and, desc, eq } from "drizzle-orm";
import { aiRuns } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { RUN_STATUS } from "@/domain/wizard/autopilot";
import { formatDateTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { cn } from "@/lib/utils";

const STEPS = ["Verileri toplu yükle", "Tüm testler çalışır", "Bulgu ve vakalar", "Rapor ve onay"] as const;

/**
 * "AI ile ciro denetimi" paneli: ürünün ana işi tek tıkla başlar, ama finansal göstergelerin önüne geçmez.
 * Gece laciverti düz zemin (degrade ve parıltı yok), petrol yeşili düğme; dört adım sade bir ilerleme şeridi.
 * layout "panel": genel bakışta öncelikli işlerin yanında dar sütun. "wide": veri yokken sayfa genişliğinde kısa şerit.
 */
export async function AiAuditBanner({ user, hasData, layout = "wide", className }: { user: AuthUser; hasData: boolean; layout?: "panel" | "wide"; className?: string }) {
  const t = await getT();
  const [last] = await withScope(user.scope, (tx) =>
    tx
      .select({ id: aiRuns.id, status: aiRuns.status, startedAt: aiRuns.startedAt })
      .from(aiRuns)
      .where(and(eq(aiRuns.orgId, user.orgId), eq(aiRuns.startedBy, user.id)))
      .orderBy(desc(aiRuns.id))
      .limit(1),
  );
  const st = last ? (RUN_STATUS[last.status as keyof typeof RUN_STATUS] ?? RUN_STATUS.hata) : null;
  const panel = layout === "panel";

  const cta = (
    <Link
      href="/sihirbaz/otomatik"
      className="btn group inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-action bg-action px-4 text-[14px] font-semibold text-white shadow-[0_1px_2px_rgba(0,0,0,0.3)] transition-colors hover:border-action-hover hover:bg-action-hover"
    >
      {hasData ? t("AI ile denetimi başlat") : t("Verileri yükle ve başlat")}
      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
  const lastRun =
    last && st ? (
      <Link href={`/sihirbaz/otomatik?kosu=${last.id}`} className="inline-flex items-center gap-1.5 text-[12.5px] text-nav-ink hover:text-white">
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", last.status === "tamamlandi" ? "bg-nav-accent" : "bg-nav-muted")} />
        <span className="underline decoration-white/25 underline-offset-[3px] hover:decoration-white">
          {t("Son koşu #{id}", { id: last.id })} · {formatDateTime(last.startedAt)} · {t(st.label)}
        </span>
      </Link>
    ) : (
      <span className="text-[12.5px] text-nav-muted">{t("Henüz AI koşusu yok")}</span>
    );

  const steps = (
    <ol className={cn("grid text-[12.5px] text-nav-ink", panel ? "grid-cols-1 gap-2.5" : "grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4")} aria-label={t("Dört adım")}>
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2.5">
          <span className="num inline-flex size-[22px] shrink-0 items-center justify-center rounded-full border border-nav-accent/45 text-[11px] font-bold text-nav-accent">{i + 1}</span>
          {t(s)}
        </li>
      ))}
    </ol>
  );

  return (
    <section aria-labelledby="ai-denetim" className={cn("rounded-[var(--radius-card)] bg-nav text-white shadow-[0_4px_16px_rgba(15,27,51,0.18)]", className)}>
      {panel ? (
        <div className="flex h-full flex-col gap-4 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-nav-accent/15 text-nav-accent">
              <Bot className="size-5" strokeWidth={1.75} aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="ai-denetim" className="text-[17px] leading-snug font-bold">
                {t("AI ile ciro denetimi")}
              </h2>
              <p className="mt-1 text-[13px] leading-relaxed text-nav-ink">{t("Belgeleri toplu yükleyin; AI tüm testleri çalıştırır, bulguları önceliklendirir, raporu onayınıza hazırlar.")}</p>
            </div>
          </div>
          <div className="border-t border-white/10 pt-4">{steps}</div>
          <div className="mt-auto flex flex-col gap-3 pt-1">
            {cta}
            {lastRun}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <div className="flex min-w-[260px] flex-1 items-start gap-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-nav-accent/15 text-nav-accent">
                <Bot className="size-5" strokeWidth={1.75} aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 id="ai-denetim" className="text-[17px] font-bold">
                  {t("AI ile ciro denetimi")}
                </h2>
                <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-nav-ink">
                  {t("Z raporu, POS ve banka ekstresini toplu yükleyin; AI tüm denetim testlerini çalıştırır, bulguları önceliklendirir, raporu ve yazışma taslaklarını onayınıza hazırlar.")}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
              {cta}
              {lastRun}
            </div>
          </div>
          <div className="border-t border-white/10 pt-4">{steps}</div>
        </div>
      )}
    </section>
  );
}
