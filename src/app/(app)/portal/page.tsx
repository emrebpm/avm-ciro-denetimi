import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock3, FileUp, Inbox, PenLine, Upload } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getPortalSummary } from "@/server/queries/portal";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { PERIOD_LABELS, periodEnd, periodLabel } from "@/domain/periods";
import { addDays } from "@/lib/dates";
import { ACCRUAL_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TrendChart } from "@/components/charts/trend-chart";
import { Cell, CellIcons } from "@/components/domain/tracking-matrix";
import { eq } from "drizzle-orm";
import { appDb } from "@/db/client";
import { users } from "@/db/schema";
import { can } from "@/lib/auth/rbac";
import { Tx } from "@/components/ui/tx";

export const metadata = { title: "Özet" };

// Üç harfli ay adı (W8): tek harf (M = Mart/Mayıs, E = Eylül/Ekim) okunamıyordu.
const MONTH_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

export default async function PortalHome() {
  const user = await requirePermission("portal.gor");
  const [s, pref] = await Promise.all([getPortalSummary(user), appDb.select({ channel: users.reminderChannel }).from(users).where(eq(users.id, user.id)).limit(1)]);
  const askReminder = can(user.role, "beyan.gir") && (pref[0]?.channel ?? "yok") === "yok";
  const canEnter = user.role !== "dis_denetci";
  const lastNet = s.units.reduce((a, u) => a + (u.last?.net ?? 0), 0);
  const lastLy = s.units.reduce((a, u) => a + (u.lastLy?.net ?? 0), 0);
  const next = s.upcoming[0] ?? s.nextDue;
  const label = (o: { type: keyof typeof PERIOD_LABELS; start: string }) => `${periodLabel(o.type, o.start)} ${PERIOD_LABELS[o.type].toLocaleLowerCase("tr-TR")}`;
  const trend = s.trend.map((t) => ({ x: formatMonth(t.month, true), xLabel: formatMonth(t.month), current: t.current, previous: t.previous }));

  return (
    <>
      <PageHeader
        title={`Merhaba, ${user.name.split(" ")[0]}`}
        actions={
          canEnter ? (
            <>
              <LinkButton href="/portal/excel">
                <Upload className="size-4" aria-hidden /> Excel ile yükle
              </LinkButton>
              <LinkButton href="/portal/beyan" variant="primary">
                <PenLine className="size-4" aria-hidden /> Beyan gir
              </LinkButton>
            </>
          ) : null
        }
      />
      {s.overdue.length && canEnter ? (
        <Callout tone="warn" className="mb-4" title={`Süresi geçen ${s.overdue.length} beyan var`}>
          {s.overdue.slice(0, 4).map((o) => `${o.brand} ${o.unit_code}: ${label(o)} (son gün ${formatDate(o.due)})`).join(" · ")}.{" "}
          <Link href="/portal/beyan" className="font-medium underline">
            Şimdi girin
          </Link>
        </Callout>
      ) : null}
      {s.pendingRequests ? (
        <Callout tone="info" className="mb-4" title={`Yanıt bekleyen ${s.pendingRequests} belge talebi var`}>
          <Link href="/portal/talepler" className="font-medium underline">
            Taleplere git
          </Link>
        </Callout>
      ) : null}
      {askReminder ? (
        <p className="mb-4 text-[13px] text-ink-2">
          <Tx>Son günü kaçırmamak için WhatsApp ya da SMS hatırlatmasını açın:</Tx>{" "}
          <Link href="/hesap" className="font-medium text-brand-600 underline-offset-2 hover:underline">
            <Tx>Hesabım</Tx>
          </Link>
        </p>
      ) : null}
      <StatGrid>
        <Stat label={`${formatMonth(s.lastMonth)} net ciro`} value={formatTLCompact(lastNet)} delta={lastLy ? lastNet / lastLy - 1 : null} deltaLabel="geçen yılın aynı ayına göre" />
        <Stat label="Zamanında beyan (12 ay)" value={formatPercent(s.onTime.total ? 1 - s.onTime.late / s.onTime.total : null)} hint={`Hedef %95 · ${s.onTime.late} geç aylık beyan`} icon={<Clock3 className="size-4" aria-hidden />} />
        <Stat
          label="Sıradaki son gün"
          value={next ? formatDate(next.due) : "—"}
          hint={
            next
              ? `${label(next)} beyanı · ${s.upcoming[0] ? "verilebilir" : `${formatDate(addDays(periodEnd(next.type, next.start), 1))} tarihinde açılır`}`
              : "Açık mağaza yok"
          }
          icon={s.overdue.length ? <AlertTriangle className="size-4" aria-hidden /> : <CheckCircle2 className="size-4" aria-hidden />}
        />
        <Stat label="Belgeler (30 gün)" value={`${formatNumber(s.evidence30?.z)} Z · ${formatNumber(s.evidence30?.pos)} POS`} hint="Otomatik veya elle iletilen" icon={<FileUp className="size-4" aria-hidden />} />
      </StatGrid>
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Aylık net ciro" description="Son 12 ay · KDV hariç" />
          <CardBody>
            <TrendChart
              data={trend}
              series={[
                { key: "current", label: "Aylık beyan", slot: 0 },
                { key: "previous", label: "Geçen yıl", slot: 1 },
              ]}
              height={236}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Mağazalarım" description="Son 12 ayın aylık beyanı" />
          <CellIcons />
          <ul className="divide-y divide-line text-[13px]">
            {s.units.map((u) => {
              const yoy = u.last && u.lastLy ? u.last.net / u.lastLy.net - 1 : null;
              const st = u.strip.at(-1)?.status;
              return (
                <li key={u.unit_id} className="px-4 py-3.5 sm:px-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {u.brand} <span className="code text-[12px] font-normal text-ink-3">{u.unit_code}</span>
                      </p>
                      <p className="text-[12px] text-ink-3">
                        {u.mall} · {formatMonth(s.lastMonth)} <span className="num font-medium text-ink-2">{u.last ? formatTL(u.last.net) : "—"}</span>
                        {yoy != null ? <span className={yoy < 0 ? "text-critical" : undefined}> ({formatPercent(yoy, 1, true)})</span> : null}
                      </p>
                    </div>
                    {st === "zamaninda" ? (
                      <Badge tone="good">Gönderildi</Badge>
                    ) : st === "gec" ? (
                      <Badge tone="warn">Geç gönderildi</Badge>
                    ) : st === "bekleniyor" ? (
                      <Badge>Süresi dolmadı</Badge>
                    ) : st === "eksik" ? (
                      <Badge tone="critical">Eksik</Badge>
                    ) : null}
                  </div>
                  <div className="mt-3 grid grid-cols-[repeat(12,minmax(0,1fr))] gap-0.5">
                    {u.strip.map((x) => (
                      <div key={x.month} className="flex flex-col items-center gap-1">
                        <Cell status={x.status} />
                        <span className="text-[9.5px] leading-none tracking-tight text-ink-3" title={formatMonth(x.month)}>{MONTH_SHORT[Number(x.month.slice(5, 7)) - 1]}</span>
                      </div>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line px-4 py-2.5 text-[11.5px] text-ink-3 sm:px-5">
            <span className="flex items-center gap-1.5"><Cell status="zamaninda" /> Zamanında</span>
            <span className="flex items-center gap-1.5"><Cell status="gec" /> Geç</span>
            <span className="flex items-center gap-1.5"><Cell status="eksik" /> Eksik</span>
            {canEnter && s.overdue.length ? (
              <Link href="/portal/beyan" className="ml-auto font-medium text-brand-600 hover:underline">
                Eksikleri gir
              </Link>
            ) : null}
          </div>
        </Card>
      </div>
      {s.rent.length ? (
        <Card className="mt-4">
          <CardHeader title={`${s.rent[0] ? formatMonth(s.rent[0].period_start) : ""} kira hesabı`} />
          <ul className="divide-y divide-line sm:hidden">
            {s.rent.map((r) => (
              <li key={r.unit_code} className="space-y-2 px-4 py-3 text-[13px]">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium">
                    {r.brand} <span className="code text-[12px] font-normal text-ink-3">{r.unit_code}</span>
                  </p>
                  <Badge tone={r.status === "taslak" ? "warn" : "good"}>{r.status === "taslak" ? "Onay bekliyor" : ACCRUAL_STATUS_LABELS[r.status as keyof typeof ACCRUAL_STATUS_LABELS]}</Badge>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12.5px]">
                  <dt className="text-ink-3">Ciro (matrah)</dt>
                  <dd className="num text-right">{formatTL(r.turnover)}</dd>
                  <dt className="text-ink-3">Asgari kira</dt>
                  <dd className="num text-right">{formatTL(r.min_rent)}</dd>
                  <dt className="text-ink-3">Ciro kirası</dt>
                  <dd className="num text-right">{formatTL(r.turnover_rent)}</dd>
                  <dt className="font-medium text-ink">Ödenecek</dt>
                  <dd className="num text-right font-semibold">{formatTL(r.payable_rent)}</dd>
                </dl>
              </li>
            ))}
          </ul>
          <TableWrap className="hidden sm:block">
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH numeric>Ciro (matrah)</TH>
                  <TH numeric>Asgari kira</TH>
                  <TH numeric>Ciro kirası</TH>
                  <TH numeric>Ödenecek</TH>
                  <TH>Durum</TH>
                </tr>
              </THead>
              <tbody>
                {s.rent.map((r) => (
                  <TR key={r.unit_code}>
                    <TD>
                      {r.brand} <span className="code text-[12px] text-ink-3">{r.unit_code}</span>
                    </TD>
                    <TD numeric>{formatTL(r.turnover)}</TD>
                    <TD numeric>{formatTL(r.min_rent)}</TD>
                    <TD numeric>{formatTL(r.turnover_rent)}</TD>
                    <TD numeric className="font-semibold">{formatTL(r.payable_rent)}</TD>
                    <TD>
                      <Badge tone={r.status === "taslak" ? "warn" : "good"}>{r.status === "taslak" ? "Hesaplandı, onay bekliyor" : ACCRUAL_STATUS_LABELS[r.status as keyof typeof ACCRUAL_STATUS_LABELS]}</Badge>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Card>
      ) : null}
      <p className="mt-4 flex items-center gap-1.5 text-[12px] text-ink-3">
        <Inbox className="size-3.5" aria-hidden /> Verileriniz KVKK kapsamında yalnız sözleşmedeki kira hesabı ve beyan doğrulaması için işlenir; diğer kiracılar sizin verinizi göremez.
      </p>
    </>
  );
}
