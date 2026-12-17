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
import { CreateUserForm, UserUnitsForm } from "@/components/forms/create-user-form";
import { ResetPasswordButton } from "@/components/forms/reset-password-button";
import { isDemoMode } from "@/lib/demo";
import { DemoLockNote } from "@/components/ui/demo-lock-note";
import { idleMinutes } from "@/lib/auth/session";
import { Tx } from "@/components/ui/tx";
import { withScope } from "@/db/scoped";
import { channelReady } from "@/server/notify/channels";
import { inviteCandidates } from "@/server/services/tenant-invites";
import { TenantInvitePanel } from "@/components/forms/tenant-invite-panel";
import { getT } from "@/lib/i18n/server";

export const metadata = { title: "Kullanıcılar" };

export default async function UsersPage() {
  const user = await requirePermission("kullanici.yonet");
  const { list, tenants, units } = await getUsers(user);
  const malls = await getUserMalls(user);
  const mallName = new Map(malls.map((m) => [m.id, m.name]));
  // Demoda hesaplar bütün ziyaretçilerde ortak: kullanıcı açma, kapatma, şifre ve mağaza ataması kapalı.
  const locked = isDemoMode();
  const t = await getT();
  const candidates = await withScope(user.scope, (tx) => inviteCandidates(tx, { orgId: user.orgId, mallIds: user.mallIds }));
  const formatDay = (d: Date | string) => new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" }).format(new Date(d));
  return (
    <>
      <PageHeader title="Kullanıcılar" />
      <div className="grid gap-4 2xl:grid-cols-[1fr_360px]">
        <Card>
          <TableWrap label="Kullanıcılar" sortable>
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
                      {u.is_active && u.invite_expires ? (
                        <Badge tone="neutral" className="ml-2" title={t("Davet bağlantısı {d} tarihine kadar geçerli", { d: formatDay(u.invite_expires) })}>
                          {t("Davet bekliyor")}
                        </Badge>
                      ) : u.is_active && u.must_change_password ? (
                        <Badge tone="warn" className="ml-2">
                          {t("İlk girişte şifre belirleyecek")}
                        </Badge>
                      ) : null}
                      <p className="text-[12px] text-ink-3">
                        {u.email}
                        {u.title ? ` · ${u.title}` : ""}
                      </p>
                    </TD>
                    <TD>
                      <Badge tone={u.role.startsWith("kiraci") || u.role === "dis_denetci" ? "neutral" : "brand"}>{ROLE_LABELS[u.role as Role]}</Badge>
                    </TD>
                    <TD className="min-w-[200px] text-[12.5px] text-ink-2">
                      {u.tenant ?? (u.mall_ids?.length ? u.mall_ids.map((i) => mallName.get(i) ?? i).join(", ") : "Tüm AVM'ler")}
                      {!locked && u.role === "kiraci_magaza" && u.tenant_id ? <UserUnitsForm id={u.id} units={units.filter((x) => x.tenant_id === u.tenant_id)} selected={u.unit_ids ?? []} /> : null}
                    </TD>
                    <TD className="whitespace-nowrap text-ink-2">{formatDateTime(u.last_login_at)}</TD>
                    <TD className="whitespace-nowrap text-right">
                      {locked ? null : u.id !== user.id ? (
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
        {/* 1366 px ve altında form tablonun üstünde, güvenlik notuyla yan yana; tablo tam genişlikte kalır. */}
        <div className="order-first grid content-start gap-4 md:grid-cols-2 2xl:order-none 2xl:grid-cols-1">
          <Card>
            <CardHeader title="Yeni kullanıcı" />
            <CardBody>
              {locked ? <DemoLockNote /> : <CreateUserForm tenants={tenants} units={units} malls={malls.map((m) => ({ id: m.id, name: m.name }))} />}
            </CardBody>
          </Card>
          <Callout title="Güvenlik">
            <Tx vars={{ dk: idleMinutes("denetci") }}>
              {"Ayrıcalıklı rollerde {dk} dakika hareketsizlikte oturum kapanır; 5 hatalı denemede hesap 15 dakika kilitlenir. Şifresini unutan kullanıcıya listeden yeni geçici şifre üretebilirsiniz; kullanıcı ilk girişte kendi şifresini belirler. İki adımlı doğrulama (TOTP) yol haritasında."}
            </Tx>
          </Callout>
        </div>
        {/* 1366 px ve altında yeni kullanıcı formunun altında; geniş ekranda en üstte tam genişlik. */}
        <Card id="kiraci-davetleri" className="order-first 2xl:col-span-2">
          <CardHeader
            title="Kiracı davetleri"
            description={t("Excel'deki kiracı e-postalarına toplu davet; kiracı ilk girişte kendi şifresini belirler")}
          />
          <CardBody>
            <TenantInvitePanel rows={candidates.map(({ tenantId, name, email, malls, units, status, inviteExpires }) => ({ tenantId, name, email, malls, units, status, inviteExpires }))} canEmail={channelReady.eposta()} locked={locked} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
