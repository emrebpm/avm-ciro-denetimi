import Link from "next/link";
import { Download } from "lucide-react";
import { sql } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { one } from "@/server/queries/common";
import { param, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Callout } from "@/components/ui/callout";
import { StatGrid, Stat } from "@/components/ui/stat";
import { LinkButton } from "@/components/ui/button";
import { ImportPanel } from "@/components/forms/import-panel";

export const metadata = { title: "Excel ile toplu aktarım" };

type Totals = { malls: number; units: number; tenants: number; leases: number; declarations: number; months: number; users: number };

export default async function ImportPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("sozlesme.yonet");
  const sp = await searchParams;
  const t = await withScope(user.scope, (tx) =>
    one<Totals>(
      tx,
      sql`select (select count(*)::int from malls) as malls,
                 (select count(*)::int from units) as units,
                 (select count(*)::int from tenants where org_id = ${user.orgId}) as tenants,
                 (select count(*)::int from leases) as leases,
                 (select count(*)::int from declarations where is_current) as declarations,
                 (select count(distinct period_start)::int from declarations where is_current and period_type = 'aylik') as months,
                 (select count(*)::int from users where org_id = ${user.orgId} and is_active and tenant_id is not null and role in ('kiraci_magaza', 'kiraci_merkez')) as users`,
    ),
  );
  const totals = t ?? { malls: 0, units: 0, tenants: 0, leases: 0, declarations: 0, months: 0, users: 0 };
  const fresh = param(sp, "kurulum") === "1";

  return (
    <>
      <PageHeader
        title="Excel ile toplu aktarım"
        description="AVM, mağaza, kiracı, sözleşme ve geçmiş dönem beyanlarını tek Excel dosyasıyla yükleyin. Dosyayı istediğiniz kadar yeniden yükleyebilirsiniz; kayıtlar güncellenir, silinmez."
        actions={
          <LinkButton href="/api/veri-aktarimi/sablon" prefetch={false} variant="primary">
            <Download className="size-4" aria-hidden /> Şablonu indir
          </LinkButton>
        }
      />
      {fresh ? (
        <Callout tone="good" title="Kurulum tamamlandı" className="mb-4">
          Şimdi şablonu indirip mağaza, kiracı ve sözleşme listenizi doldurun. Geçmiş beyanları da eklerseniz analiz ilk günden çalışır.
        </Callout>
      ) : null}
      <StatGrid className="mb-4">
        <Stat label="Mağaza (birim)" value={totals.units.toLocaleString("tr-TR")} hint={`${totals.malls} AVM`} />
        <Stat label="Kiracı" value={totals.tenants.toLocaleString("tr-TR")} />
        <Stat label="Sözleşme" value={totals.leases.toLocaleString("tr-TR")} />
        <Stat label="Dönem beyanı" value={totals.declarations.toLocaleString("tr-TR")} hint={totals.months ? `${totals.months} ayı kapsıyor` : "Henüz beyan yok"} />
      </StatGrid>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Dosya yükle" />
          <CardBody>
            <ImportPanel />
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Adımlar" />
            <CardBody>
              <ol className="list-decimal space-y-2 pl-5 text-[13px] text-ink-2">
                <li>
                  <Link href="/api/veri-aktarimi/sablon" prefetch={false} className="text-brand-500 hover:underline">
                    Şablonu indirin
                  </Link>
                  . Kayıtlı verileriniz dosyada dolu gelir.
                </li>
                <li>Mağazalar, Kiracılar ve Sözleşmeler sayfalarını doldurun. Açıklama sayfası her sütunu anlatır.</li>
                <li>Varsa geçmiş dönem beyanlarını Beyanlar sayfasına ekleyin (en az 12 ay önerilir).</li>
                <li>Dosyayı yükleyin, kontrol sonucunu inceleyin ve içe aktarın.</li>
                <li>
                  Kiracıları beyan portalına davet edin (Kiracılar sayfasındaki e-postalara):{" "}
                  {can(user.role, "kullanici.yonet") ? (
                    <Link href="/yonetim/kullanicilar#kiraci-davetleri" className="text-brand-500 hover:underline">
                      Kiracı davetleri
                    </Link>
                  ) : (
                    <span>sistem yöneticiniz Kullanıcılar ekranından davet eder</span>
                  )}
                  {totals.users ? ` (${totals.users} etkin kiracı kullanıcısı var)` : ""}.
                </li>
              </ol>
            </CardBody>
          </Card>
          <Callout title="Veri gizliliği">
            Bu ortamdaki veriler yalnız kuruluşunuzun kullanıcılarına açıktır. Kiracılar yalnız kendi sözleşme ve beyanlarını görür. Her aktarım denetim izine yazılır.
          </Callout>
        </div>
      </div>
    </>
  );
}
