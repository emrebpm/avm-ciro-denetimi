import Link from "next/link";
import { Search } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getTenantAssistant, type TenantAssistantData } from "@/server/wizard/tenant";
import { parseTenantTopic, TENANT_TOPICS, type TenantTopic } from "@/domain/wizard/qa";
import { PERIOD_LABELS, periodLabel, type PeriodType } from "@/domain/periods";
import { describePenalty, formatRate, termsOf } from "@/domain/penalty";
import { sortTiers } from "@/domain/rent";
import { DOC_LABEL } from "@/domain/case-flow";
import { formatDate, formatMonth, formatTL } from "@/lib/format";
import { possessive } from "@/lib/tr";
import { cn, param, type SearchParams } from "@/lib/utils";
import { getT } from "@/lib/i18n/server";
import type { TFunc } from "@/lib/i18n";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Callout } from "@/components/ui/callout";
import { buttonClass, LinkButton } from "@/components/ui/button";
import { controlClass } from "@/components/ui/form";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata = { title: "Beyan asistanı" };

type Ctx = { d: TenantAssistantData; t: TFunc; canEnter: boolean; canUpload: boolean; canBulk: boolean; canApi: boolean };

const TOPICS = Object.keys(TENANT_TOPICS) as TenantTopic[];

/**
 * Kiracı beyan asistanı: beyan son günü, düzeltme, geç beyan cezası, kira hesabı, belge talebi, Excel ve API soruları.
 * Cevaplar kiracının kendi sözleşmesinden ve beyanlarından kurallarla hesaplanır; rakamlar yapay zekâ hizmetine gönderilmez.
 */
