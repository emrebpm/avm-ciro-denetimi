import Link from "next/link";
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
import { DOC_LABEL } from "@/domain/case-flow";
import { UPLOAD_ACCEPT as ACCEPT } from "@/server/services/files";

export const metadata = { title: "Talepler" };

const label = (i: string) => DOC_LABEL.get(i) ?? i;

export default async function RequestsPage() {
  const user = await requirePermission("portal.gor");
  const list = await getTenantRequests(user);
  const canRespond = can(user.role, "talep.yanitla");
  const canSupport = can(user.role, "destek.kullan");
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
                    {r.status === "beklemede" || r.status === "kismen" ? (
                      <Badge tone={r.due_date < today ? "critical" : "warn"}>
                        {r.status === "kismen" ? "Kısmen yanıtlandı · " : ""}
                        {r.due_date < today ? "Süresi geçti" : `Son gün ${formatDate(r.due_date)}`}
                      </Badge>
                    ) : r.status === "kapandi" ? (
                      <Badge>Kapandı</Badge>
                    ) : (
                      <Badge tone="good">Yanıtlandı</Badge>
                    )}
                  </div>
                  <p className="mt-1 text-[12px] text-ink-3">
                    {formatDateTime(r.created_at)}
                    {canSupport ? (
                      <>
                        {" · "}
                        <Link href={`/destek/yeni?talep=${r.id}`} className="font-medium text-brand-500 hover:underline">
                          Denetçiye yaz
                        </Link>
                      </>
                    ) : null}
                  </p>
                  <p className="mt-2 text-[13.5px] text-ink-2">{r.message}</p>
                  <ul className="mt-3 space-y-1 text-[13px]">
                    {r.items.map((i) => {
                      const n = r.item_files?.[i]?.length ?? 0;
                      return (
                        <li key={i} className="flex items-center gap-2">
                          <span aria-hidden className={n ? "text-good" : "text-ink-3"}>
                            {n ? "■" : "□"}
                          </span>
                          <span className={n ? "text-ink" : "text-ink-2"}>{label(i)}</span>
                          <span className="text-[12px] text-ink-3">{n ? `${n} dosya yüklendi` : "bekleniyor"}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <div>
                  {(r.status === "beklemede" || r.status === "kismen") && canRespond ? (
                    <ActionForm action={respondToRequest} submitLabel={r.status === "kismen" ? "Eksik belgeleri gönder" : "Yanıtı gönder"}>
                      <input type="hidden" name="requestId" value={r.id} />
                      <div className="space-y-2.5">
                        {r.items.map((i) => (
                          <label key={i} className="block">
                            <span className="mb-1 block text-[12.5px] font-medium text-ink-2">
                              {label(i)}
                              {r.item_files?.[i]?.length ? <span className="font-normal text-ink-3"> · ek dosya eklenebilir</span> : null}
                            </span>
                            <input type="file" name={`file_${i}`} multiple accept={ACCEPT} className="block w-full" />
                          </label>
                        ))}
                        <label className="block">
                          <span className="mb-1 block text-[12.5px] font-medium text-ink-2">Diğer ekler (isteğe bağlı)</span>
                          <input type="file" name="files" multiple accept={ACCEPT} className="block w-full" />
                        </label>
                      </div>
                      <Textarea name="response" aria-label="Açıklama" placeholder="Açıklamanız (dosya eklemezseniz en az 10 karakter)" />
                      <label className="flex items-start gap-2 text-[12.5px] text-ink-2">
                        <input type="checkbox" name="eksikTeyit" className="mt-0.5 size-3.5 accent-brand-600" />
                        Yüklemediğim belgeleri gönderemiyorum; nedenini açıklamaya yazdım. Talep bu yanıtla kapansın.
                      </label>
                      <p className="text-[12px] text-ink-3">PDF, JPG, PNG, Excel, CSV, XML veya ZIP · dosya başına 5 MB, gönderim başına 20 MB. Eksik kalan belgeleri sonra ekleyebilirsiniz.</p>
                    </ActionForm>
                  ) : null}
                  {r.response_text ? (
                    <div className="mt-3 rounded-[var(--radius-control)] bg-surface-2 p-3 text-[13px]">
                      <p className="mb-1 text-[12px] text-ink-3">Yanıtlarınız · son {formatDateTime(r.responded_at)}</p>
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
