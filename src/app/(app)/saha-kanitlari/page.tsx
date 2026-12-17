import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getEvidenceList, getMallLocations, type EvidenceView } from "@/server/queries/field-evidence";
import { saveMallLocation } from "@/server/actions/field-evidence";
import { formatDateTime } from "@/lib/format";
import { param, toId, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { StatGrid, Stat } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Callout, EmptyState } from "@/components/ui/callout";
import { ToneMark } from "@/components/domain/scorecard";
import { CERTAINTY_TONE } from "@/domain/field-evidence";

export const metadata = { title: "Saha kanıtları" };

function worstFlag(e: EvidenceView) {
  return e.flags.find((f) => f.tone === "serious") ?? e.flags.find((f) => f.tone === "warn") ?? null;
}

function Findings({ e }: { e: EvidenceView }) {
  if (!e.findings.length)
    return (
      <span className="block">
        <ToneMark tone="good" label="Bulgu yok" />
      </span>
    );
  return (
    <span className="flex flex-col gap-0.5">
      {e.findings.map((f) => (
        <ToneMark key={f.code} tone={CERTAINTY_TONE[f.certainty]} className="items-baseline whitespace-normal" label={<span>{f.title}</span>} />
      ))}
    </span>
  );
}

function Integrity({ e }: { e: EvidenceView }) {
  const w = worstFlag(e);
  return (
    <span className="block">
      {w ? <ToneMark tone={w.tone} className="items-baseline whitespace-normal" label={w.text} /> : <ToneMark tone="good" className="items-baseline whitespace-normal" label={e.photo_count ? "Konum, saat ve fotoğraflar tutarlı" : "Konum ve saat tutarlı"} />}
    </span>
  );
}