export default async function TenantAssistantPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("portal.gor");
  const sp = await searchParams;
  const t = await getT();
  const question = (param(sp, "soru") ?? "").trim().slice(0, 200);
  const asked = param(sp, "konu");
  const parsed = question ? parseTenantTopic(question) : null;
  const topic: TenantTopic | null = asked && asked in TENANT_TOPICS ? (asked as TenantTopic) : question ? parsed : "son_gun";
  const d = await getTenantAssistant(user);
  const ctx: Ctx = {
    d,
    t,
    canEnter: can(user.role, "beyan.gir"),
    canUpload: can(user.role, "belge.yukle"),
    canBulk: can(user.role, "beyan.toplu"),
    canApi: can(user.role, "api_anahtari.yonet"),
  };
  const next = d.upcoming[0] ?? d.nextDue;

  return (
    <>
      <PageHeader title="Beyan asistanı" description="Beyan, son gün, ceza, kira hesabı ve belge sorularınızı sözleşmenize ve beyanlarınıza göre yanıtlar." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardBody className="space-y-3">
              <form method="get" action="/portal/asistan" role="search" className="flex flex-wrap items-center gap-2">
                <label htmlFor="asistan-soru" className="sr-only">
                  {t("Sorunuz")}
                </label>
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
                  <input id="asistan-soru" name="soru" defaultValue={question} maxLength={200} placeholder={t("Ör. Geç beyan edersem ne olur?")} className={cn(controlClass, "w-full pl-8")} />
                </div>
                <button type="submit" className={buttonClass("primary", "md")}>
                  {t("Sor")}
                </button>
              </form>
              <nav aria-label={t("Sık sorulanlar")} className="flex flex-wrap gap-1.5">
                {TOPICS.map((k) => (
                  <Link key={k} href={`/portal/asistan?konu=${k}`} aria-current={k === topic ? "true" : undefined} className={buttonClass(k === topic ? "primary" : "secondary", "sm")}>
                    {t(TENANT_TOPICS[k])}
                  </Link>
                ))}
              </nav>
            </CardBody>
          </Card>
          {question && !parsed ? (
            <Callout tone="info" title={t("Sorunuzu bir konuya bağlayamadım")}>
              {t("Yukarıdaki konulardan birini seçin ya da AVM yönetimine Talepler ekranından yazın.")}
            </Callout>
          ) : null}
          {topic ? (
            <Card>
              <CardHeader title={t(TENANT_TOPICS[topic])} description={question && parsed ? `${t("Sorunuz")}: ${question}` : undefined} />
              <CardBody className="space-y-3 text-[13.5px] leading-relaxed">
                <Answer topic={topic} ctx={ctx} />
              </CardBody>
            </Card>
          ) : null}
          <p className="text-[12px] text-ink-3">{t("Cevaplar sözleşmenizden ve verdiğiniz beyanlardan kurallarla hesaplanır; rakamlarınız yapay zekâ hizmetine gönderilmez. Sözleşmede farklı bir hüküm varsa sözleşme geçerlidir.")}</p>
        </div>
        <aside className="space-y-4">
          <Card>
            <CardHeader title="Durumunuz" />
            <dl className="divide-y divide-line text-[13px]">
              <Row label={t("Sıradaki son gün")} value={next ? `${formatDate(next.due)}` : "—"} hint={next ? `${periodLabel(next.type, next.start)} ${t(PERIOD_LABELS[next.type]).toLocaleLowerCase("tr-TR")}` : undefined} />
              <Row label={t("Süresi geçen beyan")} value={String(d.overdue.length)} tone={d.overdue.length ? "critical" : undefined} href={d.overdue.length && ctx.canEnter ? "/portal/beyan" : undefined} />
              <Row label={t("Açık belge talebi")} value={String(d.openRequests.length)} tone={d.openRequests.length ? "warn" : undefined} href={d.openRequests.length ? "/portal/talepler" : undefined} />
              <Row label={t("Bekleyen düzeltme")} value={String(d.corrections.length)} />
              <Row label={t("Son 12 ayda geç beyan")} value={`${d.onTime.late} / ${d.onTime.total}`} tone={d.onTime.late ? "warn" : undefined} />
            </dl>
          </Card>
          <Card>
            <CardHeader title="Hızlı işlemler" />
            <CardBody className="flex flex-col gap-2">
              {ctx.canEnter ? <LinkButton href="/portal/beyan">{t("Beyan gir")}</LinkButton> : null}
              {ctx.canBulk ? <LinkButton href="/portal/excel">{t("Excel ile yükle")}</LinkButton> : null}
              {ctx.canUpload ? <LinkButton href="/portal/belgeler">{t("Belge yükle")}</LinkButton> : null}
              <LinkButton href="/portal/talepler">{t("Talepler")}</LinkButton>
            </CardBody>
          </Card>
        </aside>
      </div>
    </>
  );
}

function Row({ label, value, hint, tone, href }: { label: string; value: string; hint?: string; tone?: "critical" | "warn"; href?: string }) {
  const v = <span className={cn("num font-medium", tone === "critical" && "text-critical", tone === "warn" && "text-warn")}>{value}</span>;
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-2">
      <dt className="text-ink-2">
        {label}
        {hint ? <span className="block text-[12px] text-ink-3">{hint}</span> : null}
      </dt>
      <dd>{href ? <Link href={href} className="hover:underline">{v}</Link> : v}</dd>
    </div>
  );
}

const periodName = (t: TFunc, type: string, start: string) => `${periodLabel(type as PeriodType, start)} ${t(PERIOD_LABELS[type as PeriodType] ?? type).toLocaleLowerCase("tr-TR")}`;

