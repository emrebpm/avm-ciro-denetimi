import Link from "next/link";
import type { AuthUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import type { PortfolioFacts } from "@/domain/wizard/facts";
import { auditProgram, decisionFor, documentsFor, explainSignal, flaggedStores, interviewQuestions } from "@/domain/wizard/narrative";
import { GRADE_LABEL } from "@/domain/scorecard";
import { getStoreDossier } from "@/server/wizard/facts";
import { storeNarration, generatedText } from "@/server/wizard/package";
import { openCase } from "@/server/actions/cases";
import { formatDate, formatMonth, formatPercent } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge, CertaintyBadge } from "@/components/ui/badge";
import { Callout, EmptyState } from "@/components/ui/callout";
import { HeaderLinks } from "@/components/ui/page-header";
import { GradeBadge } from "@/components/domain/scorecard";
import { PendingButton } from "@/components/wizard/pending-button";
import { LinkButton } from "@/components/ui/button";
import { DownloadLink, DraftButton, stepHref, tl } from "./ortak";

/** Mağaza seçici (GET formu): önce işaretli mağazalar. */
async function StorePicker({ f, leaseId }: { f: PortfolioFacts; leaseId: number | null }) {
  const t = await getT();
  const flagged = flaggedStores(f);
  const flaggedIds = new Set(flagged.map((s) => s.leaseId));
  const rest = f.stores.filter((s) => !flaggedIds.has(s.leaseId)).sort((a, b) => a.brand.localeCompare(b.brand, "tr"));
  return (
    <form action="/sihirbaz" className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="adim" value="derin" />
      <label htmlFor="sihirbaz-magaza" className="text-[13px] font-medium text-ink-2">
        {t("Mağaza")}
      </label>
      <select id="sihirbaz-magaza" name="sozlesme" defaultValue={leaseId ?? ""} className="h-[var(--control-h)] max-w-full min-w-72 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2 text-[14px] text-ink">
        <option value="">{t("Mağaza seçin")}</option>
        <optgroup label={t("İşaretli ({n})", { n: flagged.length })}>
          {flagged.map((s) => (
            <option key={s.leaseId} value={s.leaseId}>
              {s.brand} · {s.unit} · {s.mall} ({s.grade})
            </option>
          ))}
        </optgroup>
        <optgroup label={t("Diğer mağazalar")}>
          {rest.map((s) => (
            <option key={s.leaseId} value={s.leaseId}>
              {s.brand} · {s.unit} · {s.mall}
            </option>
          ))}
        </optgroup>
      </select>
      <button type="submit" className="h-[var(--control-h)] rounded-[var(--radius-control)] border border-line-strong bg-surface-2 px-3 text-[14px] font-medium hover:bg-hover">
        {t("İncele")}
      </button>
    </form>
  );
}

