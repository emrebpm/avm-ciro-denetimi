import type { Metadata } from "next";
import { cache, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { getScorecard } from "@/server/queries/scorecard";
import { getT } from "@/lib/i18n/server";
import { addMonths, diffDays } from "@/lib/dates";
import { formatDate, formatMonth, formatNumber, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { GRADE_LABEL, ocrThreshold, type Tone } from "@/domain/scorecard";
import { SIGNAL_ACTION_LABELS, SIGNAL_SOURCE_LABELS } from "@/domain/signals/types";
import { GradeBadge, ScoreBar, TONE_COLOR, TONE_LABEL, ToneLegend, ToneMark } from "@/components/domain/scorecard";
import { MiniBarLine } from "@/components/print/mini-chart";
import { PrintToolbar } from "@/components/print/print-toolbar";

/*
 * Kiracı karnesi, tek sayfa A4 (PDF). Uygulama kabuğu (menü, üst çubuk) olmadan açılır; tarayıcının
 * "PDF olarak kaydet" yazdırma hedefiyle dosyaya dönüşür. Kâğıt her zaman açık renklidir (koyu tema
 * seçili olsa da) ve içerik 297 mm yüksekliğe sığacak biçimde kısaltılır: en önemli 4 öneri,
 * tüm sapmalar, en güçlü 5 kontrol işareti.
 */

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ [k: string]: string | string[] | undefined }> };

const load = cache(async (raw: string) => {
  const user = await requirePermission("karne.gor");
  const id = toId(raw);
  if (!id) return null;
  return getScorecard(user, id);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).id);
  if (!data) return { title: "Kiracı karnesi" };
  // Tarayıcı PDF dosya adını sayfa başlığından önerir.
  const t = await getT();
  return { title: { absolute: `${t("Kiracı karnesi")} - ${data.lease.brand} ${data.lease.unit_code} - ${formatMonth(data.window.last)}` } };
}

/** Koyu tema seçiliyse bu sayfada kapatılır: kâğıt açık renkli basılır. Sayfa yeni sekmede açılır. */
const FORCE_LIGHT = `document.documentElement.removeAttribute('data-theme');document.documentElement.style.colorScheme='light'`;
const PAGE_CSS = `@page{size:A4;margin:0}`;

const MAX_RECS = 4;
/** Öneri listesi uzunsa kontrol tablosu bir satır kısalır (sayfa taşmasın). */
const maxGroups = (recs: number) => (recs >= 3 ? 4 : 5);

