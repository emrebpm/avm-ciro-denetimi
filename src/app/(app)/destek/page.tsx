import Link from "next/link";
import { LifeBuoy, Plus, Search } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { getTickets, isUnread, roleLabel, type SupportTab } from "@/server/queries/support";
import { getT } from "@/lib/i18n/server";
import { formatDateTime, formatMonth } from "@/lib/format";
import { cn, param, type SearchParams } from "@/lib/utils";
import { Duration } from "@/components/domain/support-duration";
import { CATEGORIES, CATEGORY_INFO, PRIORITIES, PRIORITY_INFO } from "@/domain/support";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { LinkButton, buttonClass } from "@/components/ui/button";
import { controlClass } from "@/components/ui/form";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { KeyList } from "@/components/lists/list-keys";
import { PriorityLabel, SlaCell, SupportStatusBadge, TicketCode, UnreadDot } from "@/components/domain/support";

export const metadata = { title: "Destek" };

const MANAGE_TABS: SupportTab[] = ["bekleyen", "bana", "bilgi", "acik", "cozulen", "tum"];
const PARTY_TABS: SupportTab[] = ["acik", "kapandi", "tum"];
const TAB_LABEL: Record<SupportTab, string> = {
  bekleyen: "Yanıt bekleyen",
  bana: "Bana atanan",
  bilgi: "Bilgi bekleniyor",
  acik: "Açık",
  cozulen: "Çözülen ve kapanan",
  kapandi: "Kapanan",
  tum: "Tümü",
};

