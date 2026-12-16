import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getOmnichannelLease } from "@/server/queries/omnichannel";
import {
  openChannelCase,
  saveChannelPolicy,
  saveChannelSale,
} from "@/server/actions/omnichannel";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { formatMonth, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { CHANNEL_INFO, CHANNELS, type Channel } from "@/domain/omnichannel";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { ActionForm } from "@/components/forms/action-form";
import { ToneMark } from "@/components/domain/scorecard";
import {
  CHANNEL_STATUS_LABEL,
  CHANNEL_STATUS_TONE,
} from "@/components/domain/omnichannel";

export const metadata = { title: "Omnikanal satış" };

const SOURCE_LABELS: Record<string, string> = {
  eticaret_api: "E-ticaret altyapısı",
  platform_raporu: "Platform raporu",
  kiraci_dokumu: "Kiracı dökümü",
  denetci: "Denetçi",
};

export default async function OmnichannelLeasePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePermission("omnikanal.gor");
  const id = toId((await params).id);
  if (!id) notFound();
  const data = await getOmnichannelLease(user, id);
  if (!data) notFound();
  const { lease, policy, defaults, explicit, months } = data;
  const used = CHANNELS.filter((c) =>
    months.some((m) => m.rec.lines.some((l) => l.channel === c)),
  );
  const gapMonths = months.filter((m) => m.rec.underDeclared > 0);
  const totalUnder = gapMonths.reduce((a, m) => a + m.rec.underDeclared, 0);
  const totalRent = gapMonths.reduce((a, m) => a + m.rentEffect, 0);
  const totalOver = months.reduce((a, m) => a + m.rec.overDeclared, 0);
  const lastMonth = monthStart(addMonths(todayIstanbul(), -1));

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: "Omnikanal satış", href: "/omnikanal" },
          { label: `${lease.brand} · ${lease.unit_code}` },
        ]}
        title={`${lease.brand} · ${lease.unit_code}`}
        description={`${lease.tenant} · ${lease.mall} · ${lease.category} · Sözleşme ${lease.contract_no}`}
        actions={
          <>
            <Link
              href={`/kiraci-karnesi/${lease.id}`}
              className="text-[13px] font-medium text-brand-500 hover:underline"
            >
              Kiracı karnesi
            </Link>
            {gapMonths.length && can(user.role, "vaka.yonet") ? (
              <form action={openChannelCase}>
                <input type="hidden" name="leaseId" value={lease.id} />
                <button type="submit" className={buttonClass("primary")}>
                  Vaka aç ({gapMonths.length} ay)
                </button>
              </form>
            ) : null}
          </>
        }
      />

      {gapMonths.length ? (
        <p className="mb-4 rounded-[6px] border border-[#ff818266] bg-[#ffebe9] px-4 py-3 text-[13px]">
          <strong>Son 12 ayda {gapMonths.length} ay</strong> sözleşmeye göre
          ciroya dahil olan {formatTL(totalUnder)} kanal satışı beyan dışında
          kaldı. Tahmini ek ciro kirası <strong>{formatTL(totalRent)}</strong>.
          {totalOver > 0
            ? ` Ayrıca ${formatTL(totalOver)} kiracı lehine fazla beyan var.`
            : ""}
        </p>
      ) : totalOver > 0 ? (
        <p className="mb-4 rounded-[6px] border border-[#d4a72c66] bg-[#fff8c5] px-4 py-3 text-[13px]">
          Eksik beyan yok. Sözleşmeye göre ciroya dahil olmayan{" "}
          {formatTL(totalOver)} kanal satışı beyana eklenmiş (kiracı lehine
          fazla beyan); kiracıyla mutabakatta dikkate alınmalı.
        </p>
      ) : null}

      <Card className="mb-4">
        <CardHeader
          title="Aylık ayrıştırma"
          description="Tutarlar net, KDV hariç; işaret sözleşmeye göre beyanın durumunu gösterir"
        />
        {months.length === 0 ? (
          <EmptyState title="Kanal verisi yok">
            Aşağıdaki formla e-ticaret, platform ya da kiracı dökümünden kanal
            satışı ekleyin.
          </EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line md:hidden">
              {[...months].reverse().map((m) => (
                <li key={m.month} className="px-4 py-2.5 text-[13px]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{formatMonth(m.month)}</span>
                    {m.rec.underDeclared > 0 ? (
                      <span className="num font-semibold text-critical">
                        {formatTL(m.rec.underDeclared)} eksik
                      </span>
                    ) : m.rec.overDeclared > 0 ? (
                      <span className="num text-ink-3">
                        {formatTL(m.rec.overDeclared)} fazla
                      </span>
                    ) : (
                      <span className="text-ink-3">uyumlu</span>
                    )}
                  </div>
                  <div className="num text-[12px] text-ink-3">
                    Beyan {formatTL(m.declared)}
                    {m.rentEffect > 0
                      ? ` · ek kira ${formatTL(m.rentEffect)}`
                      : ""}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px]">
                    {m.rec.lines.map((l) => (
                      <ToneMark
                        key={l.channel}
                        tone={CHANNEL_STATUS_TONE[l.status]}
                        label={`${CHANNEL_INFO[l.channel].short} ${formatTL(l.net)}`}
                      />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Ay</TH>
                    <TH numeric>Beyan</TH>
                    {used.map((c) => (
                      <TH key={c} numeric>
                        {CHANNEL_INFO[c].short}
                      </TH>
                    ))}
                    <TH numeric>Eksik beyan</TH>
                    <TH numeric>Ek kira</TH>
                  </tr>
                </THead>
                <tbody>
                  {[...months].reverse().map((m) => (
                    <TR key={m.month}>
                      <TD className="whitespace-nowrap">
                        {formatMonth(m.month)}
                      </TD>
                      <TD numeric>{formatTL(m.declared)}</TD>
                      {used.map((c) => {
                        const l = m.rec.lines.find((x) => x.channel === c);
                        return (
                          <TD key={c} numeric>
                            {l ? (
                              <ToneMark
                                tone={CHANNEL_STATUS_TONE[l.status]}
                                label={
                                  <span
                                    title={`${CHANNEL_STATUS_LABEL[l.status]} · ${SOURCE_LABELS[l.source] ?? l.source} · ${l.orderCount} sipariş`}
                                  >
                                    {formatTL(l.net)}
                                  </span>
                                }
                                className="justify-end"
                              />
                            ) : (
                              <span className="text-ink-3">—</span>
                            )}
                          </TD>
                        );
                      })}
                      <TD
                        numeric
                        className={
                          m.rec.underDeclared > 0
                            ? "font-semibold text-critical"
                            : "text-ink-3"
                        }
                      >
                        {m.rec.underDeclared > 0
                          ? formatTL(m.rec.underDeclared)
                          : m.rec.overDeclared > 0
                            ? `−${formatTL(m.rec.overDeclared)}`
                            : "—"}
                      </TD>
                      <TD numeric>
                        {m.rentEffect > 0
                          ? formatTL(m.rentEffect)
                          : m.rentCredit > 0
                            ? `−${formatTL(m.rentCredit)}`
                            : "—"}
                      </TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          </>
        )}
        <div className="border-t border-line px-4 py-2 text-[12px] text-ink-3">
          ● uyumlu · ■ ciroya dahil ama beyan dışı (ya da izin verilmeyen iade
          düşülmüş) · ◆ ciroya dahil değil ama beyana eklenmiş · ○ ciroya dahil
          değil, bilgi
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Sözleşmedeki kanal tanımı"
            description={
              explicit.size
                ? `${explicit.size} kanal sözleşmede açıkça yazılı`
                : "Tüm kanallar varsayılan kurala göre"
            }
          />
          {can(user.role, "sozlesme.yonet") ? (
            <CardBody>
              <ActionForm
                action={saveChannelPolicy}
                submitLabel="Kanal tanımını kaydet"
                variant="secondary"
                resetOnSuccess={false}
              >
                <input type="hidden" name="leaseId" value={lease.id} />
                <PolicyRows
                  policy={policy}
                  defaults={defaults}
                  explicit={explicit}
                  editable
                />
                <Field
                  label="Dayanak (sözleşme maddesi ya da ek protokol)"
                  htmlFor="reason"
                >
                  <Input
                    id="reason"
                    name="reason"
                    placeholder="ör. Madde 7.2: tıkla-al satışları ciroya dahildir"
                    required
                    minLength={5}
                  />
                </Field>
              </ActionForm>
            </CardBody>
          ) : (
            <CardBody>
              <PolicyRows
                policy={policy}
                defaults={defaults}
                explicit={explicit}
              />
            </CardBody>
          )}
        </Card>

        {can(user.role, "omnikanal.yonet") ? (
          <Card>
            <CardHeader
              title="Kanal satışı ekle"
              description="Aynı ay, kanal ve kaynak için var olan satır güncellenir"
            />
            <CardBody>
              <ActionForm action={saveChannelSale} submitLabel="Kaydet">
                <input type="hidden" name="leaseId" value={lease.id} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Ay" htmlFor="month">
                    <Input
                      id="month"
                      name="month"
                      type="month"
                      defaultValue={lastMonth.slice(0, 7)}
                      required
                    />
                  </Field>
                  <Field label="Kanal" htmlFor="channel">
                    <Select id="channel" name="channel" defaultValue="tikla_al">
                      {CHANNELS.map((c) => (
                        <option key={c} value={c}>
                          {CHANNEL_INFO[c].label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Net tutar (TL, KDV hariç)" htmlFor="net">
                    <Input
                      id="net"
                      name="net"
                      type="number"
                      min={0}
                      step="0.01"
                      required
                    />
                  </Field>
                  <Field label="Sipariş adedi" htmlFor="orderCount">
                    <Input
                      id="orderCount"
                      name="orderCount"
                      type="number"
                      min={0}
                      defaultValue={0}
                    />
                  </Field>
                  <Field
                    label="Kiracının beyanında"
                    htmlFor="inDeclaration"
                    hint="İade kanalında: beyandan düşülmüş mü"
                  >
                    <Select
                      id="inDeclaration"
                      name="inDeclaration"
                      defaultValue="hayir"
                    >
                      <option value="evet">Evet, beyana dahil</option>
                      <option value="hayir">Hayır, beyan dışında</option>
                    </Select>
                  </Field>
                  <Field label="Kaynak" htmlFor="source">
                    <Select
                      id="source"
                      name="source"
                      defaultValue="kiraci_dokumu"
                    >
                      {Object.entries(SOURCE_LABELS).map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Not" htmlFor="note">
                  <Textarea
                    id="note"
                    name="note"
                    placeholder="Dökümün dosya adı, platform hakediş numarası…"
                  />
                </Field>
              </ActionForm>
            </CardBody>
          </Card>
        ) : null}
      </div>
    </>
  );
}

function PolicyRows({
  policy,
  defaults,
  explicit,
  editable = false,
}: {
  policy: Record<Channel, boolean>;
  defaults: Record<Channel, boolean>;
  explicit: Set<Channel>;
  editable?: boolean;
}) {
  return (
    <ul className="divide-y divide-line rounded-[6px] border border-line text-[13px]">
      {CHANNELS.map((c) => (
        <li
          key={c}
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 sm:flex-nowrap"
        >
          <span className="min-w-0 flex-1">
            <span className="font-medium">{CHANNEL_INFO[c].label}</span>
            <span className="block text-[12px] text-ink-3">
              {CHANNEL_INFO[c].hint}
            </span>
          </span>
          {editable ? (
            <Select
              name={`k_${c}`}
              defaultValue={
                explicit.has(c) ? (policy[c] ? "dahil" : "haric") : "varsayilan"
              }
              className="w-52 shrink-0"
              aria-label={CHANNEL_INFO[c].label}
            >
              <option value="varsayilan">
                Varsayılan (
                {CHANNEL_INFO[c].kind === "iade"
                  ? defaults[c]
                    ? "düşülebilir"
                    : "düşülemez"
                  : defaults[c]
                    ? "dahil"
                    : "hariç"}
                )
              </option>
              <option value="dahil">
                {CHANNEL_INFO[c].kind === "iade"
                  ? "Sözleşmede: düşülebilir"
                  : "Sözleşmede: dahil"}
              </option>
              <option value="haric">
                {CHANNEL_INFO[c].kind === "iade"
                  ? "Sözleşmede: düşülemez"
                  : "Sözleşmede: hariç"}
              </option>
            </Select>
          ) : (
            <span className="flex shrink-0 items-center gap-2">
              <Badge tone={policy[c] ? "good" : "neutral"}>
                {CHANNEL_INFO[c].kind === "iade"
                  ? policy[c]
                    ? "Düşülebilir"
                    : "Düşülemez"
                  : policy[c]
                    ? "Dahil"
                    : "Hariç"}
              </Badge>
              <span className="text-[12px] text-ink-3">
                {explicit.has(c) ? "sözleşmede" : "varsayılan"}
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
