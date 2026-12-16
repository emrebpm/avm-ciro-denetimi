import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getOmnichannelOverview, type OmniLeaseMonth } from "@/server/queries/omnichannel";
import { formatMonth, formatTL, formatTLCompact } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { CHANNEL_INFO, CHANNELS } from "@/domain/omnichannel";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { ChannelChips } from "@/components/domain/omnichannel";

export const metadata = { title: "Omnikanal satış" };

export default async function OmnichannelPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("omnikanal.gor");
  const sp = await searchParams;
  const { ids } = await getSelectedMallIds(user);
  const o = await getOmnichannelOverview(user, ids, param(sp, "ay"));
  const rows = [...o.current].sort((a, b) => b.rec.underDeclared - a.rec.underDeclared || b.rec.channelSales - a.rec.channelSales);
  const sum = (f: (r: OmniLeaseMonth) => number) => rows.reduce((a, r) => a + f(r), 0);
  const yearRent = [...o.year.values()].reduce((a, v) => a + v.rent, 0);

  return (
    <>
      <PageHeader
        title="Omnikanal satış"
        description="Tıkla-al, mağaza stoğundan gönderim, mağazada sipariş, QR sipariş, paket servis ve mağazada iade edilen online siparişler: her kanal sözleşmenin ciro tanımına göre kira matrahına dahil mi, kiracı beyanına eklemiş mi?"
      />
      <FilterBar>
        <ParamSelect name="ay" label="Ay" value={o.selected} options={o.months.map((m) => ({ value: m, label: formatMonth(m) }))} />
      </FilterBar>

      <StatGrid className="mb-4">
        <Stat label="Kanal satışı" value={formatTLCompact(sum((r) => r.rec.channelSales))} hint={`${rows.length} mağaza, ${formatMonth(o.selected)}`} />
        <Stat label="Sözleşmeye göre ciroya dahil" value={formatTLCompact(sum((r) => r.rec.includedSales))} />
        <Stat label="Beyan dışında kalan" value={formatTLCompact(sum((r) => r.rec.underDeclared))} tone={sum((r) => r.rec.underDeclared) > 0 ? "alarm" : undefined} hint={sum((r) => r.rec.overDeclared) > 0 ? `Fazla beyan (kiracı lehine) ${formatTLCompact(sum((r) => r.rec.overDeclared))}` : undefined} />
        <Stat label="Tahmini ek kira" value={formatTLCompact(sum((r) => r.rentEffect))} hint={`Son 12 ay ${formatTLCompact(yearRent)}`} />
      </StatGrid>

      <Card>
        <CardHeader title="Mağaza bazında ayrıştırma" description={formatMonth(o.selected)} />
        {rows.length === 0 ? (
          <EmptyState title="Bu ay için kanal verisi yok">E-ticaret altyapısı, platform raporu ya da kiracı dökümüyle gelen kanal satışları burada ayrıştırılır.</EmptyState>
        ) : (
          <>
            <TableWrap className="hidden md:block" label="Omnikanal" sortable>
              <Table>
                <THead>
                  <tr>
                    <TH>Kiracı</TH>
                    <TH>Kanallar</TH>
                    <TH numeric>Beyan</TH>
                    <TH numeric>Eksik beyan</TH>
                    <TH numeric>Ek kira</TH>
                    <TH numeric>12 ayda</TH>
                  </tr>
                </THead>
                <tbody>
                  {rows.map((r) => {
                    const y = o.year.get(r.leaseId);
                    return (
                      <TR key={r.leaseId}>
                        <TD>
                          <Link href={`/omnikanal/${r.leaseId}`} className="font-semibold text-brand-500 hover:underline">
                            {r.brand}
                          </Link>
                          <span className="block text-[12px] text-ink-3">
                            {r.unitCode} · {r.mall} · {r.category}
                          </span>
                        </TD>
                        <TD>
                          <ChannelChips r={r} />
                        </TD>
                        <TD numeric>{formatTL(r.declared)}</TD>
                        <TD numeric className={r.rec.underDeclared > 0 ? "font-semibold text-critical" : "text-ink-3"}>
                          {r.rec.underDeclared > 0 ? formatTL(r.rec.underDeclared) : r.rec.overDeclared > 0 ? `−${formatTL(r.rec.overDeclared)}` : "—"}
                        </TD>
                        <TD numeric>{r.rentEffect > 0 ? formatTL(r.rentEffect) : "—"}</TD>
                        <TD numeric className="text-ink-3">
                          {y?.months ? `${y.months} ay · ${formatTLCompact(y.rent)}` : "—"}
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
            <ul className="divide-y divide-line md:hidden">
              {rows.map((r) => (
                <li key={r.leaseId} className="space-y-1.5 px-4 py-3 text-[13px]">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/omnikanal/${r.leaseId}`} className="font-semibold text-brand-500">
                      {r.brand} · {r.unitCode}
                    </Link>
                    <span className={r.rec.underDeclared > 0 ? "num font-semibold text-critical" : "num text-ink-3"}>{r.rec.underDeclared > 0 ? formatTL(r.rec.underDeclared) : "—"}</span>
                  </div>
                  <ChannelChips r={r} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card className="mt-4">
        <CardHeader title="Sözleşmede açık hüküm yoksa" description="Kanal başına varsayılan; sözleşme sayfasında değiştirilebilir" />
        <ul className="divide-y divide-line text-[13px]">
          {CHANNELS.map((c) => (
            <li key={c} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2">
              <span className="w-56 font-medium">{CHANNEL_INFO[c].label}</span>
              <span className="text-ink-2">{DEFAULT_TEXT[c]}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

const DEFAULT_TEXT: Record<string, string> = {
  tikla_al: "Dahil: satış mağazada tamamlanır.",
  magazadan_gonderim: "Sözleşmede online satış dahilse dahil.",
  magazada_siparis: "Dahil: sipariş mağazada alınır.",
  qr_siparis: "Dahil: mağaza içinde gerçekleşen satış.",
  paket_servis: "Dahil: mağaza mutfağından çıkar, platform komisyonu düşülmez.",
  online_iade_magazada: "Yalnız online satış ciroya dahilse mağaza cirosundan düşülebilir.",
  online_genel: "Hariç: mağazaya dokunmayan satış, bilgi amaçlı izlenir.",
};
