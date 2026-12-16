import { Inbox } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getTenantRequests } from "@/server/queries/portal";
import { respondToRequest } from "@/server/actions/portal";
import { formatDate, formatDateTime, formatMonth } from "@/lib/format";
import { todayIstanbul } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/callout";
import { ActionForm } from "@/components/forms/action-form";

export const metadata = { title: "Talepler" };

const ITEM_LABELS: Record<string, string> = {
  z_raporlari: "Günlük Z raporları",
  pos_ekstresi: "Banka POS ekstreleri",
  mali_hafiza: "ÖKC mali hafıza raporu",
  kdv_beyannamesi: "KDV beyannamesi",
  e_arsiv: "e-Arşiv / e-Fatura özeti",
};

export default async function RequestsPage() {
  const user = await requirePermission("portal.gor");
  const list = await getTenantRequests(user);
  const canRespond = can(user.role, "talep.yanitla");
  const today = todayIstanbul();
  return (
    <>
      <PageHeader title="Talepler" />
      {list.length === 0 ? (
        <Card>
          <EmptyState title="Talep yok" icon={<Inbox className="size-6" aria-hidden />}>
            AVM yönetiminden size iletilmiş bir belge talebi bulunmuyor.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-4">
          {list.map((r) => (
            <Card key={r.id}>
              <div className="grid gap-4 px-5 py-4 lg:grid-cols-[1fr_1fr]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {r.brand} {r.unit_code} · {formatMonth(r.month)}
                    </span>
                    {r.status === "beklemede" ? (
                      <Badge tone={r.due_date < today ? "critical" : "warn"}>{r.due_date < today ? "Süresi geçti" : `Son gün ${formatDate(r.due_date)}`}</Badge>
                    ) : (
                      <Badge tone="good">Yanıtlandı</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-[12px] text-ink-3">{formatDateTime(r.created_at)}</p>
                  <p className="mt-2 text-[13.5px] text-ink-2">{r.message}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {r.items.map((i) => (
                      <Badge key={i}>{ITEM_LABELS[i] ?? i}</Badge>
                    ))}
                  </div>
                </div>
                <div>
                  {r.status === "beklemede" && canRespond ? (
                    <ActionForm action={respondToRequest} submitLabel="Yanıtı gönder">
                      <input type="hidden" name="requestId" value={r.id} />
                      <Textarea name="response" required minLength={10} aria-label="Yanıt" placeholder="Açıklamanız ve eklediğiniz belgeler" />
                      <label className="block text-[12px] text-ink-3">
                        <input type="file" name="files" multiple accept=".pdf,.jpg,.jpeg,.png" className="block text-[12.5px]" aria-label="Ekler" />
                        PDF, JPG veya PNG; dosya başına en çok 5 MB, en çok 10 dosya
                      </label>
                    </ActionForm>
                  ) : r.response_text ? (
                    <div className="rounded-[var(--radius-control)] bg-surface-2 p-3 text-[13px]">
                      <p className="mb-1 text-[12px] text-ink-3">Yanıtınız · {formatDateTime(r.responded_at)}</p>
                      <p className="whitespace-pre-line text-ink-2">{r.response_text}</p>
                    </div>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
