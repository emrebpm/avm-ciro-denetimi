import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getCorrections, getDeclarationTracking } from "@/server/queries/sales";
import { decideCorrection } from "@/server/actions/sales";
import { formatDateTime, formatMonth, formatNumber, formatPercent, formatTL } from "@/lib/format";
import { PERIOD_LABELS, periodLabel } from "@/domain/periods";
import { param, type SearchParams, cn } from "@/lib/utils";
import { CORRECTION_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/callout";
import { DecisionForm } from "@/components/forms/decision-form";
import { TrackingMatrix, type CompactCell } from "@/components/domain/tracking-matrix";

export const metadata = { title: "Beyan takibi" };

const FIELD_LABELS: Record<string, string> = { gross: "Brüt satış", refunds: "İade", discounts: "İndirim", net: "Net ciro", vat: "KDV", cash: "Nakit", card: "Kart", other: "Diğer tahsilat", receiptCount: "Fiş sayısı" };

export default async function DeclarationsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("beyan.takip");
  const sp = await searchParams;
  const tab = param(sp, "sekme") === "duzeltme" ? "duzeltme" : "takip";
  const { ids } = await getSelectedMallIds(user);
  const [t, corrections] = await Promise.all([getDeclarationTracking(user, ids), getCorrections(user, ids)]);
  const pending = corrections.filter((c) => c.status === "beklemede");
  const canDecide = can(user.role, "duzeltme.onayla");
  const sm = t.summary;
  const lateRate = sm.total ? sm.late / sm.total : null;

  return (
    <>
      <PageHeader title="Beyan takibi" />
      <StatGrid className="mb-6">
        <Stat
          label={`${formatMonth(t.lastMonth)} beyanı eksik`}
          value={String(t.missingLastMonth.length)}
          hint={t.missingLastMonth.slice(0, 3).map((m) => m.brand).join(", ") || "Eksik yok"}
          upIsGood={false}
        />
        <Stat label="Geç aylık beyan (12 ay)" value={formatPercent(lateRate)} hint={`${formatNumber(sm.late)} / ${formatNumber(sm.total)} beyan`} />
        <Stat
          label="API ile gelen beyan (12 ay)"
          value={formatPercent(sm.total ? sm.api / sm.total : null, 0)}
          hint={`Excel ${formatPercent(sm.total ? sm.excel / sm.total : null, 0)} · Portal ${formatPercent(sm.total ? sm.portal / sm.total : null, 0)}`}
        />
        <Stat label="Onay bekleyen düzeltme" value={String(pending.length)} hint="Kilitli beyanlar yalnız onaylı düzeltmeyle değişir" />
      </StatGrid>
      <LinkTabs
        active={tab}
        items={[
          { key: "takip", label: "Dönem takibi", href: "?sekme=takip" },
          { key: "duzeltme", label: "Düzeltme talepleri", href: "?sekme=duzeltme", count: pending.length },
        ]}
      />
      {tab === "takip" ? (
        <Card>
          <TrackingMatrix
            columns={t.columns.map((c) => ({ key: c.key, label: c.label, sub: c.sub, due: c.due, title: periodLabel(c.type, c.start) }))}
            groups={[
              { label: "Aylık", span: t.groups.aylik },
              { label: "3 aylık", span: t.groups.uc_aylik },
              { label: "Yıllık", span: t.groups.yillik },
            ]}
            rows={t.matrix.map((u) => ({ id: u.unit_id, rowKey: u.lease_id, brand: u.brand, code: u.unit_code, mall: u.mall, cells: u.cells.map((c) => [c.status, c.net ?? null, c.version ?? null] as CompactCell) }))}
          />
        </Card>
      ) : (
        <Card>
          <CardHeader title="Düzeltme talepleri" />
          {corrections.length === 0 ? (
            <EmptyState title="Düzeltme talebi yok" />
          ) : (
            <ul className="divide-y divide-line">
              {corrections.map((c) => (
                <li key={c.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[1fr_1fr]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{c.brand}</span>
                      <span className="text-[12.5px] text-ink-3">
                        {c.mall} · {c.unit_code} · {periodLabel(c.period_type, c.period_start)} {PERIOD_LABELS[c.period_type].toLocaleLowerCase("tr-TR")} beyanı
                      </span>
                      <Badge tone={c.status === "beklemede" ? "warn" : c.status === "onaylandi" ? "good" : "neutral"}>{CORRECTION_STATUS_LABELS[c.status as keyof typeof CORRECTION_STATUS_LABELS]}</Badge>
                    </div>
                    <p className="mt-1 text-[13px] text-ink-2">“{c.reason}”</p>
                    <p className="mt-1 text-[12px] text-ink-3">
                      {c.requested_by ?? "Kiracı"} · {formatDateTime(c.requested_at)}
                      {c.attachment_name ? (
                        <>
                          {" · Ek: "}
                          {c.attachment_file_id ? (
                            <a href={`/api/dosya/${c.attachment_file_id}`} className="underline underline-offset-2 hover:text-ink">
                              {c.attachment_name}
                            </a>
                          ) : (
                            c.attachment_name
                          )}
                        </>
                      ) : null}
                    </p>
                    {c.decision_note ? <p className="mt-1 text-[12px] text-ink-3">Karar notu: {c.decision_note}</p> : null}
                  </div>
                  <div className="space-y-2">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="text-[11.5px] text-ink-3">
                          <th className="text-left font-medium">Alan</th>
                          <th className="text-right font-medium">Mevcut</th>
                          <th className="text-right font-medium">İstenen</th>
                          <th className="text-right font-medium">Fark</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(c.requested).map(([k, v]) => {
                          const cur = Number(c.current[k] ?? 0);
                          const money = k !== "receiptCount";
                          return (
                            <tr key={k}>
                              <td className="py-0.5 text-ink-2">{FIELD_LABELS[k] ?? k}</td>
                              <td className="num text-right">{money ? formatTL(cur, 2) : formatNumber(cur)}</td>
                              <td className="num text-right font-medium">{money ? formatTL(v, 2) : formatNumber(v)}</td>
                              <td className={cn("num text-right", v < cur ? "text-critical" : "text-ink-2")}>{money ? formatTL(v - cur, 2) : formatNumber(v - cur)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {c.status === "beklemede" ? <CorrectionContext c={c} /> : null}
                    {c.status === "beklemede" && canDecide ? (
                      <DecisionForm
                        action={decideCorrection}
                        hidden={{ id: c.id }}
                        extra={
                          Number(c.requested.net ?? c.current.net) < Number(c.current.net) ? (
                            <label className="flex items-start gap-2 text-[12.5px] text-ink-2">
                              <input type="checkbox" name="teyitAzalis" className="mt-0.5" />
                              <span>Ciroyu azaltan düzeltme: dayanak belgeyi ve dönemin Z raporu toplamını kontrol ettim.</span>
                            </label>
                          ) : null
                        }
                      />
                    ) : null}
                    {c.status === "beklemede" && !canDecide ? <p className="text-[12px] text-ink-3">Onay yetkisi finans rolündedir.</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}

/** Düzeltme onayının bağlamı: Z ve POS toplamı, açık vaka ve tahakkuk durumu (onaydan önce görülür). */
function CorrectionContext({ c }: { c: import("@/server/queries/sales").CorrectionRow }) {
  const newNet = Number(c.requested.net ?? c.current.net);
  const curNet = Number(c.current.net);
  const belowZ = c.z_net != null && newNet < c.z_net - Math.max(500, c.z_net * 0.005);
  const decreasing = newNet < curNet;
  return (
    <div className="space-y-1 rounded-[3px] border border-line bg-surface-2 px-3 py-2 text-[12.5px]">
      <p className="text-ink-2">
        Z raporu toplamı (KDV hariç): <span className="num font-medium text-ink">{c.z_net != null ? formatTL(c.z_net, 0) : "yok"}</span>
        {c.z_net != null ? <span className="text-ink-3"> · {c.z_days} gün</span> : null}
        {" · "}Banka POS (KDV dahil): <span className="num font-medium text-ink">{c.pos_card != null ? formatTL(c.pos_card, 0) : "yok"}</span>
      </p>
      {belowZ ? <p className="font-medium text-critical">İstenen net ciro Z raporu toplamının {formatTL((c.z_net ?? 0) - newNet, 0)} altında: onaylanırsa analiz bu beyanı kesin bulgu (R02) sayar.</p> : null}
      {decreasing && !c.attachment_name ? <p className="font-medium text-critical">Ciroyu azaltan talepte dayanak belge yok: onaylanamaz.</p> : null}
      {c.open_case_id ? (
        <p className="font-medium text-warn">
          Bu dönem için açık vaka var:{" "}
          <a href={`/vakalar/${c.open_case_id}`} className="underline underline-offset-2">
            vaka #{c.open_case_id}
          </a>
          . Kararı vakayla birlikte verin.
        </p>
      ) : null}
      {c.accrual_status && c.accrual_status !== "taslak" ? (
        <p className="text-ink-2">Tahakkuk {c.accrual_status === "aktarildi" ? "ERP'ye aktarılmış" : "onaylı"}: onayda fark, artı ya da eksi düzeltme kaydı olarak finans onayına gider.</p>
      ) : c.accrual_status === "taslak" ? (
        <p className="text-ink-3">Tahakkuk taslak: onayda yeni tutarla yeniden hesaplanır.</p>
      ) : null}
    </div>
  );
}
