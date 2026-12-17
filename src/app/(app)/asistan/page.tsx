import Link from "next/link";
import { Search, Sparkles } from "lucide-react";
import { sql } from "drizzle-orm";
import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { withScope } from "@/db/scoped";
import { mallIn, rows } from "@/server/queries/common";
import { executePlan, lastClosedMonth, type Answer, type AnswerRow } from "@/server/assistant/execute";
import { assistantMode, assistantModel, planWithClaude } from "@/server/assistant/claude";
import { describePlan, EXAMPLE_QUESTIONS, METRICS, parseQuestionDemo, periodText, type QueryPlan } from "@/domain/assistant/plan";
import { formatMonth, formatNumber, formatPercent, formatTL } from "@/lib/format";
import { cn, param, type SearchParams } from "@/lib/utils";
import { getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Callout, EmptyState } from "@/components/ui/callout";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { controlClass } from "@/components/ui/form";
import { buttonClass } from "@/components/ui/button";
import { BarList } from "@/components/charts/bar-list";
import { TrendChart } from "@/components/charts/trend-chart";

export const metadata = { title: "Soru sor" };

export default async function AssistantPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("rapor.gor");
  const sp = await searchParams;
  const q = (param(sp, "q") ?? "").trim().slice(0, 500);
  const t = await getT();
  const mode = assistantMode();
  const { ids } = await getSelectedMallIds(user);

  return (
    <>
      <PageHeader title="Soru sor" description="Ciro, kira, risk ve beyanla ilgili sorunuzu Türkçe yazın; yanıt tablo ve grafikle gelir." />

      {/* Soru kutusu ve örnek sorular tek kartta; yanıt altında ayrı kart olarak gelir. */}
      <Card className="mb-4">
        <CardBody className="space-y-3">
          <form action="/asistan" className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">{t("Sorunuz")}</span>
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
              <input name="q" defaultValue={q} autoFocus={!q} placeholder={t("Ör. Geçen yıla göre cirosu en çok düşen 5 kiracı hangisi?")} className={cn(controlClass, "h-11 w-full pl-10 text-[14.5px]")} maxLength={500} />
            </label>
            <button type="submit" className={buttonClass("primary", "md", "h-11 px-5")}>
              {t("Sor")}
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[12.5px] text-ink-3">{t("Örnekler")}:</span>
            {EXAMPLE_QUESTIONS.map((e) => (
              <Link
                key={e}
                href={`/asistan?q=${encodeURIComponent(e)}`}
                className={cn(
                  "rounded-full border px-3 py-1 text-[12.5px] transition-colors",
                  e === q ? "border-brand-500 bg-brand-50 text-brand-700" : "border-line bg-surface text-ink-2 hover:border-brand-500 hover:text-brand-700",
                )}
              >
                {t(e)}
              </Link>
            ))}
          </div>
        </CardBody>
      </Card>

      {q ? <Result q={q} user={user} mallIds={ids} /> : null}

      <p className="mt-4 flex items-start gap-1.5 text-[12px] text-ink-3">
        <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {mode === "claude"
          ? t("Soru yapay zekâyla ({model}) sorgu planına çevrilir; rakamlar platformun veritabanında hesaplanır. Modele kiracı rakamı gönderilmez.", { model: assistantModel() })
          : t("Demo modu: sık sorulan kalıpları kurallarla anlar. Serbest sorular için yapay zekâ hizmetinin bağlanması gerekir (kurulumda BPM ekler).")}
      </p>
    </>
  );
}

