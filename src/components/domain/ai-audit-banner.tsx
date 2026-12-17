import Link from "next/link";
import { ArrowRight, Bot } from "lucide-react";
import { and, desc, eq } from "drizzle-orm";
import { aiRuns } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { RUN_STATUS } from "@/domain/wizard/autopilot";
import { formatDateTime } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

const STEPS = ["Verileri toplu yükle", "Tüm testler çalışır", "Bulgu ve vakalar", "Rapor ve onay"] as const;

/**
 * Genel bakışın başındaki "AI ile ciro denetimi" şeridi: ürünün ana işi tek tıkla başlar.
 * BPM laciverti düz zemin, süs ve degrade yok; adımlar numaralı, son koşu varsa sonucuna bağlantı.
 */
export async function AiAuditBanner({ user, hasData }: { user: AuthUser; hasData: boolean }) {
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

  return (
    <section aria-labelledby="ai-denetim" className="mb-4 overflow-hidden rounded-[var(--radius-card)] bg-action text-white shadow-[0_2px_6px_rgba(13,13,71,0.2)]">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
        <div className="flex min-w-[260px] flex-1 items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[4px] border border-white/30 bg-white/10">
            <Bot className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id="ai-denetim" className="text-[16px] font-semibold">
              {t("AI ile ciro denetimi")}
            </h2>
            <p className="mt-0.5 max-w-2xl text-[13px] text-white/80">
              {t("Z raporu, POS ve banka ekstresini toplu yükleyin; AI tüm denetim testlerini çalıştırır, bulguları önceliklendirir, raporu ve yazışma taslaklarını onayınıza hazırlar.")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <Link
            href="/sihirbaz/otomatik"
            className="btn group inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-white bg-white px-4 text-[14px] font-semibold text-brand-600 shadow-[0_1px_2px_rgba(0,0,0,0.25)] hover:bg-brand-50"
          >
            {hasData ? t("AI ile denetimi başlat") : t("Verileri yükle ve başlat")}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
          {last && st ? (
            <Link href={`/sihirbaz/otomatik?kosu=${last.id}`} className="text-[12.5px] text-white/85 underline decoration-white/40 underline-offset-[3px] hover:text-white hover:decoration-white">
              {t("Son koşu #{id}", { id: last.id })} · {formatDateTime(last.startedAt)} · {t(st.label)}
            </Link>
          ) : null}
        </div>
      </div>
      <ol className="grid grid-cols-2 border-t border-white/15 bg-black/10 text-[12px] text-white/85 sm:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2 px-5 py-2 [&+li]:border-l [&+li]:border-white/15">
            <span className="num inline-flex size-5 shrink-0 items-center justify-center rounded-[3px] border border-white/35 text-[11px] font-semibold text-white">{i + 1}</span>
            {t(s)}
          </li>
        ))}
      </ol>
    </section>
  );
}
