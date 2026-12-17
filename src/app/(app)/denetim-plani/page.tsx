import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { defaultPlanYear, getAuditPlan, getPlanStatuses, settingsOf, type SavedPlanItem } from "@/server/queries/audit-plan";
import { approvePlan, reopenPlan, savePlanSettings, startPlanItem, updatePlanItem } from "@/server/actions/audit-plan";
import { PLAN_REASON_LABELS, PLAN_TEST_INFO, PLAN_TESTS, type PlanItemDraft, type PlanReason, type PlanTest } from "@/domain/audit-plan";
import type { Grade, Tone } from "@/domain/scorecard";
import { CASE_STATUS_LABELS, type CaseStatus } from "@/domain/labels";
import { monthStart, todayIstanbul } from "@/lib/dates";
import { formatDate, formatTL, formatTLCompact } from "@/lib/format";
import { cn, param, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/callout";
import { HowCalc } from "@/components/ui/how-calc";
import { FilterBar, ParamSelect } from "@/components/filters/param-select";
import { ActionForm } from "@/components/forms/action-form";
import { GradeBadge, ToneMark } from "@/components/domain/scorecard";

export const metadata = { title: "Denetim planı" };

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

const REASON_TONE: Record<PlanReason, Tone> = {
  kesin: "critical",
  not: "serious",
  risk: "warn",
  orneklem: "neutral",
};

const STATUS_INFO: Record<SavedPlanItem["status"] | "gecikti", { label: string; tone: Tone }> = {
  planlandi: { label: "Planlandı", tone: "neutral" },
  devam: { label: "Sürüyor", tone: "warn" },
  tamamlandi: { label: "Tamamlandı", tone: "good" },
  iptal: { label: "İptal", tone: "neutral" },
  gecikti: { label: "Gecikti", tone: "serious" },
};

type Row = {
  key: string;
  leaseId: number;
  label: string;
  sub: string;
  grade: Grade | null;
  month: number;
  test: PlanTest;
  reason: PlanReason;
  reasonText: string;
  benefit: number;
  cost: number;
  days: number;
  saved?: SavedPlanItem;
};

export default async function AuditPlanPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("plan.gor");
  const sp = await searchParams;
  const { ids } = await getSelectedMallIds(user);
  const malls = (await getUserMalls(user)).filter((m) => ids.includes(m.id));
  const mallParam = Number(param(sp, "avm"));
  const mall = malls.find((m) => m.id === mallParam) ?? malls[0];
  const thisYear = Number(todayIstanbul().slice(0, 4));
  const defYear = defaultPlanYear();
  const yearParam = Number(param(sp, "yil"));
  const year = [thisYear, thisYear + 1].includes(yearParam) ? yearParam : defYear;
  if (!mall) return <EmptyState title="AVM seçilmedi">Üst çubuktan bir AVM seçin.</EmptyState>;

  const [data, statuses] = await Promise.all([getAuditPlan(user, mall.id, year), malls.length > 1 ? getPlanStatuses(user, malls.map((m) => m.id), year) : null]);
  const { plan, saved, draft, leaseById } = data;
  const approved = plan?.status === "onayli" && saved;
  const settings = settingsOf(plan);
  const currentMonth = monthStart(todayIstanbul());

  const rows: Row[] = approved
    ? saved.map((s) => ({
        key: `s${s.id}`,
        leaseId: s.lease_id,
        label: `${s.brand} · ${s.unit_code}`,
        sub: s.category_name,
        grade: s.grade,
        month: Number(s.month.slice(5, 7)),
        test: s.test,
        reason: s.reason as PlanReason,
        reasonText: s.reason_text,
        benefit: s.expected_benefit,
        cost: s.cost,
        days: s.days,
        saved: s,
      }))
    : (draft?.items ?? []).map((i: PlanItemDraft) => {
        const l = leaseById.get(i.leaseId);
        const card = data.cards.list.find((r) => r.lease.lease_id === i.leaseId)?.card;
        return {
          key: `d${i.leaseId}`,
          leaseId: i.leaseId,
          label: l ? `${l.brand} · ${l.unit_code}` : `Sözleşme ${i.leaseId}`,
          sub: l?.category_name ?? "",
          grade: card?.grade ?? null,
          month: i.month,
          test: i.test,
          reason: i.reason,
          reasonText: i.reasonText,
          benefit: i.benefit,
          cost: i.cost,
          days: i.days,
        };
      });

  const monthDays = Array.from({ length: 12 }, (_, m) => rows.filter((r) => r.month === m + 1).reduce((a, r) => a + r.days, 0));
  const monthCount = Array.from({ length: 12 }, (_, m) => rows.filter((r) => r.month === m + 1).length);
  const maxDays = Math.max(1, ...monthDays);
  const totalDays = rows.reduce((a, r) => a + r.days, 0);
  const totalCost = rows.reduce((a, r) => a + r.cost, 0);
  const totalBenefit = rows.reduce((a, r) => a + r.benefit, 0);
  const byReason = (r: PlanReason) => rows.filter((x) => x.reason === r).length;
  const statusOf = (r: Row): keyof typeof STATUS_INFO =>
    r.saved ? (r.saved.status === "planlandi" && `${year}-${String(r.month).padStart(2, "0")}-01` < currentMonth ? "gecikti" : r.saved.status) : "planlandi";
  const done = rows.filter((r) => r.saved?.status === "tamamlandi").length;
  const found = rows.reduce((a, r) => a + (r.saved?.case_rent ?? 0), 0);
  const canEdit = can(user.role, "plan.yonet");
  const canApprove = can(user.role, "plan.onayla");
  const canCase = can(user.role, "vaka.yonet");
  const label = (id: number) => {
    const l = leaseById.get(id);
    return l ? `${l.brand} · ${l.unit_code}` : `Sözleşme ${id}`;
  };

  return (
    <>
      <PageHeader
        title={`Denetim planı ${year}`}
        description="Hangi kiracı, hangi ay, hangi testle denetlenecek: karne riski, kira maruziyeti ve denetçi maliyetine göre. Plan dışında kalanlardan rastgele örneklem alınır; plan kiracılara görünmez."
      />
      {statuses ? (
        <div className="mb-4 flex items-end gap-1 overflow-x-auto overflow-y-hidden border-b border-line" role="tablist" aria-label="AVM">
          {malls.map((m) => {
            const st = statuses.get(m.id);
            const active = m.id === mall.id;
            return (
              <Link
                key={m.id}
                role="tab"
                aria-selected={active}
                href={`/denetim-plani?avm=${m.id}&yil=${year}`}
                className={cn(
                  "-mb-px flex items-center gap-2 border-b-2 px-2.5 py-2 text-[14px] whitespace-nowrap",
                  active ? "border-brand-600 font-semibold text-ink" : "border-transparent text-ink-2 hover:border-line-strong",
                )}
              >
                {m.name}
                <span className={cn("rounded-[3px] px-1.5 text-[11.5px] leading-[18px] font-medium", st?.status === "onayli" ? "bg-good-bg text-good" : "bg-hover text-ink-2")}>
                  {st?.status === "onayli" ? `Onaylı · ${st.items} denetim` : "Taslak"}
                </span>
              </Link>
            );
          })}
          <span className="ml-auto hidden pb-2 text-[12px] text-ink-3 md:block">Her AVM&apos;nin planı ayrı hazırlanır ve onaylanır.</span>
        </div>
      ) : null}
      <FilterBar>
        <ParamSelect
          name="yil"
          label="Yıl"
          value={String(year)}
          options={[thisYear, thisYear + 1].map((y) => ({
            value: String(y),
            label: String(y),
          }))}
        />
        <span className="text-[13px] text-ink-3">
          {approved ? (
            <ToneMark tone="good" label={`Onaylı · ${plan.approved_by_name ?? ""} ${plan.approved_at ? formatDate(plan.approved_at) : ""}`} />
          ) : (
            <ToneMark tone="warn" label="Taslak: karne değiştikçe yeniden hesaplanır" />
          )}
        </span>
      </FilterBar>

      <StatGrid className="mb-4">
        <Stat
          label="Plandaki kiracı"
          value={`${rows.length} / ${approved ? rows.length : (draft?.totals.candidates ?? 0)}`}
          hint={`${byReason("kesin")} kesin işaret · ${byReason("not")} not · ${byReason("risk")} risk · ${byReason("orneklem")} örneklem`}
        />
        <Stat label="Denetçi günü" value={`${totalDays.toLocaleString("tr-TR")} gün`} hint={`Kapasite ${settings.capacityDays.toLocaleString("tr-TR")} gün · maliyet ${formatTLCompact(totalCost)}`} />
        <Stat
          label="Beklenen ek kira"
          value={formatTLCompact(totalBenefit)}
          hint={totalCost > 0 ? `Maliyetin ${(totalBenefit / totalCost).toFixed(1).replace(".", ",")} katı` : undefined}
          explain={
            <HowCalc
              topic="plan_faydasi"
              rows={[
                { label: "Beklenen fayda", value: formatTL(totalBenefit) },
                { label: "Maliyet", value: formatTL(totalCost) },
                {
                  label: "Denetçi günü ücreti",
                  value: formatTL(settings.dayRate),
                },
              ]}
            />
          }
        />
        {approved ? (
          <Stat label="İlerleme" value={`${done} / ${rows.length}`} hint={found > 0 ? `Vakalarda bulunan ek kira ${formatTLCompact(found)}` : "Tamamlanan kalem"} />
        ) : (
          <Stat
            label="Kira maruziyeti kapsamı"
            value={draft && draft.totals.exposureTotal > 0 ? `%${Math.round((draft.totals.exposureCovered / draft.totals.exposureTotal) * 100)}` : "—"}
            hint="Plandaki kiracıların toplam maruziyetteki payı"
          />
        )}
      </StatGrid>

      <Card className="mb-4">
        <CardHeader title="Aylık yük" description="Denetçi günü ve kalem sayısı" />
        <div className="grid grid-cols-6 gap-px bg-line md:grid-cols-12">
          {monthDays.map((d, i) => (
            <div key={i} className="bg-surface px-2 py-2 text-[12px]">
              <div className="flex items-baseline justify-between">
                <span className="font-medium">{MONTHS[i]}</span>
                <span className="num text-ink-3">{monthCount[i] || ""}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-hover">
                <div className="h-full rounded-full bg-ink-2" style={{ width: `${(d / maxDays) * 100}%` }} />
              </div>
              <div className="num mt-1 text-ink-3">{d ? `${d.toLocaleString("tr-TR")} g` : "—"}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mb-4">
        <CardHeader title="Plan kalemleri" description={approved ? "Ay sırasıyla; başlatılan kalem vakaya bağlanır" : "Ay sırasıyla; önce kesin işaret ve kötü not"} />
        {rows.length === 0 ? (
          <EmptyState title="Plana giren kiracı yok">Kapasiteyi ya da örneklem oranını artırın.</EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line md:hidden">
              {rows.map((r) => (
                <li key={r.key} className="px-4 py-2.5 text-[13px]">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <Link href={`/kiraci-karnesi/${r.leaseId}`} className="font-semibold text-brand-500 hover:underline">
                        {r.label}
                      </Link>
                      <span className="block text-[12px] text-ink-3">
                        {MONTHS[r.month - 1]} · {PLAN_TEST_INFO[r.test].label} · {r.days.toLocaleString("tr-TR")} gün
                      </span>
                    </span>
                    {r.grade ? <GradeBadge grade={r.grade} /> : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px]">
                    <ToneMark tone={REASON_TONE[r.reason]} label={PLAN_REASON_LABELS[r.reason]} />
                    <span className="num text-ink-3">Fayda {formatTLCompact(r.benefit)}</span>
                    {r.saved ? <ToneMark tone={STATUS_INFO[statusOf(r)].tone} label={STATUS_INFO[statusOf(r)].label} /> : null}
                  </div>
                  <p className="mt-0.5 text-[12px] text-ink-3">{r.reasonText}</p>
                  {r.saved ? <ItemActions r={r} canCase={canCase} canEdit={canEdit} year={year} /> : null}
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Ay</TH>
                    <TH>Kiracı</TH>
                    <TH>Not</TH>
                    <TH>Test</TH>
                    <TH>Gerekçe</TH>
                    <TH numeric>Beklenen fayda</TH>
                    <TH numeric>Maliyet</TH>
                    {approved ? <TH>Durum</TH> : null}
                  </tr>
                </THead>
                <tbody>
                  {rows.map((r) => (
                    <TR key={r.key}>
                      <TD className="whitespace-nowrap">{MONTHS[r.month - 1]}</TD>
                      <TD>
                        <Link href={`/kiraci-karnesi/${r.leaseId}`} className="font-semibold text-brand-500 hover:underline">
                          {r.label}
                        </Link>
                        <span className="block text-[12px] text-ink-3">{r.sub}</span>
                      </TD>
                      <TD>{r.grade ? <GradeBadge grade={r.grade} /> : "—"}</TD>
                      <TD className="whitespace-nowrap">
                        {PLAN_TEST_INFO[r.test].short}
                        <span className="block text-[12px] text-ink-3">{r.days.toLocaleString("tr-TR")} gün</span>
                      </TD>
                      <TD className="min-w-[220px]">
                        <ToneMark tone={REASON_TONE[r.reason]} label={PLAN_REASON_LABELS[r.reason]} className="text-[12px] font-medium" />
                        <span className="block text-[12px] text-ink-3">{r.reasonText}</span>
                      </TD>
                      <TD numeric>{formatTL(r.benefit)}</TD>
                      <TD numeric>{formatTL(r.cost)}</TD>
                      {approved ? (
                        <TD className="min-w-[150px]">
                          <ToneMark tone={STATUS_INFO[statusOf(r)].tone} label={STATUS_INFO[statusOf(r)].label} />
                          <ItemActions r={r} canCase={canCase} canEdit={canEdit} year={year} />
                        </TD>
                      ) : null}
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </>
        )}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          {!approved && canEdit ? (
            <Card>
              <CardHeader title="Plan parametreleri" />
              <CardBody>
                <ActionForm action={savePlanSettings} submitLabel="Kaydet ve yeniden hesapla" variant="secondary" resetOnSuccess={false}>
                  <input type="hidden" name="mallId" value={mall.id} />
                  <input type="hidden" name="year" value={year} />
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Kapasite (gün/yıl)" htmlFor="capacityDays">
                      <Input id="capacityDays" name="capacityDays" type="number" min={1} step={0.5} defaultValue={settings.capacityDays} required />
                    </Field>
                    <Field label="Gün ücreti (TL)" htmlFor="dayRate">
                      <Input id="dayRate" name="dayRate" type="number" min={0} step={500} defaultValue={settings.dayRate} required />
                    </Field>
                  </div>
                  <Field label="Rastgele örneklem (%)" htmlFor="samplePct" hint="Plan dışı kiracıların bu kadarı masa başı incelemeye alınır">
                    <Input id="samplePct" name="samplePct" type="number" min={0} max={50} step={1} defaultValue={Math.round(settings.sampleRate * 100)} required />
                  </Field>
                  <Field label="Not" htmlFor="note">
                    <Textarea id="note" name="note" rows={2} defaultValue={plan?.note ?? ""} placeholder="ör. Dış denetçi sözleşmesi Mart'ta başlıyor" />
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          {!approved && canApprove && rows.length > 0 ? (
            <Card>
              <CardHeader title="Onay" />
              <CardBody>
                <p className="mb-3 text-[13px] text-ink-2">
                  Onaylanan plan dondurulur: karne değişse de kalemler sabit kalır, denetçi kalemleri başlatıp vakaya bağlar. {rows.length} kiracı, {totalDays.toLocaleString("tr-TR")} gün.
                </p>
                <ActionForm action={approvePlan} submitLabel={`${year} planını onayla`} resetOnSuccess={false}>
                  <input type="hidden" name="mallId" value={mall.id} />
                  <input type="hidden" name="year" value={year} />
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}

          {approved && canApprove ? (
            <Card>
              <CardHeader title="Taslağa döndür" />
              <CardBody>
                <ActionForm action={reopenPlan} submitLabel="Taslağa döndür" variant="secondary">
                  <input type="hidden" name="mallId" value={mall.id} />
                  <input type="hidden" name="year" value={year} />
                  <Field label="Gerekçe" htmlFor="reason" hint="Yalnız hiçbir kalem başlamadıysa">
                    <Input id="reason" name="reason" required minLength={5} />
                  </Field>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
        </div>

        <Card>
          <CardHeader title="Testler" description="Gün ve bulma gücü" />
          <ul className="divide-y divide-line text-[13px]">
            {PLAN_TESTS.map((t) => (
              <li key={t} className="px-4 py-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{PLAN_TEST_INFO[t].label}</span>
                  <span className="num whitespace-nowrap text-[12px] text-ink-3">
                    {PLAN_TEST_INFO[t].days.toLocaleString("tr-TR")} gün · %{Math.round(PLAN_TEST_INFO[t].power * 100)}
                  </span>
                </div>
                <span className="block text-[12px] text-ink-3">{PLAN_TEST_INFO[t].detail}</span>
              </li>
            ))}
          </ul>
        </Card>

        {draft && draft.skipped.length > 0 ? (
          <Card>
            <details>
              <summary className="disclosure px-4 py-3 text-[13px] font-semibold hover:bg-hover-soft">Plan dışı kalanlar ({draft.skipped.length})</summary>
              <ul className="divide-y divide-line border-t border-line text-[13px]">
                {draft.skipped.map((s) => (
                  <li key={s.leaseId} className="px-4 py-1.5">
                    <Link href={`/kiraci-karnesi/${s.leaseId}`} className="text-brand-500 hover:underline">
                      {label(s.leaseId)}
                    </Link>
                    <span className="block text-[12px] text-ink-3">{s.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          </Card>
        ) : null}
      </div>
    </>
  );
}

function ItemActions({ r, canCase, canEdit, year }: { r: Row; canCase: boolean; canEdit: boolean; year: number }) {
  const s = r.saved!;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
      {s.case_id ? (
        <Link href={`/vakalar/${s.case_id}`} className="text-brand-500 hover:underline">
          Vaka #{s.case_id}
        </Link>
      ) : canCase && s.status === "planlandi" ? (
        <form action={startPlanItem}>
          <input type="hidden" name="itemId" value={s.id} />
          <button type="submit" className={buttonClass("secondary", "sm")}>
            Başlat
          </button>
        </form>
      ) : null}
      {s.test === "yerinde_gozlem" ? (
        <Link href={`/saha-testleri/yeni?tur=gozlem&birim=${s.unit_id}`} className="text-brand-500 hover:underline">
          Saha formu
        </Link>
      ) : s.test === "belge_mutabakat" || s.test === "tam_denetim" ? (
        <Link href={`/mutabakat/${s.unit_id}`} className="text-brand-500 hover:underline">
          Mutabakat
        </Link>
      ) : null}
      {canEdit ? (
        <details className="w-full">
          <summary className="disclosure font-medium text-brand-600 hover:underline">Güncelle</summary>
          <ActionForm key={`${s.status}|${s.month}|${s.result_note ?? ""}`} action={updatePlanItem} submitLabel="Kaydet" variant="secondary" resetOnSuccess={false} className="mt-2">
            <input type="hidden" name="itemId" value={s.id} />
            <Select name="status" defaultValue={s.status} aria-label="Durum">
              <option value="planlandi">Planlandı</option>
              <option value="devam">Sürüyor</option>
              <option value="tamamlandi">Tamamlandı</option>
              <option value="iptal">İptal</option>
            </Select>
            <Input name="month" type="month" min={`${year}-01`} max={`${year}-12`} defaultValue={s.month.slice(0, 7)} aria-label="Ay" />
            <Input name="resultNote" defaultValue={s.result_note ?? ""} placeholder="Sonuç notu" aria-label="Sonuç notu" />
          </ActionForm>
        </details>
      ) : null}
      {s.result_note ? <span className="w-full text-ink-3">{s.result_note}</span> : null}
      {s.case_status ? <span className="text-ink-3">Vaka: {CASE_STATUS_LABELS[s.case_status as CaseStatus] ?? s.case_status}</span> : null}
    </div>
  );
}
