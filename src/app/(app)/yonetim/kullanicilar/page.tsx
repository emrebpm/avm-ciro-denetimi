import { requirePermission } from "@/lib/auth/session";
import { ROLE_LABELS, type Role } from "@/lib/auth/rbac";
import { getUserMalls } from "@/server/context";
import { getUsers } from "@/server/queries/admin";
import { setUserActive } from "@/server/actions/admin";
import { formatDateTime } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { CreateUserForm } from "@/components/forms/create-user-form";
import { ResetPasswordButton } from "@/components/forms/reset-password-button";

export const metadata = { title: "Kullanıcılar" };

export default async function UsersPage() {
  const user = await requirePermission("kullanici.yonet");
  const { list, tenants } = await getUsers(user);
  const malls = await getUserMalls(user);
  const mallName = new Map(malls.map((m) => [m.id, m.name]));
  return (
    <>
      <PageHeader title="Kullanıcılar" />
      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <Card>
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>Kullanıcı</TH>
                  <TH>Rol</TH>
                  <TH>Kapsam</TH>
                  <TH>Son giriş</TH>
                  <TH />
                </tr>
              </THead>
              <tbody>
                {list.map((u) => (
                  <TR key={u.id} className={!u.is_active ? "opacity-55" : undefined}>
                    <TD>
                      <span className="font-medium">{u.name}</span>
                      <p className="text-[12px] text-ink-3">
                        {u.email}
                        {u.title ? ` · ${u.title}` : ""}
                      </p>
                    </TD>
                    <TD>
                      <Badge tone={u.role.startsWith("kiraci") || u.role === "dis_denetci" ? "neutral" : "brand"}>{ROLE_LABELS[u.role as Role]}</Badge>
                    </TD>
                    <TD className="text-[12.5px] text-ink-2">{u.tenant ?? (u.mall_ids?.length ? u.mall_ids.map((i) => mallName.get(i) ?? i).join(", ") : "Tüm AVM'ler")}</TD>
                    <TD className="whitespace-nowrap text-ink-2">{formatDateTime(u.last_login_at)}</TD>
                    <TD className="text-right">
                      {u.id !== user.id ? (
                        <div className="flex items-center justify-end gap-1">
                          {u.is_active ? <ResetPasswordButton id={u.id} /> : null}
                          <form action={setUserActive}>
                            <input type="hidden" name="id" value={u.id} />
                            <input type="hidden" name="active" value={u.is_active ? "0" : "1"} />
                            <Button size="sm" variant="ghost">{u.is_active ? "Devre dışı bırak" : "Etkinleştir"}</Button>
                          </form>
                        </div>
                      ) : (
                        <span className="text-[12px] text-ink-3">Siz</span>
                      )}
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Yeni kullanıcı" />
            <CardBody>
              <CreateUserForm tenants={tenants} malls={malls.map((m) => ({ id: m.id, name: m.name }))} />
            </CardBody>
          </Card>
          <Callout title="Güvenlik">
            Ayrıcalıklı rollerde 15 dakika hareketsizlikte oturum kapanır; 5 hatalı denemede hesap 15 dakika kilitlenir. Şifresini unutan kullanıcıya listeden yeni geçici şifre üretebilirsiniz. İki adımlı doğrulama (TOTP) yol haritasında.
          </Callout>
        </div>
      </div>
    </>
  );
}
