import { requireUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { getUserMalls } from "@/server/context";
import { sql } from "drizzle-orm";
import { appDb } from "@/db/client";
import { formatDateTime } from "@/lib/format";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PasswordForm } from "@/components/forms/password-form";

export const metadata = { title: "Hesabım" };

/** Son giriş ve açık oturum sayısı (yalnız oturumdaki kullanıcının kendisi için). */
async function accountInfo(userId: number) {
  const [r] = await appDb.execute<{ last_login_at: string | null; sessions: number }>(
    sql`select u.last_login_at, (select count(*)::int from sessions s where s.user_id = u.id and s.expires_at > now()) as sessions from users u where u.id = ${userId}`,
  );
  return r;
}

export default async function AccountPage() {
  const user = await requireUser();
  const [malls, info] = await Promise.all([getUserMalls(user), accountInfo(user.id)]);
  const rows: [string, string][] = [
    ["Ad soyad", user.name],
    ["E-posta", user.email],
    ["Unvan", user.title ?? "—"],
    ["Rol", ROLE_LABELS[user.role]],
    ["AVM'ler", malls.map((m) => m.name).join(", ")],
    ["Son giriş", formatDateTime(info?.last_login_at ?? null)],
    ["Açık oturum", String(info?.sessions ?? 1)],
  ];
  return (
    <>
      <PageHeader title="Hesabım" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Hesap bilgileri" description="Değişiklik için sistem yöneticinize başvurun" />
          <CardBody>
            <dl className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-[13px]">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Şifre değiştir" description="Size verilen geçici şifreyi ilk girişte değiştirin" />
          <CardBody>
            <PasswordForm />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
