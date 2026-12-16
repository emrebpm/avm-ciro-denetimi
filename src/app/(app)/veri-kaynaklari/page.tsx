import { AlertTriangle, CloudRain, Snowflake } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { getCalendar, getFootfall, getIndices, getWeather } from "@/server/queries/external";
import { addCalendarEvent, upsertSeries } from "@/server/actions/external";
import { formatDate, formatMonth, formatNumber, formatPercent } from "@/lib/format";
import { addMonths, todayIstanbul } from "@/lib/dates";
import { param, type SearchParams } from "@/lib/utils";
import { CALENDAR_KIND_LABELS } from "@/domain/labels";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Field, Input, Select } from "@/components/ui/form";
import { Callout } from "@/components/ui/callout";
import { ActionForm } from "@/components/forms/action-form";
import { TrendChart } from "@/components/charts/trend-chart";
import { BarList } from "@/components/charts/bar-list";

export const metadata = { title: "Dış veri kaynakları" };

const TABS = [
  { key: "ziyaretci", label: "Ziyaretçi ve otopark" },
  { key: "endeks", label: "TÜFE ve AYD endeksi" },
  { key: "hava", label: "Hava durumu" },
  { key: "takvim", label: "Takvim" },
];
const STATUS_LABELS: Record<string, string> = { sifir: "Sayaç sıfır okudu", donmus: "Sayaç donmuş (aynı değer)" };
const DOW = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

export default async function ExternalPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("dis_veri.gor");
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === param(sp, "sekme")) ? param(sp, "sekme")! : "ziyaretci";
  const { ids } = await getSelectedMallIds(user);
  const malls = (await getUserMalls(user)).filter((m) => ids.includes(m.id));
  const canEdit = can(user.role, "dis_veri.yonet");

  return (
    <>
      <PageHeader
        title="Dış veri kaynakları"
        description="Tahmini ciro ve kurallarda kullanılan dış veriler. Sayaç arızası gibi bilinen sorunlu günler modelden otomatik çıkarılır; veri sorunu mağazaya alarm olarak yansımaz."
      />
      <LinkTabs active={tab} items={TABS.map((t) => ({ ...t, href: `?sekme=${t.key}` }))} />
      {tab === "ziyaretci" ? <Footfall user={user} ids={ids} malls={malls} /> : null}
      {tab === "endeks" ? <Indices user={user} canEdit={canEdit} /> : null}
      {tab === "hava" ? <Weather user={user} ids={ids} /> : null}
      {tab === "takvim" ? <CalendarTab user={user} ids={ids} malls={malls} canEdit={canEdit} /> : null}
    </>
  );
}

type U = Awaited<ReturnType<typeof requirePermission>>;

