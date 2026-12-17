import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { getInterview, getObservation, getVisit } from "@/server/queries/audit-tests";
import { formatDate, formatDateTime, formatMonth, formatNumber, formatPercent, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { INTERVIEW_SECTIONS, QUESTIONS } from "@/domain/field/interview";
import { PAYMENT_METHODS, RECEIPT_GIVEN, RECEIPT_TYPES, STOCK_TRACKING } from "@/domain/field/mystery-shopper";
import type { FieldFindingJson } from "@/db/schema";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Callout } from "@/components/ui/callout";
import { Stat, StatGrid } from "@/components/ui/stat";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { FieldFindingList, KV } from "@/components/domain/audit-tests";

export const metadata = { title: "Saha testi" };

type Params = { params: Promise<{ tur: string; id: string }> };

export default async function FieldTestPage({ params }: Params) {
  const user = await requirePermission("denetim.gor");
  const p = await params;
  const id = toId(p.id);
  if (!id) notFound();
  if (p.tur === "ziyaret") {
    const v = await getVisit(user, id);
    if (!v) notFound();
    return <Visit v={v} />;
  }
  if (p.tur === "gorusme") {
    const g = await getInterview(user, id);
    if (!g) notFound();
    return <Interview g={g} />;
  }
  if (p.tur === "gozlem") {
    const o = await getObservation(user, id);
    if (!o) notFound();
    return <Observation o={o} />;
  }
  notFound();
}

function Header({ kind, title, h, date }: { kind: string; title: string; h: { unit_id: number; brand: string; unit_code: string; tenant: string; mall: string; created_by_name: string | null; created_at: string }; date: string }) {
  return (
    <PageHeader
      breadcrumbs={[{ label: "Saha testleri", href: "/saha-testleri" }, { label: kind, href: `/saha-testleri?birim=${h.unit_id}` }]}
      title={`${title} · ${h.brand} ${h.unit_code}`}
      description={`${h.tenant} · ${h.mall}`}
      meta={
        <>
          <span>{formatDate(date)}</span>
          <span>·</span>
          <span>Kaydeden: {h.created_by_name ?? "—"}</span>
          <span>·</span>
          <span>{formatDateTime(h.created_at)}</span>
        </>
      }
      actions={
        <>
          <Link href={`/istatistik/${h.unit_id}`} className="text-[13px] text-brand-500 hover:underline">
            İstatistik testleri
          </Link>
          <Link href={`/mutabakat/${h.unit_id}`} className="text-[13px] text-brand-500 hover:underline">
            Belge mutabakatı
          </Link>
        </>
      }
    />
  );
}