export default async function SupportPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("destek.kullan");
  const sp = await searchParams;
  const t = await getT();
  const { ids } = await getSelectedMallIds(user);
  const tabs = can(user.role, "destek.yonet") ? MANAGE_TABS : PARTY_TABS;
  const rawTab = param(sp, "sekme") as SupportTab | undefined;
  const tab: SupportTab = rawTab && tabs.includes(rawTab) ? rawTab : tabs[0];
  const category = param(sp, "tur") ?? "";
  const priority = param(sp, "oncelik") ?? "";
  const assignee = param(sp, "sorumlu") ?? "";
  const q = (param(sp, "q") ?? "").trim().slice(0, 80);
  const data = await getTickets(user, ids, { tab, category: CATEGORIES.includes(category as never) ? category : undefined, priority: PRIORITIES.includes(priority as never) ? priority : undefined, assignee, q });
  const { list, counts, kpi, access, side, assignees } = data;
  const now = new Date();
  const keep = new URLSearchParams({ ...(category ? { tur: category } : {}), ...(priority ? { oncelik: priority } : {}), ...(assignee ? { sorumlu: assignee } : {}), ...(q ? { q } : {}) });
  const tabHref = (k: SupportTab) => `?${new URLSearchParams({ sekme: k, ...Object.fromEntries(keep) }).toString()}`;
  const filtered = Boolean(category || priority || assignee || q);
  const showRequester = access.manage || access.watch;

  return (
    <>
      <PageHeader
        title="Destek"
        description={
          access.manage
            ? "Kullanıcılardan gelen bulgu ve vaka itirazları, beyan soruları, sistem sorunları ve öneriler. İlk yanıt hedefi önceliğe göre işler."
            : "Denetim ekibiyle doğrudan yazışın: bulgu ve vaka değerlendirmesi, beyan ve kira soruları, sistem sorunları, öneri ve geliştirme istekleri."
        }
        actions={
          <LinkButton href="/destek/yeni" variant="primary">
            <Plus aria-hidden /> {t(access.manage ? "Kiracıyla yazışma başlat" : "Yeni talep")}
          </LinkButton>
        }
      />

      {access.manage ? (
        <StatGrid cols={5} className="mb-5">
          <Stat label="Yanıt bekleyen" value={String(counts.bekleyen)} hint={t("Son sözü talep eden taraf yazdı")} />
          <Stat label="Hedef süresi aşılan" value={String(counts.gecikti)} tone={counts.gecikti ? "alarm" : undefined} hint={t("İlk yanıt verilmedi")} />
          <Stat label="Bana atanan" value={String(counts.bana)} hint={t("Açık talepler")} />
          <Stat label="Bilgi bekleniyor" value={String(counts.bilgi)} hint={t("Talep edenden yanıt bekleniyor")} />
          <Stat
            label="İlk yanıt süresi (medyan)"
            value={kpi?.median_min != null ? <Duration minutes={kpi.median_min} /> : "—"}
            hint={kpi?.rated ? t("Son 30 gün · memnuniyet {r}/5 ({n} değerlendirme)", { r: (kpi.rating ?? 0).toLocaleString("tr-TR", { maximumFractionDigits: 1 }), n: kpi.rated }) : t("Son 30 gün")}
          />
        </StatGrid>
      ) : null}

      <LinkTabs active={tab} items={tabs.map((k) => ({ key: k, label: TAB_LABEL[k], href: tabHref(k), count: k === "tum" ? undefined : counts[k] }))} />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-line px-4 py-2.5">
          <FilterBar className="mb-0">
            <ParamSelect name="tur" label={t("Tür")} value={category} options={[{ value: "", label: t("Tümü") }, ...CATEGORIES.map((c) => ({ value: c, label: t(CATEGORY_INFO[c].short) }))]} />
            {access.manage ? (
              <>
                <ParamSelect name="oncelik" label={t("Öncelik")} value={priority} options={[{ value: "", label: t("Tümü") }, ...[...PRIORITIES].reverse().map((p) => ({ value: p, label: t(PRIORITY_INFO[p].label) }))]} />
                <ParamSelect
                  name="sorumlu"
                  label={t("Sorumlu")}
                  value={assignee}
                  options={[{ value: "", label: t("Herkes") }, { value: "ben", label: t("Ben") }, { value: "yok", label: t("Atanmamış") }, ...assignees.filter((a) => a.id !== user.id).map((a) => ({ value: String(a.id), label: a.name }))]}
                />
              </>
            ) : null}
          </FilterBar>
          <form action="/destek" className="flex items-center gap-2">
            {tab !== tabs[0] ? <input type="hidden" name="sekme" value={tab} /> : null}
            {category ? <input type="hidden" name="tur" value={category} /> : null}
            {priority ? <input type="hidden" name="oncelik" value={priority} /> : null}
            {assignee ? <input type="hidden" name="sorumlu" value={assignee} /> : null}
            <label className="relative">
              <span className="sr-only">{t("Talep ara")}</span>
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
              <input name="q" type="search" defaultValue={q} placeholder={t(showRequester ? "Talep no, konu, kiracı, mağaza" : "Talep no ya da konu")} className={cn(controlClass, "w-60 pl-8 text-[13px]")} />
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              {t("Ara")}
            </button>
          </form>
        </div>

        {list.length === 0 ? (
          <EmptyState title={filtered ? "Bu süzgece uyan talep yok" : tab === "bekleyen" ? "Yanıt bekleyen talep yok" : "Talep yok"} icon={<LifeBuoy aria-hidden />}>
            {filtered ? (
              <Link href={`/destek?sekme=${tab}`} className="text-brand-500 hover:underline">
                {t("Süzgeci temizle")}
              </Link>
            ) : access.manage ? (
              t("Kullanıcılar talep açtıkça burada görünür. Bir kiracıyla konu açmak için vaka ekranındaki “Kiracıyla yazış” bağlantısını ya da yukarıdaki düğmeyi kullanın.")
            ) : (
              <>
                {t("Bir bulguya itiraz etmek, beyan ya da kira hesabını sormak, sistemde yaşadığınız bir sorunu bildirmek ya da öneri iletmek için yeni talep açın. Talebinizi denetim ekibi yanıtlar.")}
                <div className="mt-3">
                  <LinkButton href="/destek/yeni" variant="primary">
                    <Plus aria-hidden /> {t("Yeni talep")}
                  </LinkButton>
                </div>
              </>
            )}
          </EmptyState>
        ) : (
          <KeyList>
            <TableWrap label={t("Destek talepleri")} sortable>
              <Table>
                <THead>
                  <tr>
                    <TH className="w-[96px]">No</TH>
                    <TH>Konu</TH>
                    <TH>Tür</TH>
                    {access.manage ? <TH>Öncelik</TH> : null}
                    <TH>Durum</TH>
                    {access.manage ? <TH>Sorumlu</TH> : null}
                    {access.manage ? <TH className="leading-tight whitespace-normal">İlk yanıt hedefi</TH> : null}
                    <TH>Son hareket</TH>
                  </tr>
                </THead>
                <tbody>
                  {list.map((r) => {
                    const unread = (access.manage || !showRequester || r.requester_id === user.id || access.tenant) && isUnread(r, side);
                    const related = [r.unit_code ? `${r.brand ?? ""} ${r.unit_code}`.trim() : null, r.case_id && !access.tenant ? `${t("Vaka")} #${r.case_id}` : null, r.period_month ? formatMonth(r.period_month) : null].filter(Boolean).join(" · ");
                    const who = [showRequester ? r.tenant ?? r.requester : null, showRequester && r.tenant ? r.requester : null, r.origin === "denetci" ? t("Denetim ekibi başlattı") : null].filter(Boolean).join(" · ");
                    const last = [r.last_party_at, r.last_support_at, r.updated_at].filter(Boolean).sort().at(-1)!;
                    return (
                      <TR key={r.id} data-row className={unread ? "font-medium" : undefined}>
                        <TD data-sort={r.id}>
                          <TicketCode id={r.id} className="text-ink-2" />
                        </TD>
                        <TD className="w-full max-w-0 min-w-[260px]">
                          <div className="flex min-w-0 items-center gap-2">
                            {unread ? <UnreadDot /> : null}
                            <Link href={`/destek/${r.id}`} data-row-link title={r.subject} className="truncate text-brand-500 hover:underline hover:underline-offset-[3px]">
                              {r.subject}
                            </Link>
                            {r.messages > 1 ? (
                              <span className="num shrink-0 text-[12px] font-normal text-ink-3" title={t("{n} mesaj", { n: r.messages })}>
                                ({r.messages})
                              </span>
                            ) : null}
                          </div>
                          {who || related ? (
                            <p className="truncate text-[12px] font-normal text-ink-3" title={[who, related].filter(Boolean).join(" · ")}>
                              {[who, related].filter(Boolean).join(" · ")}
                              {showRequester && !r.tenant ? <span className="text-ink-4"> · {t(roleLabel(r.requester_role))}</span> : null}
                            </p>
                          ) : null}
                        </TD>
                        <TD className="whitespace-nowrap font-normal text-ink-2">{t(CATEGORY_INFO[r.category]?.short ?? r.category)}</TD>
                        {access.manage ? (
                          <TD className="font-normal" data-sort={PRIORITIES.indexOf(r.priority)}>
                            <PriorityLabel priority={r.priority} />
                          </TD>
                        ) : null}
                        <TD className="font-normal">
                          <SupportStatusBadge status={r.status} />
                        </TD>
                        {access.manage ? <TD className="whitespace-nowrap font-normal text-ink-2">{r.assignee ?? <span className="text-ink-4">{t("Atanmamış")}</span>}</TD> : null}
                        {access.manage ? (
                          <TD className="font-normal" data-sort={r.due_at ?? ""}>
                            <SlaCell t={r} now={now} />
                          </TD>
                        ) : null}
                        <TD className="whitespace-nowrap font-normal text-ink-2" data-sort={new Date(last).toISOString()}>
                          {formatDateTime(last)}
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </TableWrap>
          </KeyList>
        )}
      </Card>
      {list.length >= 300 ? <p className="mt-2 text-[12px] text-ink-3">{t("İlk 300 talep gösteriliyor; aramayla daraltın.")}</p> : null}
    </>
  );
}