/** Derin denetim: mağaza dosyası, ciro köprüsü, denetim programı, karar. */
export async function DerinStep({ user, f, leaseId, canDraft }: { user: AuthUser; f: PortfolioFacts; leaseId: number | null; canDraft: boolean }) {
  const t = await getT();
  const d = leaseId ? await getStoreDossier(user, leaseId) : null;
  if (!d) {
    const top = flaggedStores(f).slice(0, 8);
    return (
      <div className="space-y-4">
        <StorePicker f={f} leaseId={null} />
        <Card>
          <CardHeader title="İncelenmesi önerilen mağazalar" />
          {top.length ? (
            <ul className="divide-y divide-line">
              {top.map((s) => (
                <li key={s.leaseId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <GradeBadge grade={s.grade} />
                  <Link href={stepHref("derin", { sozlesme: s.leaseId })} className="font-medium text-brand-500 hover:underline">
                    {s.brand} · <span className="code">{s.unit}</span>
                  </Link>
                  <span className="text-[12.5px] text-ink-3">{s.mall}</span>
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-2">{s.signals[0] ? `${s.signals[0].code} ${s.signals[0].title}` : s.reason}</span>
                  <span className="num text-[13px]">{s.rentEffect > 0 ? tl(s.rentEffect) : ""}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="İşaretli mağaza yok" />
          )}
        </Card>
      </div>
    );
  }
  const s = d.line;
  const narration = await storeNarration(user, d);
  const dec = decisionFor(s);
  const program = auditProgram(s);
  const questions = interviewQuestions(s);
  const docs = documentsFor(s);
  const penalty = d.lateDetail.reduce((a, l) => a + l.penalty, 0);
  const caseMonth = (s.signals[0]?.lastPeriod ?? f.month).slice(0, 7) + "-01";
  return (
    <div className="space-y-4">
      <StorePicker f={f} leaseId={s.leaseId} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <GradeBadge grade={s.grade} size="lg" />
          <div>
            <h2 className="text-[17px] font-semibold text-ink">
              {s.brand} · <span className="code">{s.unit}</span>
            </h2>
            <p className="text-[12.5px] text-ink-3">
              {s.tenant} · {s.mall} · {s.categoryName} · {s.netM2.toLocaleString("tr-TR")} m² · {t("sözleşme")} <span className="code">{d.contractNo}</span>
            </p>
          </div>
        </div>
        <HeaderLinks
          links={[
            { href: `/kiraci-karnesi/${s.leaseId}`, label: "Kiracı karnesi" },
            { href: `/magazalar/${s.unitId}`, label: "Mağaza analizi" },
            { href: `/mutabakat/${s.unitId}`, label: "Mutabakat" },
            d.openCase ? { href: `/vakalar/${d.openCase.id}`, label: "Açık vaka" } : null,
          ]}
        />
      </div>

      <Callout tone={dec.tone === "good" ? "good" : dec.tone === "warn" ? "warn" : "critical"} title={`${t("Karar önerisi")}: ${t(dec.label)}`}>
        <div className="space-y-1.5">
          {narration.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          <p className="text-[12px] text-ink-3">{t(generatedText(narration))}.</p>
        </div>
      </Callout>

      <StatGrid cols={5}>
        <Stat label="Karne puanı" value={`${s.score}`} hint={t(GRADE_LABEL[s.grade])} />
        <Stat label="Uyum riski" value={`${Math.round(s.risk)} / 100`} hint={s.certain ? t("Kesin bulgu var") : undefined} tone={s.certain ? "alarm" : undefined} />
        <Stat label="Ciro (12 ay)" value={tl(s.turnover12)} delta={s.yoy12} deltaLabel="geçen yıla göre" />
        <Stat label="Kira / ciro" value={formatPercent(s.ocr)} hint={d.benchmark.ocr != null ? t("Kategori {p}", { p: formatPercent(d.benchmark.ocr) }) : undefined} />
        <Stat label="Tahmini kira etkisi" value={s.rentEffect > 0 ? tl(s.rentEffect) : "—"} hint={s.turnoverEffect > 0 ? t("Eksik beyan {v}", { v: tl(s.turnoverEffect) }) : undefined} />
      </StatGrid>

      {s.signals.length ? (
        <Card>
          <CardHeader title="Kontrol işaretleri" description="Sade dille ne bulundu ve neden önemli" />
          <TableWrap label="Kontrol işaretleri">
            <Table>
              <THead>
                <tr>
                  <TH>Kod</TH>
                  <TH>Kontrol</TH>
                  <TH>Kesinlik</TH>
                  <TH numeric>Ay</TH>
                  <TH numeric>Kira etkisi</TH>
                  <TH>Açıklama</TH>
                </tr>
              </THead>
              <tbody>
                {s.signals.map((g) => (
                  <TR key={g.code}>
                    <TD className="code whitespace-nowrap">{g.href ? <Link href={g.href} className="text-brand-500 hover:underline">{g.code}</Link> : g.code}</TD>
                    <TD className="max-w-56 min-w-36 font-medium">{g.title}</TD>
                    <TD>
                      <CertaintyBadge certainty={g.certainty} />
                    </TD>
                    <TD numeric>{g.months}</TD>
                    <TD numeric>{g.rentEffect > 0 ? tl(g.rentEffect) : "—"}</TD>
                    <TD className="w-1/2 min-w-64 text-[12.5px] leading-snug text-ink-2">{explainSignal(g)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Card>
      ) : null}

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">

        <Card>
          <CardHeader title="Ciro köprüsü" description="Beyan → Z raporu → yeniden hesap" actions={<LinkButton href={`/mutabakat/${s.unitId}`} size="sm" arrow>{t("Mutabakat")}</LinkButton>} />
          {d.bridge && d.bridge.months.length ? (
            <>
              <TableWrap label="Ciro köprüsü">
                <Table>
                  <THead>
                    <tr>
                      <TH>Ay</TH>
                      <TH numeric>Beyan</TH>
                      <TH numeric>Z net</TH>
                      <TH numeric>Z kapsamı</TH>
                      <TH numeric>Yeniden hesap</TH>
                      <TH numeric>Fark</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {d.bridge.months.map((m) => (
                      <TR key={m.month}>
                        <TD className="whitespace-nowrap">{formatMonth(m.month, true)}</TD>
                        <TD numeric>{m.declared == null ? "—" : tl(m.declared)}</TD>
                        <TD numeric>{m.zNet == null ? "—" : tl(m.zNet)}</TD>
                        <TD numeric>{formatPercent(m.zCoverage, 0)}</TD>
                        <TD numeric>{m.recalculated == null ? "—" : tl(m.recalculated)}</TD>
                        <TD numeric className={m.gap != null && m.gap > 0.5 ? "font-semibold text-critical" : undefined}>
                          {m.gap == null || Math.abs(m.gap) < 1 ? "—" : tl(m.gap)}
                        </TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
              <CardBody className="border-t border-line text-[13px] text-ink-2">
                {t("Toplam beyan {a}, denetlenmiş ciro {b}, fark {c}; ek ciro kirası {d}.", { a: tl(d.bridge.declared), b: tl(d.bridge.audited), c: tl(d.bridge.gap), d: tl(d.bridge.additionalRent) })}
              </CardBody>
            </>
          ) : (
            <EmptyState title="Belge verisi yok">{t("Bu mağaza için Z raporu ya da POS kaydı yok; köprü belge talebinden sonra kurulur.")}</EmptyState>
          )}
        </Card>
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-1 2xl:content-start">
          <Card>
            <CardHeader title="Sözleşme" />
            <CardBody>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                <dt className="text-ink-3">{t("Süre")}</dt>
                <dd>
                  {formatDate(d.startDate)} – {formatDate(d.endDate)}
                </dd>
                <dt className="text-ink-3">{t("Asgari kira")}</dt>
                <dd className="num">{tl(d.minRent)} / {t("ay")}</dd>
                <dt className="text-ink-3">{t("Ciro kirası")}</dt>
                <dd>{d.tiers.length ? d.tiers.map((x) => `${x.from > 0 ? `${tl(x.from)} üstü ` : ""}%${(x.rate * 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`).join("; ") : "—"}</dd>
                <dt className="text-ink-3">{t("Geç beyan cezası")}</dt>
                <dd>{d.penaltyText}</dd>
                <dt className="text-ink-3">{t("Belge protokolü")}</dt>
                <dd>{t(d.documentProtocol ? "Var" : "Yok")}</dd>
                <dt className="text-ink-3">{t("Kayıt inceleme")}</dt>
                <dd>{t(d.recordsAccess ? "Var" : "Yok")}</dd>
              </dl>
            </CardBody>
          </Card>
          {d.lateDetail.length ? (
            <Card>
              <CardHeader title="Geç ve verilmeyen beyan" description={penalty > 0 ? t("Ceza önerisi {v}", { v: tl(penalty) }) : undefined} />
              <TableWrap label="Geç beyan">
                <Table>
                  <tbody>
                    {d.lateDetail.map((x) => (
                      <TR key={x.month}>
                        <TD>{formatMonth(x.month, true)}</TD>
                        <TD numeric>{x.days ? t("{n} gün", { n: x.days }) : t("Verilmedi")}</TD>
                        <TD numeric>{x.penalty > 0 ? tl(x.penalty) : "—"}</TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
            </Card>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Denetim programı" description="İşaretlere göre yapılacaklar" />
          <ol className="divide-y divide-line">
            {program.map((p, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_1fr] gap-x-2 px-4 py-2 text-[13px]">
                <span className="num text-ink-3">{i + 1}.</span>
                <span>
                  {p.step}
                  <span className="block text-[12px] text-ink-3">{p.basis}</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
        <Card>
          <CardHeader title="İstenecek belgeler" />
          <CardBody>
            <ul className="list-disc space-y-1 pl-5 text-[13px]">
              {docs.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Kiracı görüşmesi soruları" />
        <ol className="grid gap-x-6 px-4 py-2 text-[13px] md:grid-cols-2">
          {questions.map((q, i) => (
            <li key={i} className="flex gap-2 border-b border-line-soft py-1.5">
              <span className="num text-ink-3">{i + 1}.</span>
              {q}
            </li>
          ))}
        </ol>
      </Card>

      <Card>
        <CardHeader title="Sonraki adım" description="Sihirbaz hazırlar, siz onaylarsınız" />
        <CardBody className="flex flex-wrap items-center gap-2">
          <DownloadLink href={`/sihirbaz/rapor?sozlesme=${s.leaseId}`} label="Mağaza denetim notu (PDF)" primary />
          <DownloadLink href={`/api/sihirbaz/magaza.docx?sozlesme=${s.leaseId}`} label="Word" />
          {canDraft ? (
            <>
              <DraftButton kind="bulgu_bildirimi" leaseId={s.leaseId} label="Bulgu bildirimi taslağı" />
              <DraftButton kind="belge_talebi" leaseId={s.leaseId} label="Belge talebi taslağı" />
              {dec.key === "hukuk" || penalty > 0 || s.overdue30 > 0 ? <DraftButton kind="ihtar_on_yazisi" leaseId={s.leaseId} label="Avukata ön yazı" /> : null}
            </>
          ) : null}
          {can(user.role, "vaka.yonet") && !d.openCase && s.signals.length ? (
            <form action={openCase}>
              <input type="hidden" name="unitId" value={s.unitId} />
              <input type="hidden" name="month" value={caseMonth} />
              <input type="hidden" name="origin" value="manuel" />
              <PendingButton variant="ghost">{t("Vaka aç")}</PendingButton>
            </form>
          ) : d.openCase ? (
            <Link href={`/vakalar/${d.openCase.id}`} className="text-[13px] font-medium text-brand-500 hover:underline">
              {t("Açık vaka")} #{d.openCase.id}
            </Link>
          ) : null}
          {dec.key === "hukuk" && can(user.role, "hukuk.gor") ? (
            <Link href={`/hukuki?sozlesme=${s.leaseId}`} className="text-[13px] font-medium text-brand-500 hover:underline">
              {t("Hukuki takip")}
            </Link>
          ) : null}
          {d.openRequests ? <Badge tone="warn">{t("{n} açık belge talebi", { n: d.openRequests })}</Badge> : null}
        </CardBody>
      </Card>
    </div>
  );
}