function Answer({ topic, ctx }: { topic: TenantTopic; ctx: Ctx }) {
  const { d, t } = ctx;
  switch (topic) {
    case "son_gun": {
      const open = [...d.overdue.map((o) => ({ ...o, late: true })), ...d.upcoming.slice(0, 8).map((o) => ({ ...o, late: false }))];
      return (
        <>
          <p>{t("Aylık beyan, dönemi izleyen ayın sözleşmenizde yazan gününe kadar verilir. 3 aylık beyan çeyreği izleyen ayın sonuna, yıllık beyan izleyen yılın 30 Nisan'ına kadar (YMM tasdikli) verilir.")}</p>
          {d.units.length ? (
            <TableWrap label={t("Mağazalarınızın aylık son günü")}>
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>AVM</TH>
                    <TH>Aylık beyan son günü</TH>
                  </tr>
                </THead>
                <tbody>
                  {d.units.map((u) => (
                    <TR key={u.unit_id}>
                      <TD>
                        {u.brand} <span className="code">{u.unit_code}</span>
                      </TD>
                      <TD>{u.mall}</TD>
                      <TD>{t("İzleyen ayın {gun}", { gun: possessive(String(u.due_day)) })}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          ) : null}
          {open.length ? (
            <TableWrap label={t("Açık beyanlar")}>
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>Dönem</TH>
                    <TH>Son gün</TH>
                    <TH>Durum</TH>
                  </tr>
                </THead>
                <tbody>
                  {open.map((o) => (
                    <TR key={`${o.unit_id}|${o.type}|${o.start}`}>
                      <TD>
                        {o.brand} <span className="code">{o.unit_code}</span>
                      </TD>
                      <TD>{periodName(t, o.type, o.start)}</TD>
                      <TD className="num">{formatDate(o.due)}</TD>
                      <TD>{o.late ? <Badge tone="critical">{t("Süresi geçti")}</Badge> : <Badge tone="neutral">{t("Bekleniyor")}</Badge>}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          ) : (
            <p className="text-ink-2">{t("Açık beyanınız yok; tüm dönemler zamanında verilmiş.")}</p>
          )}
          {ctx.canEnter && open.length ? <LinkButton href="/portal/beyan" variant="primary">{t("Beyan gir")}</LinkButton> : null}
        </>
      );
    }
    case "duzelt":
      return (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{t("Beyan gir ekranında “Son beyanlarınız” listesinde ilgili dönemi bulun.")}</li>
            <li>{t("“Düzeltme iste” ile doğru tutarları ve gerekçeyi yazın. Ciroyu azaltan düzeltmede dayanak belge (Z raporu, fatura, iade belgesi) ekleyin; belgesiz azaltma onaylanmaz.")}</li>
            <li>{t("AVM yönetimi talebi onaylayınca beyanın yeni sürümü geçerli olur; eski sürüm denetim izi için saklanır.")}</li>
            <li>{t("Kira tahakkuku onaylanmışsa fark ayrı bir düzeltme kaydıyla sonraki faturaya yansır.")}</li>
          </ol>
          {d.corrections.length ? (
            <TableWrap label={t("Bekleyen düzeltme talepleriniz")}>
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>Dönem</TH>
                    <TH>Talep tarihi</TH>
                  </tr>
                </THead>
                <tbody>
                  {d.corrections.map((c) => (
                    <TR key={c.id}>
                      <TD className="code">{c.unit_code}</TD>
                      <TD>{periodName(t, c.period_type, c.period_start)}</TD>
                      <TD className="num">{formatDate(c.requested_at)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          ) : (
            <p className="text-ink-2">{t("Bekleyen düzeltme talebiniz yok.")}</p>
          )}
          {ctx.canEnter ? <LinkButton href="/portal/beyan">{t("Beyanlarıma git")}</LinkButton> : null}
        </>
      );
    case "ceza":
      return (
        <>
          <p>{t("Geç beyan cezası sözleşmenizdeki maddeye göre hesaplanır ve kira tahakkuku onaylanırken kesinleşir. Beyan hiç verilmezse AVM yönetimi yazılı ihtar gönderebilir ve ciroyu belgelerden hesaplayabilir.")}</p>
          <TableWrap label={t("Geç beyan cezası maddeleri")}>
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Sözleşmedeki ceza maddesi</TH>
                </tr>
              </THead>
              <tbody>
                {d.units.map((u) => (
                  <TR key={u.unit_id}>
                    <TD className="whitespace-nowrap">
                      {u.brand} <span className="code">{u.unit_code}</span>
                    </TD>
                    <TD>{describePenalty(termsOf(u))}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <p className="text-ink-2">
            {d.onTime.late
              ? t("Son 12 ayda {late} beyanınız geç verildi ({total} beyan içinde).", { late: d.onTime.late, total: d.onTime.total })
              : t("Son 12 ayda geç verilen beyanınız yok.")}
          </p>
        </>
      );
    case "kira":
      return <RentAnswer ctx={ctx} />;
    case "belge":
      return (
        <>
          <p>{t("Sözleşmenizde belge protokolü varsa günlük Z raporu ve POS gün sonu belgeleri Belgeler ekranından yüklenir; telefonla çekilen fotoğraf da kabul edilir. Denetim sırasında AVM yönetimi belirli bir ay için ek belge isteyebilir.")}</p>
          <p className="text-ink-2">{t("Son 30 günde {z} Z raporu ve {pos} POS gün sonu belgesi yüklediniz.", { z: d.evidence30?.z ?? 0, pos: d.evidence30?.pos ?? 0 })}</p>
          {d.openRequests.length ? (
            <TableWrap label={t("Açık belge talepleri")}>
              <Table>
                <THead>
                  <tr>
                    <TH>Mağaza</TH>
                    <TH>Ay</TH>
                    <TH>İstenen belgeler</TH>
                    <TH>Son gün</TH>
                  </tr>
                </THead>
                <tbody>
                  {d.openRequests.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap">
                        {r.brand} <span className="code">{r.unit_code}</span>
                      </TD>
                      <TD className="whitespace-nowrap">{formatMonth(r.month)}</TD>
                      <TD>{r.items.map((i) => DOC_LABEL.get(i) ?? i).join(", ")}</TD>
                      <TD className="num">{formatDate(r.due_date)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
          ) : (
            <p className="text-ink-2">{t("Açık belge talebi yok.")}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {ctx.canUpload ? <LinkButton href="/portal/belgeler">{t("Belge yükle")}</LinkButton> : null}
            <LinkButton href="/portal/talepler">{t("Talepler")}</LinkButton>
          </div>
        </>
      );
    case "excel":
      return (
        <>
          <ol className="list-decimal space-y-1 pl-5">
            <li>{t("Excel ile yükleme ekranından şablonu indirin.")}</li>
            <li>{t("Her satıra bir mağaza ve dönem yazın: “Dönem türü” (Aylık, 3 aylık, Yıllık) ve “Dönem” sütunlarını doldurun.")}</li>
            <li>{t("Dosyayı yükleyin; hatalı satırlar satır numarasıyla gösterilir, doğru satırlar beyan olarak kaydedilir.")}</li>
          </ol>
          {ctx.canBulk ? <LinkButton href="/portal/excel">{t("Excel ile yükle")}</LinkButton> : <p className="text-ink-2">{t("Toplu yükleme yetkiniz yok; şirketinizin merkez kullanıcısına başvurun.")}</p>}
        </>
      );
    case "api":
      return (
        <>
          <p>{t("Evet. Kasa (ÖKC), POS ya da ERP sisteminiz beyanı ve gün sonu belgelerini API ile gönderebilir. Merkez kullanıcınız Entegrasyon ekranından “beyan:donem” yetkili bir anahtar oluşturur; sistem dönem beyanını POST /api/v1/beyan/donem adresine gönderir.")}</p>
          <p className="text-ink-2">{t("Otomatik gönderilen beyan da elle girilen beyan gibi son gün kuralına tabidir ve düzeltme talebiyle değiştirilir.")}</p>
          {ctx.canApi ? <LinkButton href="/portal/entegrasyon">{t("Entegrasyon (API)")}</LinkButton> : <p className="text-ink-2">{t("Anahtar oluşturmak için şirketinizin merkez kullanıcısına başvurun.")}</p>}
        </>
      );
  }
}

/** Kira hesabı: son tahakkuk dönemi, kademeli oranın adım adım açılımıyla. */
function RentAnswer({ ctx }: { ctx: Ctx }) {
  const { d, t } = ctx;
  const byCode = new Map(d.units.map((u) => [u.unit_code, u]));
  const first = d.rent[0];
  const unit = first ? byCode.get(first.unit_code) : undefined;
  const terms = unit ? d.terms.get(unit.lease_id) : undefined;
  const steps = (() => {
    if (!first || !terms?.tiers?.length) return [];
    try {
      const tiers = sortTiers(terms.tiers);
      return tiers
        .map((tier, i) => {
          const hi = i + 1 < tiers.length ? tiers[i + 1].from : Infinity;
          const part = Math.max(0, Math.min(first.turnover, hi) - tier.from);
          return { from: tier.from, to: hi, rate: tier.rate, part, rent: part * tier.rate };
        })
        .filter((s) => s.part > 0);
    } catch {
      return [];
    }
  })();
  return (
    <>
      <p>{t("Ciro kirası, sözleşmedeki ciro tanımına göre hesaplanan net cironun oranla çarpılmasıyla bulunur. Kademeli sözleşmede her oran yalnız kendi aralığındaki ciroya uygulanır. Ödenecek kira, asgari kira ile ciro kirasından büyük olanıdır. Tutarlar KDV hariçtir.")}</p>
      {first ? (
        <>
          {steps.length ? (
            <div className="rounded-[6px] border border-line bg-surface-2 px-3 py-2.5">
              <p className="font-medium">
                {first.brand} <span className="code">{first.unit_code}</span> · {formatMonth(first.period_start)}
              </p>
              <ul className="mt-1 space-y-0.5 text-[13px]">
                {steps.map((s, i) => (
                  <li key={i} className="num">
                    {Number.isFinite(s.to) ? `${formatTL(s.from)} – ${formatTL(s.to)}` : steps.length > 1 ? t("{from} üzeri", { from: formatTL(s.from) }) : t("Net ciro")}: {formatTL(s.part)} × {formatRate(s.rate)} = {formatTL(s.rent)}
                  </li>
                ))}
                <li className="num">
                  {t("Ciro kirası")} {formatTL(first.turnover_rent)}; {t("asgari kira")} {formatTL(first.min_rent)} → <span className="font-medium">{t("ödenecek kira")} {formatTL(first.payable_rent)}</span>
                </li>
              </ul>
            </div>
          ) : null}
          <TableWrap label={t("Son dönem kira hesabı")}>
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Dönem</TH>
                  <TH className="text-right">Net ciro</TH>
                  <TH className="text-right">Asgari kira</TH>
                  <TH className="text-right">Ciro kirası</TH>
                  <TH className="text-right">Ödenecek kira</TH>
                </tr>
              </THead>
              <tbody>
                {d.rent.map((r) => (
                  <TR key={`${r.unit_code}|${r.period_start}`}>
                    <TD className="whitespace-nowrap">
                      {r.brand} <span className="code">{r.unit_code}</span>
                    </TD>
                    <TD className="whitespace-nowrap">{formatMonth(r.period_start)}</TD>
                    <TD className="num text-right">{formatTL(r.turnover)}</TD>
                    <TD className="num text-right">{formatTL(r.min_rent)}</TD>
                    <TD className="num text-right">{formatTL(r.turnover_rent)}</TD>
                    <TD className="num text-right font-medium">{formatTL(r.payable_rent)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </>
      ) : (
        <p className="text-ink-2">{t("Henüz hesaplanmış kira tahakkuku yok; ilk aylık beyanınızdan sonra burada görünür.")}</p>
      )}
    </>
  );
}
