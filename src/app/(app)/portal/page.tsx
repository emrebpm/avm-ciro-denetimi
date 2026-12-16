import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock3, FileUp, Inbox, PenLine, Upload } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getPortalSummary } from "@/server/queries/portal";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { ACCRUAL_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TrendChart } from "@/components/charts/trend-chart";
import { Cell, CellIcons, type CellStatus } from "@/components/domain/tracking-matrix";
import { addDays, dayOfWeek } from "@/lib/dates";

export const metadata = { title: "Özet" };

export default async function PortalHome() {
  const user = await requirePermission("portal.gor");
  const s = await getPortalSummary(user);
  const missingYesterday = s.units.filter((u) => !u.y_status);
  const mtd = s.units.reduce((a, u) => a + u.mtd, 0);
  const mtdLy = s.units.reduce((a, u) => a + u.mtd_ly, 0);
  const missing30 = s.units.reduce((a, u) => a + u.missing_30, 0);
  const canEnter = user.role !== "dis_denetci";
  // 7 günlük hareketli ortalama: günlük dalgalanmayı (hafta sonu, kampanya) yumuşatır. Sorgu 6 gün fazla getirir.
  const from = addDays(s.yesterday, -59);
  const trend = s.trend
    .map((t, i, all) => {
      const win = all.filter((x) => x.d <= t.d && x.d > addDays(t.d, -7));
      return { d: t.d, net: t.net, avg: win.length >= 5 ? win.reduce((a, x) => a + x.net, 0) / win.length : null };
    })
    .filter((t) => t.d >= from)
    .map((t) => ({ x: `${t.d.slice(8, 10)}.${t.d.slice(5, 7)}`, xLabel: formatDate(t.d), net: t.net, avg: t.avg }));
  const strip = new Map<number, { d: string; status: CellStatus }[]>();
  for (const r of s.recent) strip.set(r.unit_id, [...(strip.get(r.unit_id) ?? []), { d: r.d, status: r.status }]);

  return (
    <>
      <PageHeader
        title={`Merhaba, ${user.name.split(" ")[0]}`}
        description="Günlük ciro beyanlarınız, belgeleriniz ve AVM yönetiminden gelen talepler. Beyan süresi iş gününü izleyen gün 12:00'dir."
        actions={
          canEnter ? (
            <>
              <LinkButton href="/portal/excel">
                <Upload className="size-4" aria-hidden /> Excel ile yükle
              </LinkButton>
              <LinkButton href="/portal/beyan" variant="primary">
                <PenLine className="size-4" aria-hidden /> Günlük beyan gir
              </LinkButton>
            </>
          ) : null
        }
      />
      {missingYesterday.length && canEnter ? (
        <Callout tone="warn" className="mb-4" title={`Dün (${formatDate(s.yesterday)}) için ${missingYesterday.length} mağazanın beyanı eksik`}>
          {missingYesterday.map((u) => `${u.brand} ${u.unit_code}`).join(", ")}.{" "}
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
      <StatGrid>
        <Stat label="Bu ay (dün itibarıyla)" value={formatTLCompact(mtd)} delta={mtdLy ? mtd / mtdLy - 1 : null} deltaLabel="geçen yıla göre" />
        <Stat label="Zamanında beyan (90 gün)" value={formatPercent(s.lateRate?.total ? 1 - s.lateRate.late / s.lateRate.total : null)} hint="Hedef %95" icon={<Clock3 className="size-4" aria-hidden />} />
        <Stat label="Eksik gün (30 gün)" value={String(missing30)} hint={missing30 ? "Eksik beyan sözleşmeye göre gecikme cezasına konu olabilir" : "Eksik yok"} icon={missing30 ? <AlertTriangle className="size-4" aria-hidden /> : <CheckCircle2 className="size-4" aria-hidden />} />
        <Stat label="Belgeler (30 gün)" value={`${formatNumber(s.evidence30?.z)} Z · ${formatNumber(s.evidence30?.pos)} POS`} hint="Otomatik veya elle iletilen" icon={<FileUp className="size-4" aria-hidden />} />
      </StatGrid>
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Son 60 gün net ciro" description="Tüm mağazalarınız toplamı (KDV hariç)" />
          <CardBody>
            <TrendChart
              data={trend}
              series={[
                { key: "avg", label: "7 günlük ortalama", slot: 0 },
                { key: "net", label: "Günlük", slot: 1 },
              ]}
              height={236}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Mağazalarım" description={`Son 14 günün beyan durumu · dün ${formatDate(s.yesterday)}`} />
          <CellIcons />
          <ul className="divide-y divide-line text-[13px]">
            {s.units.map((u) => {
              const days = strip.get(u.unit_id) ?? [];
              const yoy = u.mtd_ly ? u.mtd / u.mtd_ly - 1 : null;
              return (
                <li key={u.unit_id} className="px-4 py-3.5 sm:px-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {u.brand} <span className="code text-[12px] font-normal text-ink-3">{u.unit_code}</span>
                      </p>
                      <p className="text-[12px] text-ink-3">
                        {u.mall} · bu ay <span className="num font-medium text-ink-2">{formatTL(u.mtd)}</span>
                        {yoy != null ? <span className={yoy < 0 ? "text-critical" : undefined}> ({formatPercent(yoy, 1, true)})</span> : null}
                      </p>
                    </div>
                    {u.y_status === "zamaninda" ? (
                      <Badge tone="good" icon={<CheckCircle2 className="size-3.5" aria-hidden />}>Dün gönderildi</Badge>
                    ) : u.y_status === "gec" ? (
                      <Badge tone="warn" icon={<Clock3 className="size-3.5" aria-hidden />}>Dün geç gönderildi</Badge>
                    ) : (
                      <Badge tone="critical" icon={<AlertTriangle className="size-3.5" aria-hidden />}>Dün eksik</Badge>
                    )}
                  </div>
                  {days.length ? (
                    <div className="mt-3">
                      <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-0.5">
                        {days.map((x) => (
                          <div key={x.d} className="flex flex-col items-center gap-1">
                            <Cell status={x.status} />
                            <span className={`num text-[10px] ${dayOfWeek(x.d) >= 5 ? "font-semibold text-ink-2" : "text-ink-3"}`}>{x.d.slice(8, 10)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line px-4 py-2.5 text-[11.5px] text-ink-3 sm:px-5">
            <span className="flex items-center gap-1.5"><Cell status="zamaninda" /> Zamanında</span>
            <span className="flex items-center gap-1.5"><Cell status="gec" /> Geç</span>
            <span className="flex items-center gap-1.5"><Cell status="eksik" /> Eksik</span>
            {canEnter && missing30 ? (
              <Link href="/portal/beyan" className="ml-auto font-medium text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
                Eksikleri gir
              </Link>
            ) : null}
          </div>
        </Card>
      </div>
      {s.rent.length ? (
        <Card className="mt-4">
          <CardHeader title={`${formatMonth(s.lastMonth)} kira hesabı`} description="Asgari kira ile ciro kirasından yüksek olanı ödenir" />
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
