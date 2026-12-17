import { Download, ShieldCheck, ShieldX } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { ROLE_LABELS, type Role } from "@/lib/auth/rbac";
import { getAuditTrail, verifyAuditChain } from "@/server/queries/admin";
import { formatDateTime, formatNumber } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { PREFIX_LABELS, actionLabel, describeAudit, entityLabel } from "@/domain/audit-labels";

export const metadata = { title: "Denetim izi" };

export default async function AuditTrailPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("denetim_izi.gor");
  const sp = await searchParams;
  const action = param(sp, "islem") ?? "";
  const email = param(sp, "kullanici") ?? "";
  const daysParam = param(sp, "gun") ?? "";
  const days = Number(daysParam) || undefined;
  const askedPage = Number(param(sp, "sayfa") ?? 1);
  const page = Number.isSafeInteger(askedPage) && askedPage >= 1 ? Math.min(askedPage, 1_000_000) : 1;
  const [{ list, total, actions, users }, chain] = await Promise.all([getAuditTrail(user, { action, email: email || undefined, days, page }), verifyAuditChain(user)]);
  const pages = Math.max(1, Math.ceil(total / 50));
  const filterQs = new URLSearchParams({ ...(action ? { islem: action } : {}), ...(email ? { kullanici: email } : {}), ...(days ? { gun: String(days) } : {}) });
  const pageHref = (n: number) => `?${new URLSearchParams({ ...Object.fromEntries(filterQs), sayfa: String(n) }).toString()}`;
  return (
    <>
      <PageHeader
        title="Denetim izi"
        actions={
          <LinkButton href={`/api/denetim-izi${filterQs.size ? `?${filterQs.toString()}` : ""}`} prefetch={false}>
            <Download className="size-4" aria-hidden /> CSV
          </LinkButton>
        }
      />
      {chain.first_broken_id ? (
        <Callout tone="critical" title="Zincir bütünlüğü bozuk" className="mb-4">
          <span className="flex items-center gap-1.5">
            <ShieldX className="size-4" aria-hidden /> #{chain.first_broken_id} numaralı kayıtta hash uyuşmazlığı. Kayıt dışı değişiklik olabilir.
          </span>
        </Callout>
      ) : (
        <Callout tone="good" title="Zincir doğrulandı" className="mb-4">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="size-4" aria-hidden /> {formatNumber(chain.checked)} kaydın tamamı önceki kaydın özetiyle tutarlı.
          </span>
        </Callout>
      )}
      <FilterBar>
        <ParamSelect name="islem" label="İşlem türü" value={action} reset={["sayfa"]} options={[{ value: "", label: "Tümü" }, ...actions.map((a) => ({ value: a.prefix, label: `${PREFIX_LABELS[a.prefix] ?? a.prefix} (${a.n})` }))]} />
        <ParamSelect name="kullanici" label="Kullanıcı" value={email} reset={["sayfa"]} options={[{ value: "", label: "Herkes" }, ...users.map((u) => ({ value: u.email, label: `${u.email} (${u.n})` }))]} />
        <ParamSelect
          name="gun"
          label="Dönem"
          value={daysParam}
          reset={["sayfa"]}
          options={[
            { value: "", label: "Tüm kayıtlar" },
            { value: "1", label: "Son 24 saat" },
            { value: "7", label: "Son 7 gün" },
            { value: "30", label: "Son 30 gün" },
            { value: "90", label: "Son 90 gün" },
          ]}
        />
        <span className="ml-auto text-[12.5px] text-ink-3">
          {formatNumber(total)} kayıt · sayfa {page} / {pages}
        </span>
      </FilterBar>
      <Card>
        <TableWrap label="Denetim izi" sticky>
          <Table>
            <THead>
              <tr>
                <TH>Zaman</TH>
                <TH>Kullanıcı</TH>
                <TH>İşlem</TH>
                <TH>Kayıt</TH>
                <TH>Ayrıntı</TH>
                <TH>Hash</TH>
              </tr>
            </THead>
            <tbody>
              {list.map((a) => (
                <TR key={a.id}>
                  <TD className="whitespace-nowrap">{formatDateTime(a.at)}</TD>
                  <TD className="min-w-[180px]">
                    <span className="text-ink">{a.user_email ?? "Sistem"}</span>
                    <p className="text-[12px] text-ink-3">
                      {a.role ? ROLE_LABELS[a.role as Role] ?? a.role : ""}
                      {a.ip ? ` · ${a.ip}` : ""}
                    </p>
                  </TD>
                  <TD>
                    <span title={a.action}>
                      <Badge tone={a.action.includes("basarisiz") ? "critical" : "neutral"}>{actionLabel(a.action)}</Badge>
                    </span>
                  </TD>
                  <TD className="text-[12.5px] whitespace-nowrap text-ink-2">
                    {entityLabel(a.entity)}
                    {a.entity_id ? ` #${a.entity_id}` : ""}
                    {a.mall ? <p className="text-ink-3">{a.mall}</p> : null}
                  </TD>
                  <TD className="max-w-[420px] text-[12.5px] text-ink-2">
                    {a.reason ? <p className="mb-0.5">“{a.reason}”</p> : null}
                    <Detail before={a.before} after={a.after} />
                  </TD>
                  <TD className="font-mono text-[11px] text-ink-3">{a.hash?.slice(0, 10)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
        {pages > 1 ? (
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            {page > 1 ? <LinkButton size="sm" href={pageHref(page - 1)}>Önceki</LinkButton> : null}
            {page < pages ? <LinkButton size="sm" href={pageHref(page + 1)}>Sonraki</LinkButton> : null}
          </div>
        ) : null}
      </Card>
    </>
  );
}

/** Önce/sonra alanlarının okunur özeti; ham JSON açılır ayrıntıda (denetçi ve BT için). */
function Detail({ before, after }: { before: unknown; after: unknown }) {
  if (before == null && after == null) return <span className="text-ink-3">—</span>;
  const { lines, more } = describeAudit(before, after);
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
        {lines.map((l) => (
          <div key={l.label} className="contents">
            <dt className="text-ink-3">{l.label}</dt>
            <dd className="min-w-0 break-words">
              {l.before != null ? (
                <>
                  <span className="text-ink-3 line-through decoration-ink-3/50">{l.before}</span> → {l.value}
                </>
              ) : (
                l.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      <details className="mt-1 text-[11.5px] text-ink-3">
        <summary className="cursor-pointer select-none hover:text-ink-2">{more ? `+${more} alan · ham kayıt` : "Ham kayıt"}</summary>
        <pre className="mt-1 max-h-48 overflow-auto rounded-[3px] bg-surface-2 p-2 font-mono text-[11px] break-all whitespace-pre-wrap">
          {JSON.stringify({ önce: before ?? undefined, sonra: after ?? undefined }, null, 1)}
        </pre>
      </details>
    </>
  );
}