export default async function ScorecardPdfPage({ params, searchParams }: Props) {
  const raw = (await params).id;
  const data = await load(raw);
  if (!data) notFound();
  const sp = await searchParams;
  const t = await getT();
  const { lease, card, input, monthly, payments, window, rank, peers } = data;

  const byMonth = new Map(monthly.map((m) => [m.month, m]));
  const chart = Array.from({ length: 12 }, (_, i) => addMonths(window.from12, i)).map((m) => ({
    label: formatMonth(m, true).split(" ")[0],
    value: byMonth.get(m)?.net ?? null,
    prev: byMonth.get(addMonths(m, -12))?.net ?? null,
  }));

  const pay = payments.reduce(
    (a, p) => {
      const open = p.amount - p.paid_amount > 0.01;
      const late = Math.max(0, diffDays(p.paid_at ?? window.today, p.due_date));
      if (open && p.due_date < window.today) {
        a.overdue += 1;
        a.balance += p.amount - p.paid_amount;
      } else if (!open && late > 0) a.late += 1;
      else if (!open) a.onTime += 1;
      return a;
    },
    { onTime: 0, late: 0, overdue: 0, balance: 0 },
  );

  const recs = card.recommendations.slice(0, MAX_RECS);
  const MAX_GROUPS = maxGroups(recs.length);
  const groups = card.compliance.groups.slice(0, MAX_GROUPS);
  const healthy = Math.round(ocrThreshold(lease.category).healthy * 100);

  return (
    <div className="min-h-screen bg-canvas print:bg-white">
      <script dangerouslySetInnerHTML={{ __html: FORCE_LIGHT }} />
      <style>{PAGE_CSS}</style>
      <PrintToolbar backHref={`/kiraci-karnesi/${lease.lease_id}`} autoPrint={sp.yazdir === "1"} />

      <article className="paper text-[11px] leading-[1.45] text-ink" aria-label={t("Kiracı karnesi")}>
        {/* Başlık */}
        <header className="flex items-start justify-between gap-6 border-b-2 border-ink pb-2.5">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold tracking-[0.08em] text-ink-3 uppercase">BPM Türkiye · {t("AVM Ciro Denetimi")}</p>
            <h1 className="mt-1 text-[20px] leading-tight font-semibold">
              {lease.brand} · <span className="num">{lease.unit_code}</span>
            </h1>
            <p className="mt-0.5 text-ink-2">
              {lease.tenant} · {lease.mall} · {t(lease.category_name)} · {formatNumber(lease.net_m2)} m²
            </p>
            <p className="text-ink-3">
              {t("Sözleşme")} {lease.contract_no} · {formatDate(lease.start_date)} – {formatDate(lease.end_date)}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[15px] font-semibold">{t("Kiracı karnesi")}</p>
            <p className="text-ink-3">
              {t("Dönem")}: {formatMonth(window.from12)} – {formatMonth(window.last)}
            </p>
            <p className="text-ink-3">
              {t("Hazırlanma")}: {formatDate(window.today)}
            </p>
          </div>
        </header>

        {/* Özet: not, dayanaklar, ayrılma olasılığı */}
        <section className="mt-3 grid grid-cols-[150px_1fr_178px] gap-3">
          <div className="rounded-[4px] border border-line p-2.5">
            <p className="text-[10px] text-ink-3">{t("Karne notu")}</p>
            <div className="mt-1.5">
              <GradeBadge grade={card.grade} size="lg" />
            </div>
            <p className="mt-2 text-ink-2">
              {t("Puan")} <strong className="num text-ink">{Math.round(card.score)}</strong> / 100
            </p>
            <p className="text-[10px] text-ink-3">{t("Kategoride {rank}. / {peers}", { rank, peers })}</p>
          </div>
          <div className="rounded-[4px] border border-line p-2.5">
            <p className="text-[10px] text-ink-3">{t("Dayanaklar")}</p>
            <ul className="mt-1 space-y-1.5">
              {card.pillars.map((p) => (
                <li key={p.key}>
                  <div className="flex items-center justify-between gap-2">
                    <ToneMark tone={p.tone} label={<span className="font-semibold text-ink">{t(p.label)}</span>} />
                    <ScoreBar score={p.score} tone={p.tone} wide />
                  </div>
                  <p className="line-clamp-2 text-[10px] text-ink-3">{p.summary}</p>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-[4px] border border-line p-2.5">
            <p className="text-[10px] text-ink-3">{t("Ayrılma olasılığı (12 ay)")}</p>
            <p className="num mt-0.5 text-[22px] leading-tight font-semibold" style={{ color: TONE_COLOR[card.churn.tone] }}>
              %{Math.round(card.churn.probability)}
            </p>
            <ToneMark tone={card.churn.tone} label={<span className="text-[10px] text-ink-2">{t(TONE_LABEL[card.churn.tone])}</span>} />
            <ul className="mt-1 space-y-0.5 text-[10px] text-ink-3">
              {card.churn.contributions.slice(0, 2).map((c) => (
                <li key={c.label} className="line-clamp-2">
                  <span className="font-medium text-ink-2">{t(c.label)}:</span> {c.detail}
                </li>
              ))}
              {card.churn.contributions.length === 0 ? <li>{t("Belirgin bir ayrılma işareti yok")}</li> : null}
            </ul>
          </div>
        </section>

        {/* Karar önerileri ve aylık ciro */}
        <section className="mt-3 grid grid-cols-[1fr_330px] gap-4">
          <div>
            <SectionTitle>{t("Karar önerileri")}</SectionTitle>
            <ol className="space-y-1.5">
              {recs.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span className="num w-3 shrink-0 text-ink-3">{i + 1}</span>
                  <div className="min-w-0">
                    <ToneMark tone={r.tone} label={<strong className="text-ink">{t(r.label)}</strong>} className="whitespace-normal" />
                    <p className="line-clamp-2 text-[10px] text-ink-2">{r.reason}</p>
                  </div>
                </li>
              ))}
              {card.recommendations.length > MAX_RECS ? (
                <li className="pl-5 text-[10px] text-ink-3">{t("+{n} öneri daha, ayrıntı ekranda", { n: card.recommendations.length - MAX_RECS })}</li>
              ) : null}
            </ol>
            <p className="mt-2.5 border-t border-line pt-1.5 text-[10px] text-ink-3">
              <span className="font-medium text-ink-2">{t("Kira ödemeleri (son {n} fatura)", { n: payments.length })}:</span>{" "}
              {t("{a} zamanında, {b} geç, {c} vadesi geçmiş", { a: pay.onTime, b: pay.late, c: pay.overdue })}
              {pay.balance > 0 ? ` · ${t("açık bakiye")} ${formatTL(pay.balance)}` : ""}
            </p>
            <p className="text-[10px] text-ink-3">
              <span className="font-medium text-ink-2">{t("Beyanlar (son 12 ay)")}:</span>{" "}
              {t("{a} aylık beyan, {b} geç, {c} verilmemiş", { a: input.monthsDeclared, b: input.lateDeclarations, c: input.missingDeclarations })}
            </p>
          </div>
          <div>
            <SectionTitle>{t("Aylık net ciro (KDV hariç)")}</SectionTitle>
            <MiniBarLine data={chart} valueLabel={t("Bu dönem")} prevLabel={t("Geçen yıl")} />
          </div>
        </section>

        {/* Sapmalar */}
        <section className="mt-3">
          <SectionTitle>
            {t("Sapmalar")} <span className="font-normal text-ink-3">· {t("kıyas: aynı kategorideki kiracıların medyanı")}</span>
          </SectionTitle>
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-line-strong text-left text-[10px] text-ink-3">
                <th className="py-1 pr-2 font-medium">{t("Gösterge")}</th>
                <th className="py-1 pr-2 text-right font-medium">{t("Değer")}</th>
                <th className="py-1 pr-2 font-medium">{t("Kıyas")}</th>
                <th className="py-1 pr-2 text-right font-medium">{t("Sapma")}</th>
                <th className="py-1 font-medium">{t("Durum")}</th>
              </tr>
            </thead>
            <tbody>
              {card.deviations.map((d) => (
                <tr key={d.key} className="border-b border-line">
                  <td className="py-[3px] pr-2 font-medium">{t(d.label)}</td>
                  <td className="num py-[3px] pr-2 text-right">{d.value}</td>
                  <td className="py-[3px] pr-2 text-ink-3">{d.benchmark}</td>
                  <td className="num py-[3px] pr-2 text-right">{d.delta}</td>
                  <td className="py-[3px]">
                    <ToneMark tone={d.tone} label={<span className="text-ink-2">{t(TONE_LABEL[d.tone])}</span>} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[10px] text-ink-3">{t("Kira / ciro oranında sağlıklı üst sınır bu kategori için %{n}.", { n: healthy })}</p>
        </section>

        {/* Kontrol işaretleri */}
        <section className="mt-3">
          <SectionTitle>
            {t("Kontrol işaretleri")} <span className="font-normal text-ink-3">· {t("son 12 ay, en güçlü {n}", { n: Math.min(MAX_GROUPS, card.compliance.groups.length) })}</span>
          </SectionTitle>
          {groups.length === 0 ? (
            <p className="text-ink-3">{t("Bu sözleşme için son 12 ayda hiçbir kontrol işaret üretmedi.")}</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-line-strong text-left text-[10px] text-ink-3">
                  <th className="w-full py-1 pr-2 font-medium">{t("Kontrol")}</th>
                  <th className="py-1 pr-2 font-medium">{t("Kesinlik")}</th>
                  <th className="py-1 pr-2 text-right font-medium">{t("Ay")}</th>
                  <th className="py-1 pr-2 font-medium">{t("Son")}</th>
                  <th className="py-1 pr-2 text-right font-medium whitespace-nowrap">{t("Tahmini fark")}</th>
                  <th className="py-1 font-medium">{t("Önerilen")}</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={`${g.source}-${g.code}`} className="border-b border-line">
                    <td className="max-w-0 truncate py-[3px] pr-2" title={`${t(SIGNAL_SOURCE_LABELS[g.source])}: ${g.message}`}>
                      <span className="num font-semibold">{g.code}</span> · {g.title}
                    </td>
                    <td className="py-[3px] pr-2 whitespace-nowrap">
                      <ToneMark tone={certaintyTone(g.certainty)} label={t(CERTAINTY[g.certainty])} />
                    </td>
                    <td className="num py-[3px] pr-2 text-right">{g.months}</td>
                    <td className="py-[3px] pr-2 whitespace-nowrap text-ink-3">{formatMonth(g.lastPeriod, true)}</td>
                    <td className="num py-[3px] pr-2 text-right">{g.turnoverEffect > 0 ? formatTL(g.turnoverEffect) : "—"}</td>
                    <td className="py-[3px] whitespace-nowrap">{t(SIGNAL_ACTION_LABELS[g.action])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {card.compliance.groups.length > MAX_GROUPS ? (
            <p className="mt-1 text-[10px] text-ink-3">{t("+{n} işaret daha, ayrıntı ekranda", { n: card.compliance.groups.length - MAX_GROUPS })}</p>
          ) : null}
        </section>

        {/* Alt bilgi */}
        <footer className="paper-foot border-t border-line pt-1.5 text-[9.5px] text-ink-3">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <ToneLegend />
              <p>
                {t("Karne notu: {grade} ({label}).", { grade: card.grade, label: t(GRADE_LABEL[card.grade]) })}{" "}
                {t("Karne karar desteğidir; kesin bulgu yerine geçmez. Ayrılma olasılığı kurala dayalı başlangıç modelidir.")}
              </p>
            </div>
            <p className="shrink-0 text-right">
              {t("Kaynak: kiracı beyanları, Z raporları, kira faturaları ve kontrol modülleri")}
              <br />
              avm.bpmturkey.com · {formatDate(window.today)}
            </p>
          </div>
        </footer>
      </article>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="mb-1 text-[12px] font-semibold text-ink">{children}</h2>;
}

const CERTAINTY: Record<"kesin" | "guclu" | "zayif", string> = { kesin: "Kesin", guclu: "Güçlü", zayif: "Zayıf" };
const certaintyTone = (c: "kesin" | "guclu" | "zayif"): Tone => (c === "kesin" ? "critical" : c === "guclu" ? "serious" : "neutral");