async function Result({ q, user, mallIds }: { q: string; user: Awaited<ReturnType<typeof requirePermission>>; mallIds: number[] }) {
  const t = await getT();
  const lastMonth = await lastClosedMonth(user, mallIds);
  if (!lastMonth) {
    return (
      <Card>
        <EmptyState title="Henüz beyan verisi yok">Kiracılar aylık beyan verdikçe sorular yanıtlanır.</EmptyState>
      </Card>
    );
  }
  const names = await withScope(user.scope, async (tx) => ({
    categories: (await rows<{ name: string }>(tx, sql`select distinct c.name from categories c join brands b on b.category_id = c.id order by 1`)).map((r) => r.name),
    malls: (await rows<{ name: string }>(tx, sql`select name from malls m where ${mallIn("m.id", mallIds)} order by 1`)).map((r) => r.name),
  }));

  let plan: QueryPlan | null = null;
  let note: string | null = null;
  if (assistantMode() === "claude") {
    const r = await planWithClaude(q, { userId: user.id, ...names, lastMonth });
    plan = r.plan ?? null;
    if (r.error) {
      note = r.error;
      plan = parseQuestionDemo(q, names);
    }
  } else {
    plan = parseQuestionDemo(q, names);
  }

  if (!plan) {
    return (
      <Callout tone="info" title="Bu soruyu anlayamadım">
        {note ? <p className="mb-1">{note}</p> : null}
        <p>{t("Ciro, m² verimi, risk, kira etkisi, geç beyan veya kira/ciro oranı içeren, kiracı, kategori, AVM ya da ay bazında bir soru deneyin. Yukarıdaki örneklere tıklayabilirsiniz.")}</p>
      </Callout>
    );
  }
  if (plan.unsupported) {
    return (
      <Callout tone="info" title="Bu soru verilerle yanıtlanamıyor">
        <p>{plan.unsupported}</p>
      </Callout>
    );
  }

  const answer = await executePlan(user, mallIds, plan, lastMonth);
  const unit = METRICS[plan.metric].unit;
  const fmt = (v: number | null) => (v == null ? "—" : unit === "tl" ? formatTL(v) : unit === "oran" ? formatPercent(v) : unit === "puan" ? formatNumber(Math.round(v)) : formatNumber(v));
  const compare = !!answer.range.cmpFrom;
  const monthly = plan.grain === "ay";

  return (
    <div className="space-y-3">
      {note ? <Callout tone="warn" title="Yapay zekâ yanıt vermedi, kurallarla yorumlandı">{note}</Callout> : null}
      <Card>
        <CardHeader title={plan.title} description={periodText(answer.range.from, answer.range.to)} />
        {answer.rows.length === 0 ? (
          <EmptyState title="Bu ölçütlere uyan veri yok">Dönemi genişletmeyi veya filtreyi kaldırmayı deneyin.</EmptyState>
        ) : (
          <CardBody className="space-y-4">
            <p className="text-[14px] text-ink">{summarize(plan, answer, fmt)}</p>
            {monthly ? (
              <TrendChart
                data={answer.rows.map((r) => ({ x: formatMonth(r.key, true), xLabel: formatMonth(r.key), v: scale(r.value, unit), c: scale(r.cmp, unit) }))}
                series={[{ key: "v", label: t("Bu dönem"), slot: 0 }, ...(compare ? [{ key: "c", label: plan.compare === "gecen_yil" ? t("Geçen yıl") : t("Önceki dönem"), slot: 1, dashed: true }] : [])]}
                valueFormat={unit === "tl" ? "tl" : unit === "oran" ? "pct" : "number"}
                height={240}
              />
            ) : plan.rank_by === "deger" ? (
              <BarList items={answer.rows.filter((r) => (r.value ?? 0) > 0).map((r) => ({ label: r.label, value: r.value ?? 0, sub: r.sub ?? undefined }))} format={(v) => fmt(v)} dense />
            ) : (
              <DivergingBars rows={answer.rows} pct={plan.rank_by === "degisim_yuzde"} fmt={fmt} />
            )}
            <ResultTable plan={plan} answer={answer} fmt={fmt} />
          </CardBody>
        )}
      </Card>
      <details className="rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
        <summary className="disclosure rounded-[var(--radius-card)] px-4 py-3 text-[13px] font-medium text-ink-2 hover:bg-hover-soft sm:px-5">{t("Soruyu nasıl yorumladım?")}</summary>
        <ul className="list-disc space-y-0.5 border-t border-line px-8 py-3 text-[13px] text-ink-2">
          {describePlan(plan, answer.range).map((l) => (
            <li key={l}>{l}</li>
          ))}
          {answer.range.cmpFrom && plan.grain !== "ay" ? <li>{t("Kıyas benzer dönemle yapıldı: yalnız iki dönemde de verisi olan aylar karşılaştırıldı.")}</li> : null}
          {answer.excluded ? <li>{t("Kıyas döneminde verisi olmayan {n} satır dışarıda bırakıldı (yeni açılan mağaza gibi).", { n: answer.excluded })}</li> : null}
          <li>{t("Kaynak: aylık beyanlar (KDV hariç), son analiz çalıştırmasının risk puanları ve kira tahakkukları.")}</li>
        </ul>
      </details>
    </div>
  );
}

const scale = (v: number | null, unit: string) => (v == null ? null : unit === "oran" ? Math.round(v * 1000) / 10 : v);

function summarize(plan: QueryPlan, a: Answer, fmt: (v: number | null) => string) {
  const first = a.rows[0];
  if (plan.grain === "ay") {
    const last = [...a.rows].reverse().find((r) => r.value != null);
    if (!last) return "Dönemde veri yok.";
    const chg = last.deltaPct != null ? `; ${plan.compare === "gecen_yil" ? "geçen yılın aynı ayına" : "kıyas ayına"} göre ${formatPercent(last.deltaPct, 1, true)}` : "";
    return `${formatMonth(last.key)}: ${fmt(last.value)}${chg}.`;
  }
  const vs = plan.compare === "gecen_yil" ? "geçen yıla göre" : "önceki döneme göre";
  const change = first.deltaPct != null ? ` (${vs} ${formatPercent(first.deltaPct, 1, true)})` : "";
  const of = a.total > a.rows.length ? ` ${a.total} satırdan ilk ${a.rows.length} gösteriliyor.` : "";
  // "Düşen" sorulup hiç düşen yoksa (ya da tersi) bunu açıkça söyle.
  if (plan.rank_by !== "deger" && first.deltaPct != null) {
    if (plan.sort === "artan" && first.deltaPct >= 0) return `${vs.charAt(0).toLocaleUpperCase("tr") + vs.slice(1)} düşüş yok; en az artan ${first.label}${change}.${of}`;
    if (plan.sort === "azalan" && first.deltaPct <= 0) return `${vs.charAt(0).toLocaleUpperCase("tr") + vs.slice(1)} artış yok; en az düşen ${first.label}${change}.${of}`;
  }
  return `En başta ${first.label}: ${fmt(first.value)}${change}.${of}`;
}

