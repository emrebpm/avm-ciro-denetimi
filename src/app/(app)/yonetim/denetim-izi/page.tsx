import { Download, ShieldCheck, ShieldX } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { ROLE_LABELS, type Role } from "@/lib/auth/rbac";
import { getAuditTrail, verifyAuditChain } from "@/server/queries/admin";
import { formatDateTime, formatNumber } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";

export const metadata = { title: "Denetim izi" };

const ACTION_LABELS: Record<string, string> = {
  "analiz.calistir": "Analiz çalıştırıldı",
  "api_anahtari.iptal": "API anahtarı iptal",
  "api_anahtari.olustur": "API anahtarı oluşturuldu",
  "belge.pos_gun_sonu": "POS gün sonu girildi",
  "belge.z_raporu": "Z raporu girildi",
  "beyan.gonder": "Beyan gönderildi",
  "denetim_izi.disa_aktar": "Denetim izi dışa aktarıldı",
  "dis_veri.endeks": "Endeks verisi güncellendi",
  "dis_veri.takvim": "Takvim güncellendi",
  "duzeltme.onayla": "Düzeltme onaylandı",
  "duzeltme.reddet": "Düzeltme reddedildi",
  "duzeltme.talep": "Düzeltme talebi",
  "entegrasyon.simulasyon": "Entegrasyon denemesi",
  "excel.onayla": "Excel onaylandı",
  "excel.reddet": "Excel iptal edildi",
  "excel.yukle": "Excel yüklendi",
  "kullanici.olustur": "Kullanıcı oluşturuldu",
  "kural.guncelle": "Kural güncellendi",
  "sozlesme.kosul_ekle": "Sözleşme koşulu eklendi",
  "tahakkuk.erp_aktar": "ERP'ye aktarıldı",
  "tahakkuk.onayla": "Tahakkuk onaylandı",
  "talep.yanitla": "Belge talebi yanıtlandı",
  "vaka.ac": "Vaka açıldı",
  "vaka.belge_iste": "Belge istendi",
  "vaka.karar": "Vaka kararı",
  "vaka.yerinde_denetim": "Yerinde denetim",
  "oturum.giris": "Oturum açıldı",
  "oturum.ac": "Oturum açıldı",
  "oturum.kapat": "Oturum kapandı",
  "oturum.cikis": "Oturum kapandı",
  "oturum.basarisiz": "Başarısız giriş",
};

const PREFIX_LABELS: Record<string, string> = {
  oturum: "Oturum",
  vaka: "Vaka",
  kural: "Kural",
  analiz: "Analiz",
  tahakkuk: "Tahakkuk",
  duzeltme: "Düzeltme",
  excel: "Excel",
  beyan: "Beyan",
  belge: "Belge",
  sozlesme: "Sözleşme",
  dis_veri: "Dış veri",
  api_anahtari: "API anahtarı",
  kullanici: "Kullanıcı",
  entegrasyon: "Entegrasyon",
  talep: "Talep",
};

function short(v: unknown): string {
  if (v == null) return "";
  const s = JSON.stringify(v);
  return s.length > 140 ? s.slice(0, 140) + "…" : s;
}

export default async function AuditTrailPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim_izi.gor");
  const sp = await searchParams;
  const action = param(sp, "islem") ?? "";
  const page = Math.max(1, Number(param(sp, "sayfa") ?? 1) || 1);
  const [{ list, total, actions }, chain] = await Promise.all([getAuditTrail(user, { action, page }), verifyAuditChain(user)]);
  const pages = Math.max(1, Math.ceil(total / 50));
  return (
    <>
      <PageHeader
        title="Denetim izi"
        actions={
          <LinkButton href={`/api/denetim-izi${action ? `?islem=${action}` : ""}`} prefetch={false}>
            <Download className="size-4" aria-hidden /> CSV
          </LinkButton>
        }
      />
      {chain.first_broken_id ? (
        <Callout tone="critical" title="Zincir bütünlüğü bozuk" className="mb-4">
          <span className="flex items-center gap-1.5">
            <ShieldX className="size-4" aria-hidden /> #{chain.first_broken_id} numaralı kayıtta hash uyuşmazlığı. Kayıt dışı değişiklik olabilir.
          </span>
        </Callout>
      ) : (
        <Callout tone="good" title="Zincir doğrulandı" className="mb-4">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="size-4" aria-hidden /> {formatNumber(chain.checked)} kaydın tamamı önceki kaydın özetiyle tutarlı.
          </span>
        </Callout>
      )}
      <FilterBar>
        <ParamSelect name="islem" label="İşlem türü" value={action} reset={["sayfa"]} options={[{ value: "", label: "Tümü" }, ...actions.map((a) => ({ value: a.prefix, label: `${PREFIX_LABELS[a.prefix] ?? a.prefix} (${a.n})` }))]} />
        <span className="text-[12.5px] text-ink-3">
          {formatNumber(total)} kayıt · sayfa {page} / {pages}
        </span>
      </FilterBar>
      <Card>
        <TableWrap label="Denetim izi" sticky>
          <Table>
            <THead>
              <tr>
                <TH>Zaman</TH>
                <TH>Kullanıcı</TH>
                <TH>İşlem</TH>
                <TH>Kayıt</TH>
                <TH>Ayrıntı</TH>
                <TH>Hash</TH>
              </tr>
            </THead>
            <tbody>
              {list.map((a) => (
                <TR key={a.id}>
                  <TD className="whitespace-nowrap">{formatDateTime(a.at)}</TD>
                  <TD className="min-w-[180px]">
                    <span className="text-ink">{a.user_email ?? "Sistem"}</span>
                    <p className="text-[12px] text-ink-3">
                      {a.role ? ROLE_LABELS[a.role as Role] ?? a.role : ""}
                      {a.ip ? ` · ${a.ip}` : ""}
                    </p>
                  </TD>
                  <TD>
                    <span title={a.action}>
                      <Badge tone={a.action.includes("basarisiz") ? "critical" : "neutral"}>{ACTION_LABELS[a.action] ?? a.action}</Badge>
                    </span>
                  </TD>
                  <TD className="text-[12.5px] text-ink-2">
                    {a.entity}
                    {a.entity_id ? ` #${a.entity_id}` : ""}
                    {a.mall ? <p className="text-ink-3">{a.mall}</p> : null}
                  </TD>
                  <TD className="max-w-[380px] font-mono text-[11.5px] break-all text-ink-3">
                    {a.reason ? <p className="mb-0.5 font-sans text-[12.5px] text-ink-2">“{a.reason}”</p> : null}
                    {a.before ? <p>önce: {short(a.before)}</p> : null}
                    {a.after ? <p>sonra: {short(a.after)}</p> : null}
                  </TD>
                  <TD className="font-mono text-[11px] text-ink-3">{a.hash?.slice(0, 10)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
        {pages > 1 ? (
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            {page > 1 ? <LinkButton size="sm" href={`?islem=${action}&sayfa=${page - 1}`}>Önceki</LinkButton> : null}
            {page < pages ? <LinkButton size="sm" href={`?islem=${action}&sayfa=${page + 1}`}>Sonraki</LinkButton> : null}
          </div>
        ) : null}
      </Card>
    </>
  );
}