export default async function FieldEvidencePage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const sp = await searchParams;
  const unitId = toId(param(sp, "birim"));
  const { ids } = await getSelectedMallIds(user);
  const list = await getEvidenceList(user, ids, unitId);
  const withFindings = list.filter((e) => e.findings.length).length;
  const flagged = list.filter((e) => e.flags.some((f) => f.tone === "serious")).length;
  const photos = list.reduce((s, e) => s + e.photos_received, 0);
  const isAdmin = can(user.role, "kullanici.yonet");
  const locations = isAdmin ? await getMallLocations(user) : [];
  const konum = param(sp, "konum");

  return (
    <>
      <PageHeader
        title="Saha kanıtları"
        description="Denetçinin telefondaki saha formundan gelen kayıtlar. Her kayıtta cihaz konumu, AVM'ye uzaklık, cihaz ve sunucu saati, fotoğrafların SHA-256 özeti saklanır; kayıtlar sonradan değiştirilemez."
        meta={
          unitId && list[0] ? (
            <>
              <span>
                Mağaza: <strong className="text-ink-2">{list[0].brand} {list[0].unit_code}</strong>
              </span>
              <Link href="/saha-kanitlari" className="text-brand-500 hover:underline">
                Filtreyi kaldır
              </Link>
            </>
          ) : null
        }
        actions={
          can(user.role, "saha.yonet") ? (
            <LinkButton href="/saha" variant="primary" document>
              Saha formunu aç
            </LinkButton>
          ) : null
        }
      />
      <StatGrid cols={4} className="mb-4">
        <Stat label="Kayıt" value={list.length.toLocaleString("tr-TR")} />
        <Stat label="Bulgulu kayıt" value={withFindings.toLocaleString("tr-TR")} hint="Kontrol listesinde en az bir hayır" />
        <Stat label="Konumu şüpheli" value={flagged.toLocaleString("tr-TR")} hint="AVM'ye 400 m'den uzak" />
        <Stat label="Fotoğraf" value={photos.toLocaleString("tr-TR")} />
      </StatGrid>

      <Card>
        <CardHeader title="Kayıtlar" description="En yeni üstte" />
        {list.length === 0 ? (
          <EmptyState title="Henüz saha kaydı yok">
            Denetçi telefonundan <a href="/saha" className="text-brand-500 hover:underline">/saha</a> adresini açıp ana ekrana ekleyebilir. Form çevrimdışı çalışır, kayıtlar bağlantı gelince buraya düşer.
          </EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line md:hidden">
              {list.map((e) => (
                <li key={e.id} className="px-4 py-3 text-[13px]">
                  <Link href={`/saha-kanitlari/${e.id}`} className="font-medium text-brand-500 hover:underline">
                    {e.brand} {e.unit_code}
                  </Link>
                  <span className="text-ink-3"> · {e.kindLabel}</span>
                  <div className="num text-[12px] text-ink-3">
                    {formatDateTime(e.captured_at)} · {e.auditor ?? "?"} · {e.photos_received} fotoğraf
                  </div>
                  <div className="mt-1 space-y-0.5">
                    <Findings e={e} />
                    <Integrity e={e} />
                  </div>
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>No</TH>
                    <TH>Zaman, denetçi</TH>
                    <TH>Mağaza</TH>
                    <TH>Tür</TH>
                    <TH>Bulgular</TH>
                    <TH>Bütünlük</TH>
                    <TH numeric>Foto</TH>
                    <TH>Bağlantı</TH>
                  </tr>
                </THead>
                <tbody>
                  {list.map((e) => (
                    <TR key={e.id}>
                      <TD>
                        <Link href={`/saha-kanitlari/${e.id}`} className="text-brand-500 hover:underline">
                          #{e.id}
                        </Link>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <span className="num">{formatDateTime(e.captured_at)}</span>
                        <div className="text-[12px] text-ink-3">{e.auditor ?? "?"}</div>
                      </TD>
                      <TD className="whitespace-nowrap">
                        {e.brand} <span className="text-ink-3">{e.unit_code}</span>
                        <div className="text-[12px] text-ink-3">{e.mall}</div>
                      </TD>
                      <TD className="whitespace-nowrap">{e.kindLabel}</TD>
                      <TD className="min-w-[180px] max-w-[240px]">
                        <Findings e={e} />
                      </TD>
                      <TD className="min-w-[150px] max-w-[200px]">
                        <Integrity e={e} />
                      </TD>
                      <TD numeric>{e.photos_received}</TD>
                      <TD className="whitespace-nowrap">
                        {e.case_id ? (
                          <Link href={`/vakalar/${e.case_id}`} className="text-brand-500 hover:underline">
                            Vaka #{e.case_id}
                          </Link>
                        ) : e.plan_item_id ? (
                          <Link href="/denetim-plani" className="text-brand-500 hover:underline">
                            Plan kalemi
                          </Link>
                        ) : (
                          <span className="text-ink-3">Görevsiz</span>
                        )}
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </>
        )}
      </Card>
      {isAdmin ? (
        <Card id="avm-konumlari" className="mt-4">
          <CardHeader title="AVM konumları" description="Saha kaydındaki cihaz konumu bu noktaya uzaklıkla kontrol edilir (400 m üstü şüpheli)" />
          {konum === "kaydedildi" ? <Callout tone="good" className="mx-4 mt-3" title="Konum kaydedildi" /> : konum === "hata" ? <Callout tone="critical" className="mx-4 mt-3" title="Enlem ve boylamı birlikte, ondalık sayı olarak girin (ör. 40,99231)" /> : null}
          <ul className="divide-y divide-line">
            {locations.map((m) => (
              <li key={m.id} className="px-4 py-2.5">
                <form action={saveMallLocation} className="flex flex-wrap items-end gap-x-3 gap-y-2 text-[13px]">
                  <input type="hidden" name="mallId" value={m.id} />
                  <span className="basis-full sm:basis-auto sm:min-w-[160px] sm:flex-1">
                    <span className="block font-medium">{m.name}</span>
                    <span className="text-[12px] text-ink-3">{m.lat == null ? "Koordinat girilmedi: uzaklık kontrolü yapılamıyor" : m.city}</span>
                  </span>
                  <label className="text-[12px] text-ink-3">
                    Enlem
                    <input name="lat" defaultValue={m.lat ?? ""} inputMode="decimal" className="num mt-0.5 block h-8 w-[110px] rounded-[3px] border border-line bg-surface px-2 text-[13px] text-ink" />
                  </label>
                  <label className="text-[12px] text-ink-3">
                    Boylam
                    <input name="lon" defaultValue={m.lon ?? ""} inputMode="decimal" className="num mt-0.5 block h-8 w-[110px] rounded-[3px] border border-line bg-surface px-2 text-[13px] text-ink" />
                  </label>
                  <button type="submit" className="h-8 rounded-[3px] border border-line bg-surface px-3 text-[13px] hover:bg-hover-soft">
                    Kaydet
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