function ResultTable({ plan, answer, fmt }: { plan: QueryPlan; answer: Answer; fmt: (v: number | null) => string }) {
  const compare = !!answer.range.cmpFrom;
  const monthly = plan.grain === "ay";
  return (
    <TableWrap>
      <Table>
        <THead>
          <tr>
            {!monthly ? <TH className="w-8">#</TH> : null}
            <TH>{monthly ? "Ay" : plan.grain === "kiraci" ? "Kiracı" : plan.grain === "kategori" ? "Kategori" : "AVM"}</TH>
            <TH numeric>{METRICS[plan.metric].label}</TH>
            {compare ? (
              <>
                <TH numeric>{plan.compare === "gecen_yil" ? "Geçen yıl" : "Önceki dönem"}</TH>
                <TH numeric>Fark</TH>
                <TH numeric>Değişim</TH>
              </>
            ) : null}
          </tr>
        </THead>
        <tbody>
          {answer.rows.map((r, i) => (
            <TR key={r.key}>
              {!monthly ? <TD className="num text-ink-3">{i + 1}</TD> : null}
              <TD>
                {plan.grain === "kiraci" ? (
                  <Link href={`/magazalar/${r.key.split("-")[0]}`} className="font-medium text-brand-500 hover:underline">
                    {r.label}
                  </Link>
                ) : monthly ? (
                  formatMonth(r.key)
                ) : (
                  <span className="font-medium">{r.label}</span>
                )}
                {r.sub || (compare && !monthly && r.months < answer.range.months) ? (
                  <span className="block text-[12px] text-ink-3">
                    {[r.sub, compare && !monthly && r.months < answer.range.months ? `${r.months} ortak ay kıyaslandı` : null].filter(Boolean).join(" · ")}
                  </span>
                ) : null}
              </TD>
              <TD numeric>{fmt(r.value)}</TD>
              {compare ? (
                <>
                  <TD numeric className="text-ink-3">
                    {fmt(r.cmp)}
                  </TD>
                  <TD numeric>{r.delta == null ? "—" : METRICS[plan.metric].unit === "oran" ? `${r.delta > 0 ? "+" : r.delta < 0 ? "−" : ""}${formatNumber(Math.abs(r.delta * 100), 1)} puan` : `${r.delta > 0 ? "+" : ""}${fmt(r.delta)}`}</TD>
                  <TD numeric className={cn(r.deltaPct != null && r.deltaPct < 0 && "text-critical")}>
                    {formatPercent(r.deltaPct, 1, true)}
                  </TD>
                </>
              ) : null}
            </TR>
          ))}
        </tbody>
      </Table>
    </TableWrap>
  );
}

/** Sıfırdan iki yana çubuk: değişimi gösterir (düşüş solda kırmızı, artış sağda). */
function DivergingBars({ rows, pct, fmt }: { rows: AnswerRow[]; pct: boolean; fmt: (v: number | null) => string }) {
  const val = (r: AnswerRow) => (pct ? r.deltaPct : r.delta) ?? 0;
  const max = Math.max(...rows.map((r) => Math.abs(val(r))), 1e-9);
  return (
    <div className="space-y-1">
      {rows.map((r) => {
        const v = val(r);
        const w = `${(Math.abs(v) / max) * 50}%`;
        return (
          <div key={r.key} className="grid grid-cols-[minmax(0,1.4fr)_minmax(120px,2fr)_5.5rem] items-center gap-3 text-[12.5px]">
            <span className="truncate text-ink-2" title={r.label}>
              {r.label}
            </span>
            <span className="relative h-3.5">
              <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-line-strong" />
              <span aria-hidden className="absolute inset-y-0.5 rounded-[2px]" style={v < 0 ? { right: "50%", width: w, background: "var(--color-critical)" } : { left: "50%", width: w, background: "var(--chart-1)" }} />
            </span>
            <span className="num text-right font-medium text-ink">{pct ? formatPercent(v, 1, true) : `${v > 0 ? "+" : ""}${fmt(v)}`}</span>
          </div>
        );
      })}
    </div>
  );
}
