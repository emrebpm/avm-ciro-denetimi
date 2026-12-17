import Link from "next/link";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getScorecards, type ScorecardRow } from "@/server/queries/scorecard";
import { formatMonth, formatPercent, formatTLCompact } from "@/lib/format";
import { param, type SearchParams } from "@/lib/utils";
import { GRADE_LABEL, type Grade, type Tone } from "@/domain/scorecard";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Stat, StatGrid } from "@/components/ui/stat";
import { LinkTabs } from "@/components/ui/tabs";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState } from "@/components/ui/callout";
import { GradeBadge, ScoreBar, TONE_COLOR, ToneLegend, ToneMark, TonePill } from "@/components/domain/scorecard";

export const metadata = { title: "Kiracı karnesi" };

const TONE_ORDER: Record<Tone, number> = { critical: 0, serious: 1, warn: 2, neutral: 3, good: 4 };
const GROUPS = {
  mudahale: { label: "Önce müdahale (D–E)", grades: ["D", "E"] as Grade[] },
  izle: { label: "İzlenmeli (C)", grades: ["C"] as Grade[] },
  saglikli: { label: "Sağlıklı (A–B)", grades: ["A", "B"] as Grade[] },
};

export default async function ScorecardListPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("karne.gor");
  const sp = await searchParams;
  // Yalnız tanımlı grup adları kabul edilir (?grup=constructor gibi nesne özellikleri hata sayfası açıyordu).
  const rawTab = param(sp, "grup") ?? "tum";
  const tab = (Object.hasOwn(GROUPS, rawTab) ? rawTab : "tum") as keyof typeof GROUPS | "tum";
  const { ids } = await getSelectedMallIds(user);
  const { list, window } = await getScorecards(user, ids);
  const sorted = [...list].sort((a, b) => a.card.score - b.card.score);
  const shown = tab === "tum" ? sorted : sorted.filter((r) => GROUPS[tab]?.grades.includes(r.card.grade));
  const count = (g: Grade[]) => list.filter((r) => g.includes(r.card.grade)).length;
  const byGrade = (["A", "B", "C", "D", "E"] as Grade[]).map((g) => ({ g, n: list.filter((r) => r.card.grade === g).length }));
  const warnings = list
    .flatMap((r) => r.card.warnings.map((w) => ({ ...w, r })))
    .sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || a.r.card.score - b.r.card.score);
  const overdue = list.reduce((a, r) => a + r.input.overdueAmount, 0);
  const churnHigh = list.filter((r) => r.card.churn.probability >= 30).length;
  const riskRent = list.reduce((a, r) => a + r.card.compliance.rentEffect, 0);

  return (
    <>
      <PageHeader
        title="Kiracı karnesi"
        description={`Tüm kontrollerin, kira yükünün ve ödeme davranışının tek notta toplandığı karar destek görünümü. Dönem: ${formatMonth(window.from12)} – ${formatMonth(window.last)}.`}
      />

      <StatGrid className="mb-4">
        <Stat
          label="Not dağılımı"
          value={
            <span className="flex flex-wrap items-end gap-x-2 gap-y-1 text-[15px]">
              {byGrade.map(({ g, n }) => (
                <span key={g} className="inline-flex items-center gap-1">
                  <GradeBadge grade={g} />
                  <span className="num">{n}</span>
                </span>
              ))}
            </span>
          }
          hint={`${list.length} sözleşme`}
        />
        <Stat label="Önce müdahale" value={String(count(["D", "E"]))} tone={count(["E"]) ? "alarm" : undefined} hint="D ve E notlu kiracı" />
        <Stat label="Ayrılma riski yüksek" value={String(churnHigh)} hint="12 ay içinde ayrılma olasılığı %30 üstü" />
        <Stat label="Vadesi geçmiş kira" value={formatTLCompact(overdue)} hint={riskRent > 0 ? `Kontrollerdeki tahmini kira etkisi ${formatTLCompact(riskRent)}` : undefined} />
      </StatGrid>

      {warnings.length ? (
        <Card className="mb-4">
          <CardHeader title="Erken uyarılar" description={`${warnings.length} uyarı, en ağırı üstte`} />
          <ul className="divide-y divide-line">
            {warnings.slice(0, 8).map((w, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[13px]">
                <ToneMark tone={w.tone} />
                <Link href={`/kiraci-karnesi/${w.r.lease.lease_id}`} className="font-semibold text-brand-500 hover:underline">
                  {w.r.lease.brand} · {w.r.lease.unit_code}
                </Link>
                <span className="text-ink-2">{w.text}</span>
                <span className="ml-auto text-[12px] text-ink-3">{w.r.card.recommendations[0]?.label}</span>
              </li>
            ))}
          </ul>
          {warnings.length > 8 ? <p className="border-t border-line px-4 py-2 text-[12px] text-ink-3">ve {warnings.length - 8} uyarı daha (listede işaretli)</p> : null}
        </Card>
      ) : null}

      <LinkTabs
        active={tab}
        items={[
          { key: "tum", label: "Tümü", href: "?grup=tum", count: list.length },
          ...Object.entries(GROUPS).map(([key, g]) => ({ key, label: g.label, href: `?grup=${key}`, count: count(g.grades) })),
        ]}
      />

      <Card>
        {shown.length === 0 ? (
          <EmptyState title="Bu grupta kiracı yok" />
        ) : (
          <>
            <TableWrap className="hidden md:block" label="Kiracı karneleri" sortable sticky>
              <Table>
                <THead>
                  <tr>
                    <TH>Kiracı</TH>
                    <TH>Not</TH>
                    <TH>Beyan</TH>
                    <TH>Finansal</TH>
                    <TH>Disiplin</TH>
                    <TH numeric>Kira/ciro</TH>
                    <TH numeric>Ciro (12 ay)</TH>
                    <TH numeric>Ayrılma</TH>
                    <TH>Önerilen karar</TH>
                  </tr>
                </THead>
                <tbody>
                  {shown.map((r) => (
                    <Row key={r.lease.lease_id} r={r} />
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <ul className="divide-y divide-line md:hidden">
              {shown.map((r) => (
                <MobileRow key={r.lease.lease_id} r={r} />
              ))}
            </ul>
          </>
        )}
      </Card>
      <div className="mt-3 space-y-1">
        <ToneLegend />
        <p className="text-[12px] text-ink-3">
          Not: A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 40, E &lt; 40. Kritik bir uyarı (kesin bulgu, verilmeyen beyan, 30 günü aşan kira borcu, yüksek ayrılma riski) notu en fazla D yapar.
        </p>
      </div>
    </>
  );
}

function Row({ r }: { r: ScorecardRow }) {
  const { card, lease } = r;
  const ocr = card.deviations.find((d) => d.key === "ocr")!;
  const yoy = card.deviations.find((d) => d.key === "yoy12")!;
  const rec = card.recommendations[0];
  return (
    <TR>
      <TD>
        <Link href={`/kiraci-karnesi/${lease.lease_id}`} className="font-semibold text-brand-500 hover:underline">
          {lease.brand}
        </Link>
        <span className="block text-[12px] text-ink-3">
          {lease.unit_code} · {lease.mall} · {lease.category_name}
        </span>
      </TD>
      <TD>
        <span className="inline-flex items-center gap-2">
          <GradeBadge grade={card.grade} />
          <span className="num text-[13px] text-ink-2">{Math.round(card.score)}</span>
        </span>
      </TD>
      {card.pillars.map((p) => (
        <TD key={p.key} title={p.summary}>
          <ScoreBar score={p.score} tone={p.tone} />
        </TD>
      ))}
      <TD numeric>
        <ToneMark tone={ocr.tone} label={ocr.value} className="justify-end" />
      </TD>
      <TD numeric>
        <ToneMark tone={yoy.tone} label={yoy.value} className="justify-end" />
      </TD>
      <TD numeric>
        <span className="font-medium" style={{ color: card.churn.probability >= 30 ? TONE_COLOR[card.churn.tone] : undefined }}>
          {formatPercent(card.churn.probability / 100, 0)}
        </span>
      </TD>
      <TD>
        <TonePill tone={rec.tone}>{rec.label}</TonePill>
      </TD>
    </TR>
  );
}

function MobileRow({ r }: { r: ScorecardRow }) {
  const { card, lease } = r;
  const rec = card.recommendations[0];
  return (
    <li className="px-4 py-3">
      <Link href={`/kiraci-karnesi/${lease.lease_id}`} className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-semibold text-brand-500">{lease.brand}</span>
          <span className="block text-[12px] text-ink-3">
            {lease.unit_code} · {lease.mall}
          </span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="num text-[13px] text-ink-2">{Math.round(card.score)}</span>
          <GradeBadge grade={card.grade} />
        </span>
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
        <TonePill tone={rec.tone}>{rec.label}</TonePill>
        {card.warnings.slice(0, 1).map((w, i) => (
          <TonePill key={i} tone={w.tone}>
            {w.text}
          </TonePill>
        ))}
      </div>
      <p className="mt-1 text-[12px] text-ink-3">{GRADE_LABEL[card.grade]} · ayrılma olasılığı {formatPercent(card.churn.probability / 100, 0)}</p>
    </li>
  );
}
