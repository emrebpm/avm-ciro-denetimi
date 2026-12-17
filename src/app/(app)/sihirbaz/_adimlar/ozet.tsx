import Link from "next/link";
import type { AuthUser } from "@/lib/auth/session";
import type { PortfolioFacts } from "@/domain/wizard/facts";
import { executiveSummary, flaggedStores, portfolioActions, periodComparison } from "@/domain/wizard/narrative";
import { portfolioNarration, generatedText } from "@/server/wizard/package";
import { formatMonth, formatPercent, formatTL, formatTLCompact } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { GradeBadge } from "@/components/domain/scorecard";
import { DecisionBadge, DownloadLink, DraftButton, StoreCell, stepHref, tl } from "./ortak";

const TONE = { critical: "critical", serious: "serious", warn: "warn", neutral: "neutral" } as const;

/** Yönetici özeti: tek ekranda durum, tutar ve karar önerileri. */
export async function OzetStep({ user, f, canDraft }: { user: AuthUser; f: PortfolioFacts; canDraft: boolean }) {
  const t = await getT();
  const sum = executiveSummary(f);
  const narration = await portfolioNarration(user, f);
  const acts = portfolioActions(f);
  const flagged = flaggedStores(f);
  const k = f.kpi;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Yönetici özeti"
          description={`${formatMonth(f.month)} · ${f.mallNames.join(", ")}`}
          actions={<Badge tone={narration.by === "claude" ? "brand" : "neutral"}>{narration.by === "claude" ? "Claude" : t("Kural tabanlı metin")}</Badge>}
        />
        <CardBody className="space-y-2.5">
          <p className="text-[15px] leading-snug font-semibold text-ink">{sum.headline}</p>
          {narration.paragraphs.map((p, i) => (
            <p key={i} className="max-w-[80ch] text-[13.5px] leading-relaxed text-ink">
              {p}
            </p>
          ))}
          <p className="text-[12px] text-ink-3">{t(generatedText(narration))}. {t("Rakamlar uygulama kayıtlarından hesaplanır.")}</p>
        </CardBody>
      </Card>

      <StatGrid cols={5}>
        <Stat label="Net ciro" value={<span title={formatTL(k.monthNet)}>{formatTLCompact(k.monthNet)}</span>} delta={k.monthYoy} deltaLabel="geçen yıla göre" hint={formatMonth(f.month)} />
        <Stat label="Beyan alımı" value={`${k.declared} / ${k.expected}`} hint={t("Zamanında {p}", { p: formatPercent(k.onTimeShare, 0) })} />
        <Stat label="Belge kapsamı" value={formatPercent(k.evidenceShare, 0)} hint={t("Z raporu ya da POS ile")} />
        <Stat label="İşaretli mağaza" value={String(flagged.length)} hint={t("{n} kesin bulgu", { n: f.stores.filter((s) => s.certain).length })} tone={flagged.length ? "alarm" : undefined} />
        <Stat label="Tahmini kira etkisi" value={<span title={formatTL(f.totals.rentEffect)}>{formatTLCompact(f.totals.rentEffect)}</span>} hint={t("Son 12 ay, KDV hariç")} />
      </StatGrid>

      <Card>
        <CardHeader title="Ne yapmalıyız" description="Öncelik sırasıyla" />
        {acts.length ? (
          <TableWrap label="Önerilen eylemler">
            <Table>
              <THead>
                <tr>
                  <TH className="w-8">#</TH>
                  <TH>Eylem</TH>
                  <TH>Kapsam</TH>
                  <TH numeric>Tutar</TH>
                  <TH className="w-20" />
                </tr>
              </THead>
              <tbody>
                {acts.map((a, i) => (
                  <TR key={a.key}>
                    <TD className="num text-ink-3">{i + 1}</TD>
                    <TD className="font-medium">
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="h-3.5 w-[3px] shrink-0 rounded-[1px]" style={{ background: `var(--color-${TONE[a.tone] === "neutral" ? "line-strong" : TONE[a.tone]})` }} />
                        {a.title}
                      </span>
                    </TD>
                    <TD className="text-ink-2">{a.detail}</TD>
                    <TD numeric>{a.amount > 0 ? tl(a.amount) : "—"}</TD>
                    <TD>
                      <Link href={a.href} className="text-[13px] font-medium text-brand-500 hover:underline">
                        {t("Aç")}
                      </Link>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        ) : (
          <CardBody className="text-[13px] text-ink-3">{t("Müdahale gerektiren eylem yok; mağazalar izlemede.")}</CardBody>
        )}
      </Card>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Dönem karşılaştırması" />
          <TableWrap label="Dönem karşılaştırması">
            <Table>
              <THead>
                <tr>
                  <TH>Dönem</TH>
                  <TH numeric>Net ciro</TH>
                  <TH numeric>Beyan</TH>
                  <TH numeric>Risk ≥ 30</TH>
                  <TH numeric>Kesin</TH>
                </tr>
              </THead>
              <tbody>
                {f.monthCompare.map((m) => (
                  <TR key={m.key}>
                    <TD>
                      {t(m.key === "cur" ? "Son ay" : m.key === "prev" ? "Önceki ay" : "Geçen yıl aynı ay")} <span className="text-ink-3">({formatMonth(m.month, true)})</span>
                    </TD>
                    <TD numeric>{tl(m.net)}</TD>
                    <TD numeric>
                      {m.declared} / {m.expected}
                    </TD>
                    <TD numeric>{m.flagged ?? "—"}</TD>
                    <TD numeric>{m.certain ?? "—"}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <CardBody className="space-y-1 border-t border-line text-[13px] text-ink-2">
            {periodComparison(f).map((x, i) => (
              <p key={i}>{x}</p>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Öncelikli mağazalar" actions={<Link href={stepHref("analiz")} className="text-[13px] font-medium text-brand-500 hover:underline">{t("Tümü")}</Link>} />
          <TableWrap label="Öncelikli mağazalar">
            <Table>
              <THead>
                <tr>
                  <TH>Mağaza</TH>
                  <TH>Karne</TH>
                  <TH numeric>Kira etkisi</TH>
                  <TH>Karar önerisi</TH>
                </tr>
              </THead>
              <tbody>
                {flagged.slice(0, 6).map((s) => (
                  <TR key={s.leaseId}>
                    <TD className="max-w-0 min-w-40">
                      <StoreCell s={s} />
                    </TD>
                    <TD>
                      <span className="flex items-center gap-1.5">
                        <GradeBadge grade={s.grade} />
                        <span className="num text-[12px] text-ink-3">{s.score}</span>
                      </span>
                    </TD>
                    <TD numeric>{s.rentEffect > 0 ? tl(s.rentEffect) : "—"}</TD>
                    <TD>
                      <DecisionBadge s={s} />
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </Card>
      </div>

      <Card>
        <CardHeader title="Rapor, sunum ve e-posta" description="Aynı rakamlar ve aynı metinle" />
        <CardBody className="flex flex-wrap items-center gap-2">
          <DownloadLink href="/sihirbaz/rapor?hedef=yonetim" label="Yönetim raporu (PDF)" primary />
          <DownloadLink href="/api/sihirbaz/sunum.pptx" label="Yönetim sunumu (PowerPoint)" />
          <DownloadLink href="/api/sihirbaz/rapor.docx?hedef=yonetim" label="Rapor (Word)" />
          {canDraft ? <DraftButton kind="yonetim_ozeti" label="Yönetime e-posta taslağı hazırla" /> : null}
        </CardBody>
      </Card>
    </div>
  );
}
