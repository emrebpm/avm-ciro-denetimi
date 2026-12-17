import Link from "next/link";
import type { AuthUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getCaseTickets, isUnread } from "@/server/queries/support";
import { getT } from "@/lib/i18n/server";
import { formatDateTime } from "@/lib/format";
import { CATEGORY_INFO } from "@/domain/support";
import { Card, CardHeader } from "@/components/ui/card";
import { SupportStatusBadge, TicketCode, UnreadDot } from "./support";

/** Vaka ekranında: bu vakaya bağlı destek yazışmaları ve yeni yazışma bağlantısı. */
export async function CaseSupportCard({ user, caseId }: { user: AuthUser; caseId: number }) {
  if (!can(user.role, "destek.kullan")) return null;
  const t = await getT();
  const list = await getCaseTickets(user, caseId).catch(() => []);
  const manage = can(user.role, "destek.yonet");
  return (
    <Card>
      <CardHeader
        title="Destek yazışmaları"
        description={list.length ? undefined : t("Bu vakaya bağlı yazışma yok")}
        actions={
          <Link href={`/destek/yeni?vaka=${caseId}`} className="text-[13px] font-medium text-brand-500 hover:underline">
            {t(manage ? "Kiracıyla yazış" : "Denetçiye yaz")}
          </Link>
        }
      />
      {list.length ? (
        <ul>
          {list.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-soft px-4 py-2 text-[13px] last:border-b-0">
              {(manage || r.origin === "kullanici") && isUnread(r, manage ? "destek" : "taraf") ? <UnreadDot /> : null}
              <TicketCode id={r.id} className="text-ink-3" />
              <Link href={`/destek/${r.id}`} className="min-w-0 flex-1 truncate font-medium text-brand-500 hover:underline" title={r.subject}>
                {r.subject}
              </Link>
              <SupportStatusBadge status={r.status} />
              <span className="w-full text-[12px] text-ink-3">
                {[t(CATEGORY_INFO[r.category]?.short ?? r.category), r.tenant ?? r.requester, formatDateTime(r.updated_at)].join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
