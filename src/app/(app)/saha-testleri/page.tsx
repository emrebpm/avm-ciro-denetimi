import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getFieldList, type FieldRow } from "@/server/queries/audit-tests";
import { formatDate, formatPercent, formatTL } from "@/lib/format";
import { param, toId, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { LinkTabs } from "@/components/ui/tabs";
import { Badge, CertaintyBadge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";

export const metadata = { title: "Saha testleri" };

const KIND_LABEL: Record<FieldRow["kind"], string> = { ziyaret: "Gizli müşteri", gorusme: "Kiracı görüşmesi", gozlem: "Tam gün gözlemi" };

export default async function FieldTestsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const sp = await searchParams;
  const tab = (param(sp, "tur") ?? "tum") as FieldRow["kind"] | "tum";
  const unitId = toId(param(sp, "birim"));
  const { ids } = await getSelectedMallIds(user);
  const list = await getFieldList(user, ids, unitId);
  const shown = tab === "tum" ? list : list.filter((r) => r.kind === tab);
  const q = (k: string) => `?tur=${k}${unitId ? `&birim=${unitId}` : ""}`;
  const canEdit = can(user.role, "saha.yonet");
  const newHref = (t: string) => `/saha-testleri/yeni?tur=${t}${unitId ? `&birim=${unitId}` : ""}`;

  return (
    <>
      <PageHeader
        title="Saha testleri"
        description="Gizli müşteri ziyareti, kiracı görüşmesi ve tam gün satış gözlemi. Kesin bulgular (fiş verilmemesi, başka vergi numarasına POS) ve gözlemin gösterdiği beyan açığı risk skoruna girer."
        meta={
          unitId && list[0] ? (
            <>
              <span>
                Mağaza: <strong className="text-ink-2">{list[0].brand} {list[0].unit_code}</strong>
              </span>
              <Link href="/saha-testleri" className="text-brand-500 hover:underline">
                Filtreyi kaldır
              </Link>
            </>
          ) : null
        }
        actions={
          canEdit ? (
            <>
              <LinkButton href={newHref("gizli-musteri")} variant="primary">
                Gizli müşteri formu
              </LinkButton>
              <LinkButton href={newHref("gorusme")}>Kiracı görüşmesi</LinkButton>
              <LinkButton href={newHref("gozlem")}>Tam gün gözlemi</LinkButton>
              <LinkButton href="/saha" document>Telefon formu</LinkButton>
            </>
          ) : null
        }
      />

      <LinkTabs
        active={tab}
        items={[
          { key: "tum", label: "Tümü", href: q("tum"), count: list.length },
          { key: "ziyaret", label: "Gizli müşteri", href: q("ziyaret"), count: list.filter((r) => r.kind === "ziyaret").length },
          { key: "gorusme", label: "Görüşme", href: q("gorusme"), count: list.filter((r) => r.kind === "gorusme").length },
          { key: "gozlem", label: "Tam gün gözlemi", href: q("gozlem"), count: list.filter((r) => r.kind === "gozlem").length },
        ]}
      />

      <Card>
        {shown.length ? (
          <>
            <TableWrap className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Tarih</TH>
                    <TH>Test</TH>
                    <TH>Mağaza</TH>
                    <TH>Sonuç</TH>
                    <TH>Denetçi</TH>
                  </tr>
                </THead>
                <tbody>
                  {shown.map((r) => (
                    <TR key={`${r.kind}-${r.id}`}>
                      <TD className="num whitespace-nowrap">{formatDate(r.day)}</TD>
                      <TD className="whitespace-nowrap">
                        <Link href={`/saha-testleri/${r.kind}/${r.id}`} className="font-semibold text-brand-500 hover:underline">
                          {KIND_LABEL[r.kind]}
                        </Link>
                      </TD>
                      <TD className="whitespace-nowrap">
                        {r.brand} <span className="font-mono text-[12px] text-ink-3">{r.unit_code}</span>
                        <span className="block text-[12px] text-ink-3">{r.mall}</span>
                      </TD>
                      <TD>
                        <Outcome r={r} />
                      </TD>
                      <TD className="text-[12px] whitespace-nowrap text-ink-3">{r.created_by ?? "—"}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <ul className="divide-y divide-line md:hidden">
              {shown.map((r) => (
                <li key={`${r.kind}-${r.id}`}>
                  <Link href={`/saha-testleri/${r.kind}/${r.id}`} className="block space-y-1 px-4 py-3 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-brand-500">{KIND_LABEL[r.kind]}</span>
                      <span className="num text-ink-3">{formatDate(r.day)}</span>
                    </div>
                    <p className="text-ink">
                      {r.brand} <span className="font-mono text-[12px] text-ink-3">{r.unit_code}</span>
                    </p>
                    <Outcome r={r} />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <EmptyState title="Kayıt yok">{canEdit ? "Sağ üstteki düğmelerle ilk saha testini girin. Formlar telefonda da kullanılabilir." : null}</EmptyState>
        )}
      </Card>

      <Card className="mt-4">
        <CardHeader title="Testler" />
        <dl className="divide-y divide-line text-[13px]">
          <div className="px-4 py-2.5">
            <dt className="font-semibold">Gizli müşteri</dt>
            <dd className="text-ink-2">Denetçi müşteri gibi alışveriş yapar: fiş verilip verilmediği, belgedeki tutar ve unvan, POS slibindeki vergi numarası, kullanılan kasa ve POS sayısı, stok takibi gözlenir. Kurallar GM01–GM08.</dd>
          </div>
          <div className="px-4 py-2.5">
            <dt className="font-semibold">Kiracı görüşmesi</dt>
            <dd className="text-ink-2">Satış, indirim, iade ve kayıt süreçlerini anlamak için 18 soruluk liste. Riskli cevaplar bulguya dönüşür ve vaka dosyasına girer.</dd>
          </div>
          <div className="px-4 py-2.5">
            <dt className="font-semibold">Tam gün satış gözlemi</dt>
            <dd className="text-ink-2">
              Mağazanın bir gününün satışı açılıştan kapanışa sayılır. Gözlenen ciro o günün ziyaretçisi, mağazanın ziyaretçi esnekliği, TÜFE ve kategori mevsimiyle son 12 aya taşınır; ihtiyatlı (alt) tahmin beyanı aşan aylar için ek ciro kirası hesaplanır.
            </dd>
          </div>
        </dl>
      </Card>
    </>
  );
}

function Outcome({ r }: { r: FieldRow }) {
  if (r.kind === "gozlem") {
    if (r.ratio == null) return <span className="text-[12px] text-ink-3">Hesaplanamadı</span>;
    return (
      <span className="flex flex-wrap items-center gap-2 text-[13px]">
        <Badge tone={r.gap && r.gap > 0 ? "critical" : "good"}>{r.gap && r.gap > 0 ? "Beyan açığı" : "Beyanla uyumlu"}</Badge>
        <span className="text-ink-2">
          Gözlenen / beyanların ima ettiği: <span className="num font-semibold">{formatPercent(r.ratio, 0)}</span>
          {r.rent && r.rent > 0 ? <> · ek kira {formatTL(r.rent)}</> : null}
        </span>
      </span>
    );
  }
  const f = r.findings ?? [];
  if (!f.length) return <Badge tone="good">Bulgu yok</Badge>;
  const top = [...f].sort((a, b) => (a.certainty === "kesin" ? -1 : b.certainty === "kesin" ? 1 : 0))[0];
  return (
    <span className="flex flex-wrap items-center gap-2 text-[13px]">
      <CertaintyBadge certainty={top.certainty} />
      <span className="text-ink-2">
        {top.title}
        {f.length > 1 ? <span className="text-ink-3"> ve {f.length - 1} bulgu daha</span> : null}
      </span>
    </span>
  );
}
