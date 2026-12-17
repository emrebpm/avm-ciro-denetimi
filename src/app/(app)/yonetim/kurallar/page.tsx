import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getRules } from "@/server/queries/admin";
import { runAnalysisNow, updateRule } from "@/server/actions/admin";
import { formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge, CertaintyBadge } from "@/components/ui/badge";
import { Input } from "@/components/ui/form";
import { Callout } from "@/components/ui/callout";
import { isDemoMode } from "@/lib/demo";
import { DemoLockNote } from "@/components/ui/demo-lock-note";
import { ActionForm } from "@/components/forms/action-form";
import { isRatioParam, paramInputValue, paramLabel } from "@/domain/rules/params";

export const metadata = { title: "Kurallar ve eşikler" };

export default async function RulesPage() {
  const user = await requirePermission("kural.gor");
  const { list, run, counts } = await getRules(user);
  const canEdit = can(user.role, "kural.yonet");
  const canRun = can(user.role, "analiz.calistir");

  return (
    <>
      <PageHeader
        title="Kurallar ve eşikler"
        meta={run ? <span className="text-[12.5px] text-ink-3">Bulgu sayıları son analizden (#{run.id}, {formatDateTime(run.finishedAt)})</span> : null}
      />
      {isDemoMode() ? <DemoLockNote className="mb-4" /> : null}
      {canRun ? (
        <Card className="mb-4 px-5 py-4">
          <ActionForm action={runAnalysisNow} submitLabel="Analizi şimdi çalıştır" resetOnSuccess={false}>
            <p className="text-[13px] text-ink-2">Eşik değişiklikleri bir sonraki analizde uygulanır. Analiz her gece otomatik çalışır; değişikliğin etkisini görmek için elle de başlatabilirsiniz (yaklaşık 5 sn).</p>
          </ActionForm>
        </Card>
      ) : null}
      <div className="space-y-3">
        {list.map((r) => {
          const c = counts.get(r.code);
          return (
            <Card key={r.code} className={r.phase !== "MVP" ? "opacity-70" : undefined}>
              <div className="grid gap-4 px-5 py-4 lg:grid-cols-[1fr_420px]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="code text-[13px] font-semibold text-ink-2">{r.code}</span>
                    <span className="text-[15px] font-semibold">{r.name}</span>
                    <CertaintyBadge certainty={r.certainty} />
                    {r.phase !== "MVP" ? <Badge>Planlanan</Badge> : null}
                    {!r.enabled ? <Badge tone="warn">Kapalı</Badge> : null}
                  </div>
                  <p className="mt-1.5 text-[13px] text-ink-2">{r.description}</p>
                  <p className="mt-1 text-[12.5px] text-ink-3">
                    Veri: {r.data_sources} · Önerilen işlem: {r.action} · Sürüm {r.version}
                    {r.updated_by ? ` · ${r.updated_by}, ${formatDateTime(r.updated_at)}` : ""}
                  </p>
                  {c ? (
                    <p className="mt-2 text-[12.5px] text-ink-2">
                      Son analizde <strong>{c.n}</strong> bulgu, <strong>{c.units}</strong> mağaza
                    </p>
                  ) : r.phase === "MVP" ? (
                    <p className="mt-2 text-[12.5px] text-ink-3">Son analizde bulgu yok</p>
                  ) : null}
                </div>
                {canEdit && r.phase === "MVP" ? (
                  <ActionForm action={updateRule} submitLabel="Kaydet" variant="secondary" resetOnSuccess={false} className="rounded-[var(--radius-control)] border border-line bg-surface-2 p-3">
                    <input type="hidden" name="code" value={r.code} />
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(r.params).map(([k, v]) => (
                        <label key={k} className="text-[12px] text-ink-3">
                          {paramLabel(k, r.param_labels[k])}
                          {isRatioParam(k, r.param_labels[k]) ? (
                            <span className="relative mt-1 block">
                              <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-ink-3">%</span>
                              <Input name={`p_${k}`} defaultValue={paramInputValue(k, v, r.param_labels[k])} inputMode="decimal" className="h-8 pl-6 text-[13px]" />
                            </span>
                          ) : (
                            <Input name={`p_${k}`} defaultValue={paramInputValue(k, v, r.param_labels[k])} inputMode="decimal" className="mt-1 h-8 text-[13px]" />
                          )}
                        </label>
                      ))}
                      <label className="text-[12px] text-ink-3">
                        Risk ağırlığı (0–1)
                        <Input name="weight" defaultValue={String(r.weight).replace(".", ",")} inputMode="decimal" className="mt-1 h-8 text-[13px]" />
                      </label>
                      <label className="flex items-center gap-2 self-end pb-1.5 text-[13px] text-ink-2">
                        <input type="checkbox" name="enabled" defaultChecked={r.enabled} className="size-4 accent-ink" /> Etkin
                      </label>
                    </div>
                    <Input name="reason" required minLength={5} placeholder="Değişiklik gerekçesi (zorunlu, denetim izine yazılır)" className="h-8 text-[13px]" aria-label="Değişiklik gerekçesi" />
                  </ActionForm>
                ) : (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 self-start rounded-[var(--radius-control)] bg-surface-2 p-3 text-[12.5px]">
                    {Object.entries(r.params).map(([k, v]) => (
                      <div key={k} className="contents">
                        <dt className="text-ink-3">{paramLabel(k, r.param_labels[k])}</dt>
                        <dd className="num text-right">
                          {isRatioParam(k, r.param_labels[k]) ? formatPercent(v, v < 0.01 ? 1 : 0) : formatNumber(v, v < 10 && !Number.isInteger(v) ? 2 : 0)}
                        </dd>
                      </div>
                    ))}
                    <dt className="text-ink-3">Risk ağırlığı</dt>
                    <dd className="num text-right">{formatNumber(r.weight, 2)}</dd>
                  </dl>
                )}
              </div>
            </Card>
          );
        })}
      </div>
      <Callout className="mt-4" title="Bastırma">
        Kayıtlı tadilat, kapalı gün, sayaç arızası ve onaylı kampanya dönemleri ilgili kuralların alarmını bastırır; bastırılan bulgu kaydedilir ama skora girmez.
      </Callout>
    </>
  );
}
