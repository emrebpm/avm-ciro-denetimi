import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock3, FileUp, Inbox, PenLine, Upload } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { getPortalSummary } from "@/server/queries/portal";
import { formatDate, formatMonth, formatNumber, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { ACCRUAL_STATUS_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { TrendChart } from "@/components/charts/trend-chart";

export const metadata = { title: "Özet" };

export default async function PortalHome() {
  const user = await requirePermission("portal.gor");
  const s = await getPortalSummary(user);
  const missingYesterday = s.units.filter((u) => !u.y_status);
  const mtd = s.units.reduce((a, u) => a + u.mtd, 0);
  const mtdLy = s.units.reduce((a, u) => a + u.mtd_ly, 0);
  const missing30 = s.units.reduce((a, u) => a + u.missing_30, 0);
  const canEnter = user.role !== "dis_denetci";
  const trend = s.trend.map((t) => ({ x: `${t.d.slice(8, 10)}.${t.d.slice(5, 7)}`, xLabel: formatDate(t.d), net: t.net }));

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
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label="Bu ay (dün itibarıyla)" value={formatTLCompact(mtd)} delta={mtdLy ? mtd / mtdLy - 1 : null} deltaLabel="geçen yıla göre" />
        <Stat label="Zamanında beyan (90 gün)" value={formatPercent(s.lateRate?.total ? 1 - s.lateRate.late / s.lateRate.total : null)} hint="Hedef %95" icon={<Clock3 className="size-4" aria-hidden />} />
        <Stat label="Eksik gün (30 gün)" value={String(missing30)} hint={missing30 ? "Eksik beyan sözleşmeye göre gecikme cezasına konu olabilir" : "Eksik yok"} icon={missing30 ? <AlertTriangle className="size-4" aria-hidden /> : <CheckCircle2 className="size-4" aria-hidden />} />
        <Stat label="Belgeler (30 gün)" value={`${formatNumber(s.evidence30?.z)} Z · ${formatNumber(s.evidence30?.pos)} POS`} hint="Otomatik veya elle iletilen" icon={<FileUp className="size-4" aria-hidden />} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Son 60 gün net ciro" description="Tüm mağazalarınız toplamı (KDV hariç)" />
          <CardBody>
            <TrendChart data={trend} series={[{ key: "net", label: "Net ciro", slot: 0 }]} height={220} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Mağazalarım" description={`Dünkü beyan durumu · ${formatDate(s.yesterday)}`} />
          <ul className="divide-y divide-line text-[13px]">
            {s.units.map((u) => (
              <li key={u.unit_id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <div>
                  <p className="font-medium">
                    {u.brand} <span className="font-normal text-ink-3">{u.unit_code}</span>
                  </p>
                  <p className="text-[12px] text-ink-3">
                    {u.mall} · bu ay {formatTL(u.mtd)}
                  </p>
                </div>
                {u.y_status === "zamaninda" ? (
                  <Badge tone="good" icon={<CheckCircle2 className="size-3.5" aria-hidden />}>Gönderildi</Badge>
                ) : u.y_status === "gec" ? (
                  <Badge tone="warn" icon={<Clock3 className="size-3.5" aria-hidden />}>Geç gönderildi</Badge>
                ) : (
                  <Badge tone="critical" icon={<AlertTriangle className="size-3.5" aria-hidden />}>Eksik</Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {s.rent.length ? (
        <Card className="mt-4">
          <CardHeader title={`${formatMonth(s.lastMonth)} kira hesabı`} description="Asgari kira ile ciro kirasından yüksek olanı ödenir" />
          <TableWrap>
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
                      {r.brand} <span className="text-ink-3">{r.unit_code}</span>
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
