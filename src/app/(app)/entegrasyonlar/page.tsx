import { headers } from "next/headers";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { getIntegrations } from "@/server/queries/integrations";
import { createApiKey, revokeApiKey } from "@/server/actions/api-keys";
import { simulateDevice } from "@/server/actions/integrations";
import { formatDateTime } from "@/lib/format";
import { addDays, todayIstanbul } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/callout";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { ActionForm } from "@/components/forms/action-form";
import { ApiKeyForm } from "@/components/forms/api-key-form";
import { ApiDocs } from "@/components/domain/api-docs";

export const metadata = { title: "Entegrasyonlar" };

const SOURCE_LABELS: Record<string, string> = { excel: "Excel", api_okc: "API · ÖKC", api_pos: "API · POS/ERP", belge_yukleme: "Belge yükleme" };

export default async function IntegrationsPage() {
  const user = await requirePermission("entegrasyon.yonet");
  const { ids } = await getSelectedMallIds(user);
  const malls = (await getUserMalls(user)).filter((m) => ids.includes(m.id));
  const d = await getIntegrations(user, ids);
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;

  return (
    <>
      <PageHeader
        title="Entegrasyonlar"
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="API anahtarları" />
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Ad</TH>
                    <TH>Kiracı</TH>
                    <TH>Yetkiler</TH>
                    <TH>Son kullanım</TH>
                    <TH />
                  </tr>
                </THead>
                <tbody>
                  {d.keys.map((k) => (
                    <TR key={k.id} className={k.revoked_at ? "opacity-55" : undefined}>
                      <TD>
                        <span className="font-medium">{k.name}</span>
                        <p className="font-mono text-[11.5px] text-ink-3">{k.key_prefix}…</p>
                      </TD>
                      <TD className="text-ink-2">
                        {k.tenant}
                        <p className="text-[12px] text-ink-3">{k.mall}</p>
                      </TD>
                      <TD>
                        <div className="flex flex-wrap gap-1">
                          {k.scopes.map((s) => (
                            <Badge key={s}>{s}</Badge>
                          ))}
                        </div>
                      </TD>
                      <TD className="text-ink-2">{k.revoked_at ? `İptal: ${formatDateTime(k.revoked_at)}` : formatDateTime(k.last_used_at)}</TD>
                      <TD className="text-right">
                        {!k.revoked_at ? (
                          <form action={revokeApiKey}>
                            <input type="hidden" name="id" value={k.id} />
                            <Button size="sm" variant="ghost">İptal et</Button>
                          </form>
                        ) : null}
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            {d.keys.length === 0 ? (
              <EmptyState title="Henüz API anahtarı yok">
                Kiracının ERP&apos;si, yazarkasası ya da POS sağlayıcısı beyan ve Z raporunu otomatik göndersin diye sağdaki formla kiracıya özel bir anahtar
                oluşturun. Anahtar yalnız bir kez gösterilir; kiracının sistem yöneticisine güvenli kanaldan iletin.
              </EmptyState>
            ) : null}
          </Card>
          <Card>
            <CardHeader title="Ham kayıt günlüğü" description="Son 25 alım" />
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Zaman</TH>
                    <TH>Kaynak</TH>
                    <TH>Kiracı</TH>
                    <TH>Özet</TH>
                    <TH>Özet (hash)</TH>
                  </tr>
                </THead>
                <tbody>
                  {d.raw.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap">{formatDateTime(r.received_at)}</TD>
                      <TD>
                        <Badge tone={r.source.startsWith("api") ? "brand" : "neutral"}>{SOURCE_LABELS[r.source] ?? r.source}</Badge>
                      </TD>
                      <TD className="max-w-[200px] truncate text-ink-2">{r.tenant}</TD>
                      <TD className="text-[12.5px] text-ink-2">{r.summary ?? "—"}</TD>
                      <TD className="font-mono text-[11.5px] text-ink-3">{r.payload_hash.slice(0, 12)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            {d.raw.length === 0 ? <EmptyState title="Henüz alım yok">API ya da cihazdan gelen her kayıt burada özetiyle ve SHA-256 özetiyle listelenir.</EmptyState> : null}
          </Card>
          <Card>
            <CardHeader title="API belgeleri" />
            <CardBody>
              <ApiDocs baseUrl={base} />
            </CardBody>
          </Card>
        </div>
        <div className="space-y-4">
          {process.env.DEMO_MODE === "true" ? (
          <Card>
            <CardHeader title="Cihaz simülatörü" description="Yalnız demo ortamında" />
            <CardBody>
              <ActionForm action={simulateDevice} submitLabel="Gönder" resetOnSuccess={false}>
                <Field label="Cihaz" htmlFor="dev">
                  <Select id="dev" name="deviceId">
                    {d.devices.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.brand} {x.unit_code} · {x.kind === "okc" ? `ÖKC ${x.serial_no}` : `POS ${x.terminal_id}`}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="İş günü" htmlFor="dt" hint="Aynı cihaz ve gün ikinci kez gönderilirse 409 (tekrar) hatası döner">
                  <Input id="dt" name="date" type="date" defaultValue={addDays(todayIstanbul(), -1)} />
                </Field>
              </ActionForm>
            </CardBody>
          </Card>
          ) : null}
          <Card>
            <CardHeader title="Yeni API anahtarı" />
            <CardBody>
              <ApiKeyForm action={createApiKey} malls={malls.map((m) => ({ id: m.id, name: m.name }))} tenants={d.tenants} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
