import { headers } from "next/headers";
import { requirePermission } from "@/lib/auth/session";
import { getUserMalls } from "@/server/context";
import { getIntegrations } from "@/server/queries/integrations";
import { getPortalUnits } from "@/server/queries/portal";
import { createApiKey, revokeApiKey } from "@/server/actions/api-keys";
import { formatDateTime } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { ApiKeyForm } from "@/components/forms/api-key-form";
import { ApiDocs } from "@/components/domain/api-docs";

export const metadata = { title: "Entegrasyon (API)" };

export default async function TenantIntegration() {
  const user = await requirePermission("api_anahtari.yonet");
  const [malls, units, d] = await Promise.all([getUserMalls(user), getPortalUnits(user), getIntegrations(user, user.mallIds, user.tenantId)]);
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  return (
    <>
      <PageHeader title="Entegrasyon (API)" description="ERP, POS yazılımı veya yazarkasa üreticinizin beyan ve belgeleri otomatik göndermesi için API anahtarı oluşturun. Otomatik gönderim elle girişe gerek bırakmaz." />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="API anahtarlarınız" />
            <TableWrap>
              <Table>
                <THead>
                  <tr>
                    <TH>Ad</TH>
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
                        <p className="font-mono text-[11.5px] text-ink-3">
                          {k.key_prefix}… · {k.mall}
                        </p>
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
          </Card>
          <Card>
            <CardHeader title="API belgeleri" />
            <CardBody>
              <ApiDocs baseUrl={base} sampleUnit={units[0]?.unit_code ?? "F-01"} />
            </CardBody>
          </Card>
        </div>
        <Card className="self-start">
          <CardHeader title="Yeni anahtar" />
          <CardBody>
            <ApiKeyForm action={createApiKey} malls={malls.map((m) => ({ id: m.id, name: m.name }))} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