async function Footfall({ user, ids, malls }: { user: U; ids: number[]; malls: { id: number; name: string }[] }) {
  const f = await getFootfall(user, ids);
  const dates = [...new Set(f.daily.map((d) => d.date))];
  const rowsFoot = dates.map((d) => {
    const row: Record<string, string | number | null> = { x: `${d.slice(8, 10)}.${d.slice(5, 7)}`, xLabel: formatDate(d) };
    for (const m of malls) {
      const r = f.daily.find((x) => x.date === d && x.mall_id === m.id);
      row[`m${m.id}`] = r && r.status === "normal" ? r.footfall : null;
    }
    return row;
  });
  const rowsPark = dates.map((d) => {
    const row: Record<string, string | number | null> = { x: `${d.slice(8, 10)}.${d.slice(5, 7)}`, xLabel: formatDate(d) };
    for (const m of malls) row[`m${m.id}`] = f.daily.find((x) => x.date === d && x.mall_id === m.id)?.parking ?? null;
    return row;
  });
  const last30 = f.daily.filter((d) => d.date > dates[Math.max(0, dates.length - 31)]);
  const tot = last30.reduce((s, d) => s + d.footfall, 0);
  const totLy = last30.reduce((s, d) => s + (d.ly ?? 0), 0);
  const park = last30.reduce((s, d) => s + d.parking, 0);
  const maxH = Math.max(1, ...f.hourly.map((h) => h.entries));
  const hours = [...new Set(f.hourly.map((h) => h.h))].sort((a, b) => a - b);
  const series = malls.map((m, i) => ({ key: `m${m.id}`, label: m.name, slot: i === 0 ? 0 : i + 1 }));

  return (
    <div className="space-y-4">
      <StatGrid cols={3}>
        <Stat label="Son 30 gün ziyaretçi" value={formatNumber(tot)} delta={totLy ? tot / totLy - 1 : null} deltaLabel="geçen yıla göre (364 gün)" />
        <Stat label="Günlük ortalama" value={formatNumber(tot / Math.max(1, last30.length / Math.max(1, malls.length)))} hint="Seçili AVM'ler toplamı" />
        <Stat label="Otopark / ziyaretçi" value={formatPercent(tot ? park / tot : null)} hint="Araçla gelen ziyaretçi göstergesi" />
      </StatGrid>
      <Card>
        <CardHeader title="Günlük ziyaretçi" description={`${formatDate(f.from)} – ${formatDate(f.to)} · sayaç arızalı günler boş bırakılır`} />
        <CardBody>
          <TrendChart data={rowsFoot} series={series} valueFormat="number" height={240} />
        </CardBody>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Saatlik yoğunluk" description="Son 8 hafta, saat başı ortalama giriş (koyu = yoğun)" />
          <CardBody className="overflow-x-auto">
            <table className="text-[11px]">
              <thead>
                <tr>
                  <th />
                  {hours.map((h) => (
                    <th key={h} className="px-0.5 font-normal text-ink-3">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DOW.map((d, di) => (
                  <tr key={d}>
                    <th className="pr-2 text-left font-normal text-ink-3">{d}</th>
                    {hours.map((h) => {
                      const v = f.hourly.find((x) => x.h === h && x.dow === di)?.entries ?? 0;
                      const t = v / maxH;
                      return (
                        <td key={h} className="p-0.5">
                          <div className="size-6 rounded-[3px]" style={{ background: `rgba(37,125,224,${0.06 + t * 0.94})` }} title={`${d} ${h}:00 · ortalama ${formatNumber(v)} giriş`} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Kapı dağılımı" description="Son 30 gün giriş" />
          <CardBody>
            <BarList items={f.gates.map((g) => ({ label: g.gate, sub: g.mall, value: g.entries }))} format={(v) => formatNumber(v)} />
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Günlük otopark girişi" />
        <CardBody>
          <TrendChart data={rowsPark} series={series} valueFormat="number" height={200} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Sayaç veri kalitesi" description="Sıfır veya donmuş okumalar otomatik işaretlenir, tahminde yerine emsal günlerden değer atanır" />
        {f.anomalies.length ? (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Tarih</TH>
                  <TH>AVM</TH>
                  <TH>Sorun</TH>
                  <TH numeric>Kayıtlı değer</TH>
                </tr>
              </THead>
              <tbody>
                {f.anomalies.map((a, i) => (
                  <TR key={i}>
                    <TD>{formatDate(a.date)}</TD>
                    <TD>{a.mall}</TD>
                    <TD>
                      <Badge tone="warn" icon={<AlertTriangle className="size-3.5" aria-hidden />}>
                        {STATUS_LABELS[a.status] ?? a.status}
                      </Badge>
                    </TD>
                    <TD numeric>{formatNumber(a.footfall)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <CardBody className="text-[13px] text-ink-3">Sorunlu okuma yok.</CardBody>
        )}
      </Card>
    </div>
  );
}

async function Indices({ user, canEdit }: { user: U; canEdit: boolean }) {
  const all = await getIndices(user);
  const codes = [...new Set(all.map((r) => r.code))];
  const months = [...new Set(all.map((r) => r.period))].sort().reverse().slice(0, 13);
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader title="Aylık endeksler" description="TÜFE 2025=100 · AYD m² başına aylık ciro (TL)" />
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>Seri</TH>
                {months.map((m) => (
                  <TH key={m} numeric className="normal-case">
                    {formatMonth(m, true)}
                  </TH>
                ))}
              </tr>
            </THead>
            <tbody>
              {codes.map((c) => {
                const rs = all.filter((r) => r.code === c);
                return (
                  <TR key={c}>
                    <TD className="min-w-[220px]">
                      <span className="font-medium">{rs[0].name}</span>
                      <p className="max-w-[260px] truncate text-[11.5px] text-ink-3" title={rs[0].source}>{rs[0].source}</p>
                    </TD>
                    {months.map((m) => {
                      const v = rs.find((r) => r.period === m)?.value;
                      return (
                        <TD key={m} numeric className="text-[12.5px]">
                          {v != null ? formatNumber(v, c.startsWith("tufe") ? 1 : 0) : "—"}
                        </TD>
                      );
                    })}
                  </TR>
                );
              })}
            </tbody>
          </Table>
        </TableWrap>
      </Card>
      <div className="space-y-4">
        {canEdit ? (
          <Card>
            <CardHeader title="Endeks değeri gir" description="AYD değerleri yalnız grafik olarak yayımlandığı için elle girilir" />
            <CardBody>
              <ActionForm action={upsertSeries} submitLabel="Kaydet">
                <Field label="Seri" htmlFor="code">
                  <Select id="code" name="code" defaultValue="ayd_m2_ciro_genel">
                    {codes.map((c) => (
                      <option key={c} value={c}>
                        {all.find((r) => r.code === c)?.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Dönem" htmlFor="period">
                    <Input id="period" name="period" type="month" defaultValue={addMonths(todayIstanbul(), -1).slice(0, 7)} required />
                  </Field>
                  <Field label="Değer" htmlFor="value">
                    <Input id="value" name="value" type="number" step="0.01" min={0} required />
                  </Field>
                </div>
                <Field label="Kaynak" htmlFor="source">
                  <Input id="source" name="source" placeholder="Ör. AYD-Akademetre basın bülteni" required />
                </Field>
              </ActionForm>
            </CardBody>
          </Card>
        ) : null}
        <Callout title="Nasıl kullanılır?">
          TÜFE, dönem raporlarında reel büyümeyi ve tahmin modelinde fiyat etkisini hesaplar. AYD m² verimi, kategori ve AVM verimliliğinin sektör kıyasıdır.
        </Callout>
      </div>
    </div>
  );
}

async function Weather({ user, ids }: { user: U; ids: number[] }) {
  const w = await getWeather(user, ids);
  return (
    <Card>
      <CardHeader title="Günlük hava durumu" description="Son 3 hafta · yağış ve kar, regresyon modelinde ziyaretçi ve ciro etkisi olarak kullanılır" />
      <TableWrap>
        <Table>
          <THead>
            <tr>
              <TH>Tarih</TH>
              <TH>AVM</TH>
              <TH numeric>En yüksek</TH>
              <TH numeric>En düşük</TH>
              <TH numeric>Yağış</TH>
              <TH>Durum</TH>
              <TH numeric>Ziyaretçi</TH>
            </tr>
          </THead>
          <tbody>
            {w.map((r, i) => (
              <TR key={i}>
                <TD>{formatDate(r.date)}</TD>
                <TD>{r.mall}</TD>
                <TD numeric>{formatNumber(r.temp_max, 1)} °C</TD>
                <TD numeric>{formatNumber(r.temp_min, 1)} °C</TD>
                <TD numeric>{formatNumber(r.precipitation_mm, 1)} mm</TD>
                <TD>
                  {r.snow ? (
                    <Badge tone="brand" icon={<Snowflake className="size-3.5" aria-hidden />}>Kar</Badge>
                  ) : r.precipitation_mm >= 5 ? (
                    <Badge tone="brand" icon={<CloudRain className="size-3.5" aria-hidden />}>Yağışlı</Badge>
                  ) : (
                    <span className="text-ink-3">—</span>
                  )}
                </TD>
                <TD numeric>{formatNumber(r.footfall)}</TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </TableWrap>
    </Card>
  );
}

async function CalendarTab({ user, ids, malls, canEdit }: { user: U; ids: number[]; malls: { id: number; name: string }[]; canEdit: boolean }) {
  const ev = await getCalendar(user, ids);
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <Card>
        <CardHeader title="Takvim olayları" description="Bayram, arefe, okul tatili, kampanya ve AVM etkinlikleri; modelde özellik olarak kullanılır (maaş günleri gizli)" />
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH>Tarih</TH>
                <TH>Olay</TH>
                <TH>Tür</TH>
                <TH>Kapsam</TH>
              </tr>
            </THead>
            <tbody>
              {ev.map((e) => (
                <TR key={e.id}>
                  <TD className="whitespace-nowrap">
                    {formatDate(e.start_date)}
                    {e.end_date !== e.start_date ? ` – ${formatDate(e.end_date)}` : ""}
                  </TD>
                  <TD className="font-medium">{e.name}</TD>
                  <TD>
                    <Badge tone={e.kind === "kampanya" || e.kind === "avm_etkinligi" ? "brand" : "neutral"}>{CALENDAR_KIND_LABELS[e.kind] ?? e.kind}</Badge>
                  </TD>
                  <TD className="text-ink-2">{e.mall ?? "Ulusal"}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      </Card>
      {canEdit ? (
        <Card>
          <CardHeader title="Olay ekle" />
          <CardBody>
            <ActionForm action={addCalendarEvent} submitLabel="Ekle">
              <Field label="Ad" htmlFor="name">
                <Input id="name" name="name" placeholder="Ör. Yılbaşı alışveriş festivali" required />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Tür" htmlFor="kind">
                  <Select id="kind" name="kind" defaultValue="kampanya">
                    <option value="kampanya">Kampanya</option>
                    <option value="avm_etkinligi">AVM etkinliği</option>
                    <option value="resmi_tatil">Resmî tatil</option>
                    <option value="okul_tatili">Okul tatili</option>
                  </Select>
                </Field>
                <Field label="Kapsam" htmlFor="mallId">
                  <Select id="mallId" name="mallId" defaultValue={String(malls[0]?.id ?? "")}>
                    <option value="">Ulusal</option>
                    {malls.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Başlangıç" htmlFor="sd">
                  <Input id="sd" name="startDate" type="date" required />
                </Field>
                <Field label="Bitiş" htmlFor="ed">
                  <Input id="ed" name="endDate" type="date" required />
                </Field>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