function FindingsCard({ findings, score }: { findings: FieldFindingJson; score: number }) {
  const certain = findings.filter((f) => f.certainty === "kesin").length;
  return (
    <Card>
      <CardHeader title="Bulgular" description={findings.length ? `${findings.length} bulgu · ${certain} kesin · skor ${formatNumber(score * 100)}/100` : undefined} />
      <FieldFindingList findings={findings} empty="Kural ihlali yok." />
      {certain ? <p className="border-t border-line px-4 py-2 text-[12px] text-ink-3">Kesin bulgular R31 kuralıyla mağazanın risk skoruna girer ve kiracı karnesinde görünür.</p> : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ */

type VisitRow = NonNullable<Awaited<ReturnType<typeof getVisit>>>;

function Visit({ v }: { v: VisitRow }) {
  const d = v.data as Record<string, unknown>;
  const s = (k: string) => (d[k] == null || d[k] === "" ? null : String(d[k]));
  const label = <T extends Record<string, string>>(map: T, k: string) => (s(k) ? (map[s(k)!] ?? s(k)) : null);
  const photos = Array.isArray(d.fotograflar) ? (d.fotograflar as number[]) : [];
  return (
    <>
      <Header kind="Gizli müşteri" title="Gizli müşteri ziyareti" h={v} date={v.visit_date} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          <FindingsCard findings={v.findings} score={v.score} />
          {s("notes") ? (
            <Card>
              <CardHeader title="Denetçi notu" />
              <CardBody className="text-[13px] whitespace-pre-line text-ink-2">{s("notes")}</CardBody>
            </Card>
          ) : null}
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Gözlem" description={`${v.visit_date.split("-").reverse().join(".")} ${v.visit_time}`} />
            <KV
              items={[
                { label: "Ödenen tutar", value: d.purchaseAmount != null ? formatTL(Number(d.purchaseAmount), 2) : null },
                { label: "Ödeme", value: label(PAYMENT_METHODS, "paymentMethod") },
                { label: "Fiş", value: label(RECEIPT_GIVEN, "receiptGiven") },
                { label: "Belge türü", value: label(RECEIPT_TYPES, "receiptType") },
                { label: "Belgedeki tutar", value: d.receiptAmount != null ? formatTL(Number(d.receiptAmount), 2) : null },
                { label: "Belgedeki unvan", value: d.receiptTitleMatches === false ? s("receiptTitle") ?? "Farklı" : d.receiptTitleMatches === true ? "Kiracıyla aynı" : null },
                { label: "POS slibi VKN", value: s("posSlipTaxNo") ? `${s("posSlipTaxNo")}${s("posSlipTitle") ? ` · ${s("posSlipTitle")}` : ""}` : null },
                { label: "Kasa / POS", value: d.registersObserved != null || d.posObserved != null ? `${s("registersObserved") ?? "?"} kasa · ${s("posObserved") ?? "?"} POS` : null },
                {
                  label: "Kayıtsız cihaz",
                  // Gözle görülmese de kasa/POS sayısı kayıtlı cihazdan fazlaysa GM07 bulgusu çıkar; ikisi çelişmesin.
                  value: d.unregisteredDevice
                    ? "Görüldü"
                    : v.findings.some((f) => f.code === "GM07")
                      ? "Gözle ayırt edilmedi; sayım kayıtlı cihazdan fazla (GM07)"
                      : "Görülmedi",
                },
                { label: "Stok takibi", value: label(STOCK_TRACKING, "stockTracking") },
                { label: "Personel / müşteri", value: d.staffCount != null || d.customersInStore != null ? `${s("staffCount") ?? "?"} / ${s("customersInStore") ?? "?"}` : null },
              ]}
            />
            {photos.length ? (
              <p className="flex flex-wrap gap-3 border-t border-line px-4 py-2 text-[13px]">
                {photos.map((f, i) => (
                  <a key={f} href={`/api/dosya/${f}`} className="text-brand-500 hover:underline" target="_blank" rel="noreferrer">
                    Fotoğraf {i + 1}
                  </a>
                ))}
              </p>
            ) : null}
          </Card>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

type InterviewRow = NonNullable<Awaited<ReturnType<typeof getInterview>>>;

function Interview({ g }: { g: InterviewRow }) {
  const flagged = new Set(g.findings.map((f) => f.code));
  return (
    <>
      <Header kind="Kiracı görüşmesi" title="Kiracı görüşmesi" h={g} date={g.interview_date} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-4">
          {INTERVIEW_SECTIONS.map((sec) => {
            const qs = QUESTIONS.filter((q) => q.section === sec && g.answers[q.code]);
            if (!qs.length) return null;
            return (
              <Card key={sec}>
                <CardHeader title={sec} />
                <ul className="divide-y divide-line">
                  {qs.map((q) => {
                    const a = g.answers[q.code];
                    return (
                      <li key={q.code} className={`px-4 py-2.5 text-[13px] ${flagged.has(q.code) ? "bg-[#fff8c566]" : ""}`}>
                        <p className="text-ink-3">
                          <span className="mr-1.5 font-mono text-[12px]">{q.code}</span>
                          {q.text}
                        </p>
                        <p className="font-semibold text-ink">{q.options?.[a.answer] ?? (a.answer || "—")}</p>
                        {a.note ? <p className="text-ink-2">{a.note}</p> : null}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Görüşülen" />
            <KV
              items={[
                { label: "Kişi", value: g.interviewee },
                { label: "Görevi", value: g.interviewee_title },
                { label: "Yanıtlanan soru", value: `${Object.keys(g.answers).length} / ${QUESTIONS.length}` },
              ]}
            />
          </Card>
          <FindingsCard findings={g.findings} score={g.score} />
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

type ObservationRow = NonNullable<Awaited<ReturnType<typeof getObservation>>>;

function Observation({ o }: { o: ObservationRow }) {
  const r = o.result;
  const gapMonths = r?.months?.filter((m) => m.gap > 0) ?? [];
  return (
    <>
      <Header kind="Tam gün gözlemi" title="Tam gün satış gözlemi" h={o} date={o.observation_date} />
      {!r?.months ? (
        <Callout tone="warn" title="Sonuç hesaplanamadı">
          Mağazanın son 12 ayda beyanı yok ya da ziyaretçi verisi eksik.
        </Callout>
      ) : (
        <>
          <StatGrid className="mb-4">
            <Stat label="Gözlenen satış (KDV hariç)" value={formatTL(o.observed_net)} hint={`${o.start_time}–${o.end_time}${o.full_day ? " · tam gün" : ` · kapsam ${formatPercent(o.coverage, 0)}`}${r.zOfDay ? ` · o günün Z raporu ${formatTL(r.zOfDay)}` : ""}`} />
            <Stat
              label="Gözlenen / beyanların ima ettiği"
              value={r.ratio != null ? formatPercent(r.ratio, 0) : "—"}
              tone={r.ratioLower != null && r.ratioLower > 1 ? "alarm" : undefined}
              hint={r.pValue != null ? `Beyanlar doğruysa bu kadar yüksek gözlem olasılığı ${(r.pValue < 0.001 ? "<0,001" : r.pValue.toLocaleString("tr-TR", { maximumFractionDigits: 3 }))}` : undefined}
            />
            <Stat label="İhtiyatlı ciro farkı" value={formatTL(r.totalGap)} tone={r.totalGap > 0 ? "alarm" : undefined} hint={`${gapMonths.length} ayda alt tahmin beyanın üstünde`} />
            <Stat label="Ek ciro kirası" value={formatTL(r.totalAdditionalRent)} hint="Alt tahmin üzerinden, sözleşme kademeleriyle" />
          </StatGrid>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
            <Card className="min-w-0">
              <CardHeader title="Geçmiş aylara taşıma" description="Yeniden tahmin = gözlenen × ziyaretçi ağırlığı × TÜFE × mevsim" />
              <TableWrap>
                <Table>
                  <THead>
                    <tr>
                      <TH>Ay</TH>
                      <TH numeric>Beyan</TH>
                      <TH numeric>Yeniden tahmin</TH>
                      <TH numeric>İhtiyatlı alt tahmin</TH>
                      <TH numeric>Fark</TH>
                      <TH numeric>Ek kira</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {r.months.map((m) => (
                      <TR key={m.month} className={m.gap > 0 ? "bg-[#ffebe966]" : undefined}>
                        <TD>{formatMonth(m.month, true)}</TD>
                        <TD numeric>{formatTL(m.declared)}</TD>
                        <TD numeric>{formatTL(m.reEstimate)}</TD>
                        <TD numeric>{formatTL(m.lower)}</TD>
                        <TD numeric className={m.gap > 0 ? "font-semibold text-critical" : "text-ink-3"}>
                          {m.gap > 0 ? formatTL(m.gap) : "—"}
                        </TD>
                        <TD numeric>{m.additionalRent > 0 ? formatTL(m.additionalRent) : "—"}</TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </TableWrap>
            </Card>
            <div className="space-y-4">
              <Card>
                <CardHeader title="Yöntem" />
                <CardBody className="space-y-2 text-[13px] text-ink-2">
                  <p>
                    Her ayın yeniden tahmini, gözlenen günün cirosunun o aydaki açık günlere ziyaretçi oranıyla dağıtılmasıdır: Σ (ziyaretçi / gözlem günü ziyaretçisi)
                    <sup>β</sup>. Ardından TÜFE ve kategorinin ay etkisi (regresyon modelinden) uygulanır.
                  </p>
                  <p>
                    Tek gün belirsizdir: alt tahmin, mağazanın gün gün dalgalanması (σ<sub>gün</sub>) ve projeksiyonun aylar arası hatası (σ<sub>model</sub>) birleştirilerek %95 tek
                    yönlü güvenle hesaplanır. Ek kira yalnız alt tahminin beyanı aştığı aylar için önerilir.
                  </p>
                </CardBody>
                <KV
                  items={[
                    { label: "Gözlem günü ziyaretçisi", value: formatNumber(r.observedFootfall) },
                    { label: "Ziyaretçi esnekliği (β)", value: formatNumber(r.elasticity, 2) },
                    { label: "σ gün / σ model / toplam", value: [r.dailySigma, r.modelSigma, r.sigma ?? r.dailySigma].map((x) => (x ?? 0).toLocaleString("tr-TR", { maximumFractionDigits: 3 })).join(" / ") },
                    { label: "Beyanların ima ettiği gün cirosu", value: r.impliedFromDeclarations != null ? formatTL(r.impliedFromDeclarations) : null },
                    { label: "Fiş / müşteri", value: o.receipt_count != null || o.customer_count != null ? `${o.receipt_count ?? "?"} / ${o.customer_count ?? "?"}` : null },
                    { label: "Girilen tutar (KDV dahil)", value: `${formatTL(o.observed_gross, 2)} · KDV %${formatNumber(o.vat_rate * 100, 0)}` },
                  ]}
                />
              </Card>
              {o.note ? (
                <Card>
                  <CardHeader title="Not" />
                  <CardBody className="text-[13px] whitespace-pre-line text-ink-2">{o.note}</CardBody>
                </Card>
              ) : null}
            </div>
          </div>
        </>
      )}
    </>
  );
}
