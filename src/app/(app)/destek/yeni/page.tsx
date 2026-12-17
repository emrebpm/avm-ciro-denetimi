import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getNewTicketContext, supportAccess } from "@/server/queries/support";
import { getT } from "@/lib/i18n/server";
import { formatMonth } from "@/lib/format";
import { param, toId, type SearchParams } from "@/lib/utils";
import { CATEGORIES, PRIORITIES, PRIORITY_INFO, type SupportCategory } from "@/domain/support";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Callout } from "@/components/ui/callout";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { NewTicketForm } from "@/components/forms/support-forms";

export const metadata = { title: "Yeni destek talebi" };

export default async function NewTicketPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("destek.kullan");
  const sp = await searchParams;
  const t = await getT();
  const access = supportAccess(user);
  const { ids } = await getSelectedMallIds(user);
  const caseId = toId(param(sp, "vaka"));
  const requestId = toId(param(sp, "talep"));
  const ctx = await getNewTicketContext(user, ids, { caseId, requestId });
  const rawCat = param(sp, "tur") ?? "";
  const category = (CATEGORIES.includes(rawCat as SupportCategory) ? rawCat : requestId || caseId ? "bulgu" : "") as SupportCategory | "";
  const unitParam = toId(param(sp, "magaza"));
  const initialUnit = unitParam && ctx.units.some((u) => u.unit_id === unitParam) ? String(unitParam) : access.tenant && ctx.units.length === 1 ? String(ctx.units[0].unit_id) : "";
  const period = param(sp, "donem") ?? "";
  const initialPeriod = /^\d{4}-\d{2}-01$/.test(period) ? period : "";
  const page = (param(sp, "sayfa") ?? "").slice(0, 300);
  const errorRef = (param(sp, "hata") ?? "").slice(0, 120);
  const mode = access.manage ? "denetci" : "taraf";

  const fixedRef = ctx.requestRef
    ? `${t("Belge talebi")} · ${ctx.requestRef.brand} ${ctx.requestRef.unit_code} · ${formatMonth(ctx.requestRef.month)}`
    : ctx.caseRef
      ? `${t("Vaka")} #${ctx.caseRef.id} · ${ctx.caseRef.brand} ${ctx.caseRef.unit_code} · ${formatMonth(ctx.caseRef.month)}`
      : null;
  const hidden: Record<string, string> = {
    ...(ctx.requestRef ? { requestId: String(ctx.requestRef.id) } : {}),
    ...(ctx.caseRef && !ctx.requestRef ? { caseId: String(ctx.caseRef.id) } : {}),
    ...(errorRef ? { errorRef } : {}),
  };
  const version = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? null;

  return (
    <>
      <PageHeader
        title={mode === "denetci" ? "Kiracıyla yazışma başlat" : "Yeni destek talebi"}
        description={
          mode === "denetci"
            ? "Seçtiğiniz mağazanın kiracısı yazışmayı portalındaki Destek ekranında görür ve yanıtlar. Belge talebi gibi resmî bir istek için vaka ekranındaki belge talebini kullanın."
            : "Talebiniz denetim ekibine iletilir; yanıtı bu ekranda ve e-postayla alırsınız."
        }
        breadcrumbs={[{ label: "Destek", href: "/destek" }, { label: mode === "denetci" ? "Kiracıyla yazışma" : "Yeni talep" }]}
      />
      {errorRef ? (
        <Callout tone="warn" title="Hata kaydı eklenecek" className="mb-4">
          {t("Karşılaştığınız hatanın kodu ({c}) talebe otomatik eklenir; denetim ekibi kayıtlardan inceleyebilir.", { c: errorRef })}
        </Callout>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card className="min-w-0">
          <CardHeader title="Talep bilgileri" />
          <CardBody className="py-4">
            {mode === "denetci" && !ctx.units.length ? (
              <p className="text-[13px] text-ink-3">{t("Seçili AVM'de kiracısı olan mağaza yok.")}</p>
            ) : (
              <NewTicketForm
                mode={mode}
                initialCategory={category}
                units={ctx.units.map(({ unit_id, unit_code, brand, mall }) => ({ unit_id, unit_code, brand, mall }))}
                months={ctx.months}
                fixedRef={fixedRef}
                hidden={hidden}
                initialUnit={initialUnit}
                initialPeriod={initialPeriod}
                page={page}
                version={version}
              />
            )}
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Talep nasıl işler?" />
            <CardBody>
              <ol className="space-y-2 text-[13px] text-ink-2">
                {(mode === "denetci"
                  ? [
                      "Kiracının portal kullanıcıları yazışmayı görür ve e-postayla bilgilendirilir.",
                      "Talep “Bilgi bekleniyor” durumunda açılır; kiracı yanıtlayınca “Yanıt bekleyen” sekmesine düşer.",
                      "Sonucu “Çözüldü” ile bildirin; kiracı onaylayıp kapatır ya da gerekçesiyle yeniden açar.",
                    ]
                  : [
                      "Talep denetim ekibine düşer ve bir sorumluya atanır.",
                      "İlk yanıt önceliğe göre aşağıdaki süre içinde verilir.",
                      "Denetim ekibi gerekirse bilgi ya da belge ister; yanıt geldiğinde e-posta ve Bekleyen işler ile bildirilir.",
                      "Sonuç bildirilince onaylayıp kapatır ya da gerekçesiyle yeniden açarsınız.",
                    ]
                ).map((s, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="num flex size-5 shrink-0 items-center justify-center rounded-[3px] border border-line-strong text-[11.5px] font-semibold text-ink-2">{i + 1}</span>
                    <span>{t(s)}</span>
                  </li>
                ))}
              </ol>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="İlk yanıt hedefi" description="takvim saati" />
            <TableWrap label={t("İlk yanıt hedefi")}>
              <Table>
                <THead>
                  <tr>
                    <TH>Öncelik</TH>
                    <TH>Hedef</TH>
                    <TH>Ne zaman?</TH>
                  </tr>
                </THead>
                <tbody>
                  {[...PRIORITIES].reverse().map((p) => (
                    <TR key={p}>
                      <TD className="font-medium">{t(PRIORITY_INFO[p].label)}</TD>
                      <TD className="whitespace-nowrap">{t(PRIORITY_INFO[p].target)}</TD>
                      <TD className="text-[12px] text-ink-3">
                        {t(
                          p === "acil"
                            ? "Ciro beyanı ya da kira faturası engelleniyor"
                            : p === "yuksek"
                              ? "Süreli iş (beyan son günü, itiraz süresi)"
                              : p === "normal"
                                ? "Çoğu soru ve itiraz"
                                : "Öneri, bilgi",
                        )}
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </Card>
          <p className="px-1 text-[12px] text-ink-3">
            {t(
              access.tenant
                ? "Talebinizi firmanızın portal kullanıcıları ve denetim ekibi görür. Yazışma kayıt altındadır; mesajlar sonradan değiştirilemez."
                : mode === "denetci"
                  ? "Yazışma kayıt altındadır; mesajlar sonradan değiştirilemez. İç notları kiracı görmez."
                  : "Talebinizi siz ve denetim ekibi görürsünüz; AVM yönetimi izleyebilir. Yazışma kayıt altındadır; mesajlar sonradan değiştirilemez.",
            )}
          </p>
        </div>
      </div>
    </>
  );
}
