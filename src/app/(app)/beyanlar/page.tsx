import Link from "next/link";
import { Check, Clock3, Minus, X } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getCorrections, getDeclarationTracking, type TrackingCell } from "@/server/queries/sales";
import { decideCorrection } from "@/server/actions/sales";
import { formatDate, formatDateTime, formatNumber, formatPercent, formatTL } from "@/lib/format";
import { dayOfWeek } from "@/lib/dates";
import { param, type SearchParams, cn } from "@/lib/utils";
import { CORRECTION_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { DecisionForm } from "@/components/forms/decision-form";

export const metadata = { title: "Beyan takibi" };

const DOW = ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pz"];
const FIELD_LABELS: Record<string, string> = { net: "Net ciro", gross: "Brüt satış", refunds: "İade", discounts: "İndirim", receiptCount: "Fiş sayısı", card: "Kart", cash: "Nakit" };

function Cell({ c }: { c: TrackingCell }) {
  const base = "mx-auto flex size-6 items-center justify-center rounded-[5px]";
  switch (c.status) {
    case "zamaninda":
      return (
        <span className={cn(base, "bg-good-bg text-good")} title={`Zamanında · ${formatTL(c.net)}${c.version && c.version > 1 ? " · düzeltilmiş" : ""}`}>
          <Check className="size-3.5" aria-label="Zamanında" />
        </span>
      );
    case "gec":
      return (
        <span className={cn(base, "bg-warn-bg text-warn")} title={`Geç beyan · ${formatTL(c.net)}`}>
          <Clock3 className="size-3.5" aria-label="Geç" />
        </span>
      );
    case "eksik":
      return (
        <span className={cn(base, "bg-critical-bg text-critical")} title="Beyan yok">
          <X className="size-3.5" aria-label="Eksik" />
        </span>
      );
    case "kapali":
      return (
        <span className={cn(base, "bg-[#eef0f3] text-ink-3")} title="Kayıtlı kapanış">
          <Minus className="size-3.5" aria-label="Kapalı" />
        </span>
      );
    default:
      return <span className={cn(base, "text-line-strong")} aria-label="Sözleşme dışı">·</span>;
  }
}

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
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
          <div className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-3 text-[12.5px] text-ink-3">
            <span className="flex items-center gap-1.5"><Cell c={{ status: "zamaninda" }} /> Zamanında</span>
            <span className="flex items-center gap-1.5"><Cell c={{ status: "gec" }} /> Geç</span>
            <span className="flex items-center gap-1.5"><Cell c={{ status: "eksik" }} /> Eksik</span>
            <span className="flex items-center gap-1.5"><Cell c={{ status: "kapali" }} /> Kayıtlı kapanış</span>
          </div>
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH className="sticky left-0 bg-surface-2">Mağaza</TH>
                  {t.dates.map((d) => (
                    <TH key={d} className={cn("px-1 text-center normal-case", dayOfWeek(d) >= 5 && "bg-[#eef0f3]")}>
                      <span className="block text-[11px] font-medium">{DOW[dayOfWeek(d)]}</span>
                      <span className="num">{d.slice(8, 10)}</span>
                    </TH>
                  ))}
                </tr>
              </THead>
              <tbody>
                {t.matrix.map((u) => (
                  <TR key={u.unit_id}>
                    <TD className="sticky left-0 min-w-[200px] bg-surface py-1.5">
                      <Link href={`/magazalar/${u.unit_id}?gorunum=gunluk`} className="font-medium hover:text-brand-600">{u.brand}</Link>
                      <span className="ml-1.5 text-[12px] text-ink-3">{u.unit_code}</span>
                    </TD>
                    {u.cells.map((c, i) => (
                      <TD key={i} className="px-1 py-1.5">
                        <Cell c={c} />
                      </TD>
                    ))}
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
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
