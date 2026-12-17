import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getLegalOverview, type LegalCandidate } from "@/server/queries/legal";
import { createLegalFile } from "@/server/actions/legal";
import { DEFAULT_INTEREST_RATE, LEGAL_KIND_INFO, LEGAL_STATUS_INFO, OPEN_STATUSES, type LegalKind } from "@/domain/legal";
import type { Tone } from "@/domain/scorecard";
import { diffDays } from "@/lib/dates";
import { formatDate, formatTL, formatTLCompact } from "@/lib/format";
import { param, toId, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Input } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/callout";
import { LinkTabs } from "@/components/ui/tabs";
import { ActionForm } from "@/components/forms/action-form";
import { ToneMark } from "@/components/domain/scorecard";

export const metadata = { title: "Hukuki takip" };

const KIND_TONE: Record<LegalKind, Tone> = { odeme_ihtari: "critical", beyan_ihtari: "warn", eksik_beyan: "serious" };

export default async function LegalPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("hukuk.gor");
  const sp = await searchParams;
  const { ids } = await getSelectedMallIds(user);
  const leaseId = toId(param(sp, "sozlesme")) ?? undefined;
  const tab = param(sp, "durum") === "kapali" ? "kapali" : param(sp, "durum") === "tum" ? "tum" : "acik";
  const o = await getLegalOverview(user, leaseId ? user.mallIds : ids, leaseId);
  const canManage = can(user.role, "hukuk.yonet");

  const open = o.files.filter((f) => OPEN_STATUSES.includes(f.status));
  const shown = tab === "acik" ? open : tab === "kapali" ? o.files.filter((f) => !OPEN_STATUSES.includes(f.status)) : o.files;
  const expired = open.filter((f) => f.deadline && f.deadline < o.today && f.totals.balance > 0);
  const balance = open.reduce((a, f) => a + f.totals.balance, 0);
  const paid = o.files.reduce((a, f) => a + f.totals.paid, 0);
  const candidateSum = o.candidates.reduce((a, c) => a + c.amount, 0);
  const qs = (d: string) => `/hukuki?durum=${d}${leaseId ? `&sozlesme=${leaseId}` : ""}`;

  return (
    <>
      <PageHeader
        title={o.lease ? `Hukuki takip · ${o.lease.brand} ${o.lease.unit_code}` : "Hukuki takip"}
        description="Ödenmeyen kira için ihtar (TBK 315), geç ya da verilmeyen beyan için cezai şart, denetimde doğrulanan eksik beyan için fark kira. İhtarname taslağı hazırlanır; avukat kontrolünden sonra noterden gönderilir, tebliğ ve tahsilat izlenir."
        actions={
          leaseId ? (
            <Link href="/hukuki" className="text-[13px] text-brand-500 hover:underline">
              Tüm dosyalar
            </Link>
          ) : undefined
        }
      />

      <StatGrid className="mb-4">
        <Stat label="Açık dosya" value={String(open.length)} hint={`toplam ${o.files.length} dosya`} />
        <Stat label="Takipteki bakiye" value={formatTLCompact(balance)} hint="Asıl alacak, cezai şart ve faiz, tahsilat düşülmüş" />
        <Stat label="Süresi dolan ihtar" value={String(expired.length)} tone={expired.length ? "alarm" : undefined} hint={expired.length ? "Tebliğden sonra süre geçti, ödeme yok" : "Yok"} />
        <Stat label="Dosya açılmamış alacak" value={formatTLCompact(candidateSum)} hint={`${o.candidates.length} aday · tahsil edilen ${formatTLCompact(paid)}`} />
      </StatGrid>

      <Card className="mb-4">
        <CardHeader title="Takip adayları" description="Vadesi 30 günü geçen kira, geç ya da verilmeyen beyan, doğrulanmış eksik beyan" />
        {o.candidates.length === 0 ? (
          <EmptyState title="Takip gerektiren alacak yok">{o.lease ? "Bu sözleşme için ödenmemiş kira, cezai şart doğuran beyan ya da doğrulanmış fark bulunmuyor." : "Yeni aday oluştuğunda burada görünür."}</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {o.candidates.map((c) => (
              <CandidateRow key={c.key} c={c} canManage={canManage} />
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Dosyalar" />
        <div className="px-4 pt-2">
          <LinkTabs
            active={tab}
            items={[
              { key: "acik", label: "Açık", href: qs("acik"), count: open.length },
              { key: "kapali", label: "Kapanan", href: qs("kapali"), count: o.files.length - open.length },
              { key: "tum", label: "Tümü", href: qs("tum"), count: o.files.length },
            ]}
          />
        </div>
        {shown.length === 0 ? (
          <EmptyState title="Dosya yok">Takip adaylarından dosya açıldığında burada izlenir.</EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line md:hidden">
              {shown.map((f) => (
                <li key={f.id} className="px-4 py-2.5 text-[13px]">
                  <Link href={`/hukuki/${f.id}`} className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="font-semibold text-brand-500">
                        {f.brand} · {f.unit_code}
                      </span>
                      <span className="block text-[12px] text-ink-3">
                        #{f.id} · {LEGAL_KIND_INFO[f.kind].short} · {formatDate(f.created_at)}
                      </span>
                    </span>
                    <span className="num shrink-0 font-semibold">{formatTL(f.totals.balance)}</span>
                  </Link>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-[12px]">
                    <ToneMark tone={LEGAL_STATUS_INFO[f.status].tone} label={LEGAL_STATUS_INFO[f.status].label} />
                    <Deadline deadline={f.deadline} today={o.today} open={OPEN_STATUSES.includes(f.status) && f.totals.balance > 0} />
                  </div>
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block" label="Hukuki dosyalar" sortable>
              <Table>
                <THead>
                  <tr>
                    <TH>Dosya</TH>
                    <TH>Kiracı</TH>
                    <TH>Tür</TH>
                    <TH>Durum</TH>
                    <TH>Süre</TH>
                    <TH numeric>Alacak</TH>
                    <TH numeric>Faiz</TH>
                    <TH numeric>Tahsilat</TH>
                    <TH numeric>Bakiye</TH>
                  </tr>
                </THead>
                <tbody>
                  {shown.map((f) => (
                    <TR key={f.id}>
                      <TD className="whitespace-nowrap">
                        <Link href={`/hukuki/${f.id}`} className="font-semibold text-brand-500 hover:underline">
                          #{f.id}
                        </Link>
                        <span className="block text-[12px] text-ink-3">{formatDate(f.created_at)}</span>
                      </TD>
                      <TD>
                        {f.brand} · {f.unit_code}
                        <span className="block text-[12px] text-ink-3">{f.tenant}</span>
                      </TD>
                      <TD>
                        <ToneMark tone={KIND_TONE[f.kind]} label={LEGAL_KIND_INFO[f.kind].short} />
                      </TD>
                      <TD>
                        <ToneMark tone={LEGAL_STATUS_INFO[f.status].tone} label={LEGAL_STATUS_INFO[f.status].label} />
                      </TD>
                      <TD>
                        <Deadline deadline={f.deadline} today={o.today} open={OPEN_STATUSES.includes(f.status) && f.totals.balance > 0} />
                      </TD>
                      <TD numeric>{formatTL(f.totals.principal + f.totals.penalty)}</TD>
                      <TD numeric>{formatTL(f.totals.interest)}</TD>
                      <TD numeric>{f.totals.paid ? formatTL(f.totals.paid) : "—"}</TD>
                      <TD numeric className="font-semibold">
                        {formatTL(f.totals.balance)}
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </>
        )}
      </Card>
    </>
  );
}

function Deadline({ deadline, today, open }: { deadline: string | null; today: string; open: boolean }) {
  if (!deadline) return <span className="text-[12px] text-ink-3">tebliğ bekleniyor</span>;
  const left = diffDays(deadline, today);
  if (!open) return <span className="text-[12px] text-ink-3">{formatDate(deadline)}</span>;
  return left < 0 ? (
    <ToneMark tone="critical" label={`${-left} gün geçti`} />
  ) : left <= 7 ? (
    <ToneMark tone="serious" label={`${left} gün kaldı`} />
  ) : (
    <ToneMark tone="neutral" label={`${formatDate(deadline)} (${left} gün)`} />
  );
}

function CandidateRow({ c, canManage }: { c: LegalCandidate; canManage: boolean }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-[13px]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <ToneMark tone={KIND_TONE[c.kind]} label={<span className="font-semibold">{LEGAL_KIND_INFO[c.kind].label}</span>} />
          <Link href={`/kiraci-karnesi/${c.lease.lease_id}`} className="text-brand-500 hover:underline">
            {c.lease.brand} · {c.lease.unit_code}
          </Link>
          <span className="text-[12px] text-ink-3">{c.lease.mall}</span>
        </div>
        <p className="mt-0.5 text-[12px] text-ink-3">
          {c.reason} · dayanak {LEGAL_KIND_INFO[c.kind].basis}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="num font-semibold">{formatTL(c.amount)}</span>
        {canManage ? (
          <ActionForm action={createLegalFile} submitLabel="Dosya aç ve ihtarname hazırla" variant="secondary" resetOnSuccess={false} className="flex flex-wrap items-center gap-2 space-y-0">
            <input type="hidden" name="kind" value={c.kind} />
            <input type="hidden" name="leaseId" value={c.lease.lease_id} />
            <input type="hidden" name="caseId" value={c.caseId ?? ""} />
            <label className="flex items-center gap-1.5 text-[12px] text-ink-3">
              Faiz %/yıl
              <Input name="ratePct" type="number" min={0} max={300} step={0.25} defaultValue={DEFAULT_INTEREST_RATE * 100} className="w-20" aria-label="Yıllık gecikme faizi" />
            </label>
            {c.kind === "eksik_beyan" ? (
              <label className="flex items-center gap-1.5 text-[12px] text-ink-3">
                Cezai şart TL
                <Input name="penalty" type="number" min={0} step={100} defaultValue={0} className="w-28" aria-label="Sözleşmedeki cezai şart" />
              </label>
            ) : null}
          </ActionForm>
        ) : null}
      </div>
    </li>
  );
}
