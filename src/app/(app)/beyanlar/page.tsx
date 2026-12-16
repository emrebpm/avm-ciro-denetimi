import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getCorrections, getDeclarationTracking } from "@/server/queries/sales";
import { decideCorrection } from "@/server/actions/sales";
import { formatDate, formatDateTime, formatNumber, formatPercent, formatTL } from "@/lib/format";
import { param, type SearchParams, cn } from "@/lib/utils";
import { CORRECTION_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/callout";
import { DecisionForm } from "@/components/forms/decision-form";
import { TrackingMatrix, type CompactCell } from "@/components/domain/tracking-matrix";

export const metadata = { title: "Beyan takibi" };

const FIELD_LABELS: Record<string, string> = { net: "Net ciro", gross: "Brüt satış", refunds: "İade", discounts: "İndirim", receiptCount: "Fiş sayısı", card: "Kart", cash: "Nakit" };

export default async function DeclarationsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("beyan.takip");
  const sp = await searchParams;
  const tab = param(sp, "sekme") === "duzeltme" ? "duzeltme" : "takip";
  const { ids } = await getSelectedMallIds(user);
  const [t, corrections] = await Promise.all([getDeclarationTracking(user, ids), getCorrections(user, ids)]);
  const pending = corrections.filter((c) => c.status === "beklemede");
  const canDecide = can(user.role, "duzeltme.onayla");
  const lateRate = t.month.total ? t.month.late / t.month.total : null;

  return (
    <>
      <PageHeader title="Beyan takibi" description="Kiracıların günlük ciro beyanı: zamanında, geç ve eksik beyanlar; düzeltme talepleri. Beyan saati sözleşmeye göre ertesi gün 12:00'dir." />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label="Dün beyanı eksik" value={String(t.missingYesterday.length)} hint={t.missingYesterday.slice(0, 3).map((m) => m.brand).join(", ") || "Eksik yok"} upIsGood={false} />
        <Stat label="Geç beyan oranı (30 gün)" value={formatPercent(lateRate)} hint={`${formatNumber(t.month.late)} / ${formatNumber(t.month.total)} beyan`} />
        <Stat
          label="API ile gelen beyan (30 gün)"
          value={formatPercent(t.month.total ? t.month.api / t.month.total : null, 0)}
          hint={`Excel ${formatPercent(t.month.total ? t.month.excel / t.month.total : null, 0)} · Portal ${formatPercent(t.month.total ? t.month.portal / t.month.total : null, 0)}`}
        />
        <Stat label="Onay bekleyen düzeltme" value={String(pending.length)} hint="Kilitli beyanlar yalnız onaylı düzeltmeyle değişir" />
      </div>
      <LinkTabs
        active={tab}
        items={[
          { key: "takip", label: "Günlük takip (14 gün)", href: "?sekme=takip" },
          { key: "duzeltme", label: "Düzeltme talepleri", href: "?sekme=duzeltme", count: pending.length },
        ]}
      />
      {tab === "takip" ? (
        <Card>
          <TrackingMatrix
            dates={t.dates}
            rows={t.matrix.map((u) => ({ id: u.unit_id, brand: u.brand, code: u.unit_code, cells: u.cells.map((c) => [c.status, c.net ?? null, c.version ?? null] as CompactCell) }))}
          />
        </Card>
      ) : (
        <Card>
          <CardHeader title="Düzeltme talepleri" description="Kiracı, kilitli bir beyan için gerekçe ve belgeyle düzeltme ister; finans onaylarsa yeni sürüm oluşur." />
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
                        {c.mall} · {c.unit_code} · iş günü {formatDate(c.business_date)}
                      </span>
                      <Badge tone={c.status === "beklemede" ? "warn" : c.status === "onaylandi" ? "good" : "neutral"}>{CORRECTION_STATUS_LABELS[c.status as keyof typeof CORRECTION_STATUS_LABELS]}</Badge>
                    </div>
                    <p className="mt-1 text-[13px] text-ink-2">“{c.reason}”</p>
                    <p className="mt-1 text-[12px] text-ink-3">
                      {c.requested_by ?? "Kiracı"} · {formatDateTime(c.requested_at)}
                      {c.attachment_name ? ` · Ek: ${c.attachment_name}` : ""}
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
                    {c.status === "beklemede" && canDecide ? <DecisionForm action={decideCorrection} hidden={{ id: c.id }} /> : null}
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
