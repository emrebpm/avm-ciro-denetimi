import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getReconList } from "@/server/queries/audit-tests";
import { formatDateTime, formatTL } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { LinkTabs } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";

export const metadata = { title: "Ciro yeniden hesaplama" };

export default async function ReconListPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim.gor");
  const sp = await searchParams;
  const tab = param(sp, "liste") === "tum" ? "tum" : "belgeli";
  const { ids } = await getSelectedMallIds(user);
  const list = await getReconList(user, ids);
  const withDocs = list.filter((r) => r.docs > 0 || r.bank_lines > 0);
  const shown = tab === "tum" ? list : withDocs;

  return (
    <>
      <PageHeader
        title="Ciro yeniden hesaplama"
        description="Ciro, kiracının kendi kayıtlarından yeniden hesaplanır: Z raporları, e-Defter (600/610), KDV beyannamesi, Form Bs, franchise raporu ve royalty, banka POS ve nakit hareketleri, paket servis ve yemek kartı hakedişleri. Fark ve doğurduğu ek ciro kirası sözleşme kademeleriyle hesaplanır."
      />
      <LinkTabs
        active={tab}
        items={[
          { key: "belgeli", label: "Belgesi olan mağazalar", href: "?liste=belgeli", count: withDocs.length },
          { key: "tum", label: "Tüm mağazalar", href: "?liste=tum", count: list.length },
        ]}
      />
      <Card>
        {shown.length ? (
          <TableWrap label="Ciro yeniden hesaplama listesi" sortable>
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Sözleşme</TH>
                  <TH numeric>Belge</TH>
                  <TH numeric>Banka satırı</TH>
                  <TH>Yeniden hesaplama bulgusu</TH>
                  <TH numeric>Kesin fark</TH>
                  <TH>Son belge</TH>
                </tr>
              </THead>
              <tbody>
                {shown.map((r) => (
                  <TR key={r.unit_id}>
                    <TD className="whitespace-nowrap">
                      <Link href={`/mutabakat/${r.unit_id}`} className="font-semibold text-brand-500 hover:underline">
                        {r.brand}
                      </Link>{" "}
                      <span className="code text-[12px] text-ink-3">{r.unit_code}</span>
                      <span className="block text-[12px] text-ink-3">{r.mall}</span>
                    </TD>
                    <TD>
                      <span className="flex flex-wrap gap-1">
                        {r.records_access ? <Badge tone="brand">Kayıt erişimi</Badge> : <span className="text-[12px] text-ink-3">Erişim maddesi yok</span>}
                        {r.is_franchise ? <Badge>Franchise</Badge> : null}
                      </span>
                    </TD>
                    <TD numeric>{r.docs || "—"}</TD>
                    <TD numeric>{r.bank_lines || "—"}</TD>
                    <TD>
                      {r.findings ? (
                        <span className="text-[13px]">
                          <span className={r.certain ? "font-semibold text-critical" : "font-semibold text-serious"}>{r.findings} ay-bulgu</span>
                          {r.certain ? <span className="text-ink-3"> · {r.certain} kesin</span> : null}
                        </span>
                      ) : (
                        <span className="text-[12px] text-ink-3">—</span>
                      )}
                    </TD>
                    <TD numeric>{r.gap ? formatTL(r.gap) : "—"}</TD>
                    <TD className="text-[12px] whitespace-nowrap text-ink-3">{r.last_doc ? formatDateTime(r.last_doc) : "—"}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <EmptyState title="Belge girilmiş mağaza yok">Tüm mağazalar sekmesinden bir mağaza seçip belge ekleyin.</EmptyState>
        )}
      </Card>
      <Card className="mt-4">
        <CardHeader title="Nasıl çalışır?" />
        <ol className="list-decimal space-y-1 py-3 pr-4 pl-9 text-[13px] text-ink-2">
          <li>Sözleşmede kayıtlara erişim maddesi varsa kiracıdan belge istenir (vaka ekranındaki belge talebiyle).</li>
          <li>Belgeler aylık tutar olarak girilir; banka ekstresi (MT940 veya CSV) ve fiş dökümü dosya olarak yüklenir.</li>
          <li>Her ay için Z raporu, ÖKC dışı satışlar ve banka farklarıyla yeniden hesaplanan ciro ile bağımsız kaynaklar (muhasebe, KDV, royalty …) beyanla kıyaslanır.</li>
          <li>Denetim cirosu varsayılan olarak en yüksek güvenilir kaynaktır; dayanak değiştirilebilir. Fark sözleşme kademeleriyle ek ciro kirasına çevrilir ve taslak tahakkuk olarak finans onayına gönderilir.</li>
          <li>Kesin bulgular R33, güçlü bulgular R34 kuralıyla risk skoruna ve kiracı karnesine girer.</li>
        </ol>
      </Card>
    </>
  );
}
