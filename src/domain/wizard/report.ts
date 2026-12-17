/**
 * Denetim raporu modeli: Word, PDF (yazdırma sayfası) ve e-posta eki aynı modelden çizilir.
 * Model yalnız bilgi föyündeki rakamları içerir; anlatım metni (demo ya da Claude) dışarıdan verilir.
 */
import { GRADE_LABEL, type Grade } from "@/domain/scorecard";
import { formatDate, formatMonth, formatPercent, formatTL } from "@/lib/format";
import { buildPlan, dataQuality, type PortfolioFacts, type StoreDossier, type StoreLine } from "./facts";
import {
  auditProgram,
  decisionFor,
  documentsFor,
  executiveSummary,
  explainSignal,
  flaggedStores,
  interviewQuestions,
  periodComparison,
  portfolioActions,
  storeVerdict,
  whySuspicious,
} from "./narrative";

export type ReportColumn = { label: string; align?: "right"; width?: number };
export type ReportBlock =
  | { t: "p"; text: string }
  | { t: "lead"; text: string }
  | { t: "bullets"; items: string[] }
  | { t: "numbered"; items: string[] }
  | { t: "kpis"; items: { label: string; value: string; note?: string }[] }
  | { t: "table"; columns: ReportColumn[]; rows: string[][]; caption?: string }
  | { t: "note"; text: string }
  | { t: "h3"; text: string };
export type ReportSection = { id: string; title: string; blocks: ReportBlock[] };
export type ReportModel = {
  kind: "portfoy" | "magaza";
  title: string;
  subtitle: string;
  meta: { label: string; value: string }[];
  sections: ReportSection[];
  confidentiality: string;
  generatedBy: string;
  fileBase: string;
};

const tl = (v: number) => formatTL(Math.round(v));
const pct = (v: number | null | undefined, d: 0 | 1 = 1) => (v == null ? "—" : formatPercent(v, d));
const spct = (v: number | null | undefined) => (v == null ? "—" : formatPercent(v, 1, true));
const slug = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const METHOD = [
  "Rakamlar uygulama veritabanındaki beyan, Z raporu, banka POS, tahsilat ve sözleşme kayıtlarından hesaplanmıştır; metin üretici rakam üretmez.",
  "Tahmini kira etkisi son 12 ayı kapsar ve KDV hariçtir. Kesin bulgu belgeye (Z raporu, POS ekstresi, dönem beyanı) dayanır; diğer işaretler belge talebi ya da saha testiyle doğrulanmalıdır.",
  "Karne notu (A–E) kural, istatistik, mutabakat, ödeme, hukuk ve saha kontrollerinin ağırlıklı birleşimidir; kritik uyarı taşıyan mağaza en fazla D alır.",
  "Ayrılma olasılığı kira/ciro oranı, ciro eğilimi, m² verimi, ödeme gecikmesi ve sözleşme bitişinden hesaplanan bir göstergedir; kesin tahmin değildir.",
];

export function storeRow(s: StoreLine): string[] {
  return [`${s.brand} · ${s.unit}`, s.mall, `${s.grade} (${s.score})`, String(Math.round(s.risk)), s.rentEffect > 0 ? tl(s.rentEffect) : "—", s.certain ? "Kesin" : s.risk >= 60 ? "Yüksek" : s.risk >= 30 ? "Orta" : "Düşük", s.action];
}
export const STORE_COLUMNS: ReportColumn[] = [
  { label: "Mağaza", width: 22 },
  { label: "AVM", width: 14 },
  { label: "Karne", width: 8 },
  { label: "Risk", align: "right", width: 6 },
  { label: "Kira etkisi", align: "right", width: 13 },
  { label: "Düzey", width: 8 },
  { label: "Öneri", width: 29 },
];

/** Portföy denetim raporu. */
export function buildPortfolioReport(
  f: PortfolioFacts,
  opts: { preparedBy: string; org: string; summary?: string[]; generatedBy: string; audience?: "yonetim" | "ic" },
): ReportModel {
  const sum = executiveSummary(f);
  const flagged = flaggedStores(f);
  const q = dataQuality(f);
  const plan = buildPlan(f.stores);
  const acts = portfolioActions(f);
  const sections: ReportSection[] = [];
  const mallText = f.mallNames.join(", ") || "Seçili AVM'ler";

  sections.push({
    id: "ozet",
    title: "Yönetici özeti",
    blocks: [{ t: "lead", text: sum.headline }, ...(opts.summary?.length ? opts.summary : sum.paragraphs).map((text) => ({ t: "p" as const, text })), ...(sum.bullets.length ? [{ t: "h3" as const, text: "Öncelikli eylemler" }, { t: "numbered" as const, items: sum.bullets }] : [])],
  });

  if (!f.hasData) {
    sections.push({ id: "yontem", title: "Yöntem ve sınırlamalar", blocks: [{ t: "bullets", items: METHOD }] });
    return {
      kind: "portfoy",
      title: "Kiracı ciro denetimi raporu",
      subtitle: mallText,
      meta: [{ label: "Hazırlayan", value: opts.preparedBy }, { label: "Tarih", value: formatDate(f.today) }],
      sections,
      confidentiality: "Gizli. Yalnız AVM yönetimi ve denetim ekibi içindir.",
      generatedBy: opts.generatedBy,
      fileBase: `ciro-denetim-raporu-${f.today}`,
    };
  }

  const k = f.kpi;
  sections.push({
    id: "gostergeler",
    title: "Temel göstergeler",
    blocks: [
      {
        t: "kpis",
        items: [
          { label: `Net ciro (${formatMonth(f.month)})`, value: tl(k.monthNet), note: k.monthYoy != null ? `Geçen yıla göre ${spct(k.monthYoy)}` : undefined },
          { label: "Beyan alımı", value: `${k.declared} / ${k.expected}`, note: `Zamanında ${pct(k.onTimeShare, 0)}` },
          { label: "Belge kapsamı", value: pct(k.evidenceShare, 0), note: "Z raporu ya da POS ile desteklenen ciro" },
          { label: "İşaretli mağaza", value: String(flagged.length), note: `${f.stores.filter((s) => s.certain).length} kesin bulgu` },
          { label: "Tahmini kira etkisi", value: tl(f.totals.rentEffect), note: "Son 12 ay, KDV hariç" },
          { label: "Vadesi geçen kira", value: tl(f.totals.overdue), note: `30 günü aşan ${tl(f.totals.overdue30)}` },
        ],
      },
      {
        t: "table",
        caption: "Dönem karşılaştırması",
        columns: [{ label: "Dönem", width: 22 }, { label: "Net ciro", align: "right" }, { label: "Beyan", align: "right" }, { label: "Zamanında", align: "right" }, { label: "Risk ≥ 30", align: "right" }, { label: "Kesin", align: "right" }],
        rows: f.monthCompare.map((m) => [`${m.key === "cur" ? "Son ay" : m.key === "prev" ? "Önceki ay" : "Geçen yıl aynı ay"} (${formatMonth(m.month)})`, tl(m.net), `${m.declared} / ${m.expected}`, m.expected ? pct(m.onTime / m.expected, 0) : "—", m.flagged == null ? "—" : String(m.flagged), m.certain == null ? "—" : String(m.certain)]),
      },
      ...periodComparison(f).map((text) => ({ t: "p" as const, text })),
    ],
  });

  const top = flagged.slice(0, 15);
  const detail = flagged.slice(0, 6);
  sections.push({
    id: "bulgular",
    title: "Bulgular",
    blocks: [
      { t: "p", text: `${f.totals.leases} sözleşmeden ${flagged.length} mağaza işaretlendi. Tablo kesin bulgu, tahmini kira etkisi ve karne puanına göre sıralıdır${flagged.length > top.length ? `; ilk ${top.length} mağaza gösterilmiştir` : ""}.` },
      { t: "table", columns: STORE_COLUMNS, rows: top.map(storeRow) },
      ...detail.flatMap((s): ReportBlock[] => [
        { t: "h3", text: `${s.brand} · ${s.unit} (${s.mall})` },
        { t: "p", text: `Karne ${s.grade} (${GRADE_LABEL[s.grade as Grade].toLocaleLowerCase("tr")}, ${s.score} puan), uyum riski ${Math.round(s.risk)}/100${s.rentEffect > 0 ? `, tahmini kira etkisi ${tl(s.rentEffect)}` : ""}. Karar önerisi: ${decisionFor(s).label.toLocaleLowerCase("tr")}.` },
        { t: "bullets", items: whySuspicious(s).slice(0, 4) },
      ]),
    ],
  });

  const src = [...f.bySource].filter((x) => x.stores > 0).sort((a, b) => b.rentEffect - a.rentEffect);
  if (src.length)
    sections.push({
      id: "kaynak",
      title: "Kontrol kaynaklarına göre etki",
      blocks: [
        { t: "table", columns: [{ label: "Kaynak", width: 40 }, { label: "Mağaza", align: "right", width: 10 }, { label: "Tahmini kira etkisi", align: "right", width: 18 }], rows: src.map((x) => [x.label, String(x.stores), tl(x.rentEffect)]) },
        { t: "note", text: "Bir mağaza birden çok kaynakta işaret alabilir; kaynak toplamları portföy toplamını aşabilir." },
      ],
    });

  sections.push({
    id: "kategori",
    title: "Kategori görünümü",
    blocks: [
      {
        t: "table",
        columns: [{ label: "Kategori", width: 26 }, { label: "Mağaza", align: "right", width: 8 }, { label: "Ciro (12 ay)", align: "right", width: 18 }, { label: "Ort. karne", align: "right", width: 10 }, { label: "İşaretli", align: "right", width: 9 }, { label: "Kira etkisi", align: "right", width: 14 }],
        rows: f.byCategory.map((c) => [c.category, String(c.stores), tl(c.turnover12), String(c.avgScore), String(c.flagged), c.rentEffect > 0 ? tl(c.rentEffect) : "—"]),
      },
    ],
  });

  const overdue = f.stores.filter((s) => s.overdue > 0).sort((a, b) => b.overdue30 - a.overdue30 || b.overdue - a.overdue).slice(0, 10);
  const churn = f.stores.filter((s) => s.churn >= 30).sort((a, b) => b.churn - a.churn).slice(0, 10);
  sections.push({
    id: "tahsilat",
    title: "Tahsilat, beyan disiplini ve ayrılma riski",
    blocks: [
      { t: "p", text: `Son 12 ayda ${f.totals.missingDecl} aylık beyan verilmedi, ${f.totals.lateDecl} beyan süresinden sonra geldi. Vadesi geçen kira ${tl(f.totals.overdue)}, 30 günü aşan kısım ${tl(f.totals.overdue30)}. Açık hukuki dosya ${f.legalOpen}, yanıt bekleyen belge talebi ${f.docRequests.open}${f.docRequests.overdue ? ` (${f.docRequests.overdue} tanesinin süresi geçti)` : ""}.` },
      ...(overdue.length
        ? [{ t: "table" as const, caption: "Vadesi geçen kira", columns: [{ label: "Mağaza", width: 34 }, { label: "Açık bakiye", align: "right" as const }, { label: "30 günü aşan", align: "right" as const }, { label: "En eski (gün)", align: "right" as const }], rows: overdue.map((s) => [`${s.brand} · ${s.unit}`, tl(s.overdue), tl(s.overdue30), String(s.oldestOverdueDays)]) }]
        : []),
      ...(churn.length
        ? [{ t: "table" as const, caption: "Ayrılma riski yüksek mağazalar", columns: [{ label: "Mağaza", width: 34 }, { label: "Olasılık", align: "right" as const }, { label: "Kira / ciro", align: "right" as const }, { label: "Ciro değişimi", align: "right" as const }, { label: "Bitişe (ay)", align: "right" as const }], rows: churn.map((s) => [`${s.brand} · ${s.unit}`, pct(s.churn / 100, 0), pct(s.ocr), spct(s.yoy12), String(Math.max(0, s.monthsToExpiry))]) }]
        : []),
    ],
  });

  sections.push({
    id: "eylemler",
    title: "Önerilen eylemler",
    blocks: acts.length
      ? [{ t: "table", columns: [{ label: "#", width: 4 }, { label: "Eylem", width: 36 }, { label: "Kapsam", width: 42 }, { label: "Tutar", align: "right", width: 15 }], rows: acts.map((a, i) => [String(i + 1), a.title, a.detail, a.amount > 0 ? tl(a.amount) : "—"]) }]
      : [{ t: "p", text: "Müdahale gerektiren eylem yok; mağazalar izlemede." }],
  });

  if (plan.lines.length && opts.audience !== "yonetim")
    sections.push({
      id: "plan",
      title: "Risk bazlı denetim planı önerisi",
      blocks: [
        { t: "p", text: `${plan.lines.length} mağaza için toplam ${plan.totalDays.toLocaleString("tr-TR")} adam-gün iş; beklenen geri kazanım ${tl(plan.expected)}. Kapasite çeyrek başına 20 adam-gün varsayılmıştır.` },
        { t: "table", columns: [{ label: "Mağaza", width: 26 }, { label: "İş", width: 30 }, { label: "Adam-gün", align: "right" }, { label: "Beklenen", align: "right" }, { label: "Çeyrek", align: "right" }], rows: plan.lines.slice(0, 20).map((l) => [`${l.store.brand} · ${l.store.unit}`, l.label, l.days.toLocaleString("tr-TR"), tl(l.expected), `Ç${l.quarter}`]) },
      ],
    });

  sections.push({
    id: "kalite",
    title: "Veri kalitesi ve denetime hazırlık",
    blocks: [
      { t: "p", text: `Denetime hazırlık puanı ${q.score}/100. Puan düşük olan alanlarda bulguların kesinliği sınırlıdır.` },
      { t: "table", columns: [{ label: "Alan", width: 26 }, { label: "Puan", align: "right" }, { label: "Ağırlık", align: "right" }, { label: "Açıklama", width: 52 }], rows: q.parts.map((p) => [p.label, String(Math.round(p.score * 100)), pct(p.weight, 0), p.detail]) },
    ],
  });

  sections.push({ id: "yontem", title: "Yöntem ve sınırlamalar", blocks: [{ t: "bullets", items: METHOD }] });

  return {
    kind: "portfoy",
    title: "Kiracı ciro denetimi raporu",
    subtitle: `${mallText} · ${formatMonth(f.month)}`,
    meta: [
      { label: "Dönem", value: `${formatMonth(f.month)} (son 12 ay penceresi)` },
      { label: "Kapsam", value: `${f.totals.leases} sözleşme` },
      { label: "Hazırlayan", value: opts.preparedBy },
      { label: "Kurum", value: opts.org },
      { label: "Tarih", value: formatDate(f.today) },
    ],
    sections,
    confidentiality: opts.audience === "yonetim" ? "Gizli. AVM yönetimi için hazırlanmıştır; kiracı adları ve tutarlar üçüncü kişilerle paylaşılmamalıdır." : "Gizli. Yalnız AVM yönetimi ve denetim ekibi içindir.",
    generatedBy: opts.generatedBy,
    fileBase: `ciro-denetim-raporu-${slug(f.mallNames.join("-") || "portfoy")}-${f.month.slice(0, 7)}`,
  };
}

/** Mağaza denetim notu (derin denetim çıktısı). */
export function buildStoreReport(d: StoreDossier, opts: { preparedBy: string; org: string; today: string; summary?: string[]; generatedBy: string }): ReportModel {
  const s = d.line;
  const dec = decisionFor(s);
  const sections: ReportSection[] = [];
  sections.push({
    id: "sonuc",
    title: "Sonuç",
    blocks: [{ t: "lead", text: storeVerdict(d) }, ...(opts.summary ?? whySuspicious(s)).map((text) => ({ t: "p" as const, text })), { t: "p", text: `Karar önerisi: ${dec.label}.` }],
  });
  sections.push({
    id: "sozlesme",
    title: "Sözleşme ve karne",
    blocks: [
      {
        t: "kpis",
        items: [
          { label: "Karne", value: `${s.grade} · ${s.score}`, note: GRADE_LABEL[s.grade as Grade] },
          { label: "Uyum riski", value: `${Math.round(s.risk)}/100`, note: s.certain ? "Kesin bulgu var" : undefined },
          { label: "Ciro (12 ay)", value: tl(s.turnover12), note: s.yoy12 != null ? `Yıllık ${spct(s.yoy12)}` : undefined },
          { label: "Kira / ciro", value: pct(s.ocr), note: d.benchmark.ocr != null ? `Kategori ${pct(d.benchmark.ocr)}` : undefined },
          { label: "Tahmini kira etkisi", value: s.rentEffect > 0 ? tl(s.rentEffect) : "—", note: "Son 12 ay" },
          { label: "Vadesi geçen", value: tl(s.overdue), note: s.oldestOverdueDays ? `En eski ${s.oldestOverdueDays} gün` : undefined },
        ],
      },
      {
        t: "table",
        columns: [{ label: "Madde", width: 30 }, { label: "Değer", width: 60 }],
        rows: [
          ["Sözleşme", `${d.contractNo} (${formatDate(d.startDate)} – ${formatDate(d.endDate)})`],
          ["Asgari kira (aylık)", tl(d.minRent)],
          ["Ciro kirası", d.tiers.length ? d.tiers.map((t) => `${t.from > 0 ? `${tl(t.from)} üstü ` : ""}%${(t.rate * 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`).join("; ") : "—"],
          ["Beyan son günü", `İzleyen ayın ${d.dueDay}. günü`],
          ["Geç beyan cezası", d.penaltyText],
          ["Z / POS belge protokolü", d.documentProtocol ? "Var" : "Yok"],
          ["Kayıt inceleme hakkı", d.recordsAccess ? "Var" : "Yok"],
          ["Kategori içindeki sıra (m² verimi)", d.peers ? `${d.rank} / ${d.peers}` : "—"],
        ],
      },
    ],
  });
  if (s.signals.length)
    sections.push({
      id: "isaretler",
      title: "Kontrol işaretleri",
      blocks: [
        { t: "table", columns: [{ label: "Kod", width: 14 }, { label: "Kontrol", width: 36 }, { label: "Kesinlik", width: 10 }, { label: "Ay", align: "right", width: 6 }, { label: "Kira etkisi", align: "right", width: 14 }], rows: s.signals.map((g) => [g.code, g.title, g.certainty === "kesin" ? "Kesin" : g.certainty === "guclu" ? "Güçlü" : "Zayıf", String(g.months), g.rentEffect > 0 ? tl(g.rentEffect) : "—"]) },
        { t: "bullets", items: s.signals.slice(0, 6).map(explainSignal) },
      ],
    });
  if (d.bridge && d.bridge.months.length)
    sections.push({
      id: "kopru",
      title: "Ciro köprüsü (beyan → belge → yeniden hesap)",
      blocks: [
        { t: "table", columns: [{ label: "Ay", width: 16 }, { label: "Beyan", align: "right" }, { label: "Z net", align: "right" }, { label: "Z kapsamı", align: "right" }, { label: "Yeniden hesap", align: "right" }, { label: "Fark", align: "right" }], rows: d.bridge.months.map((m) => [formatMonth(m.month), m.declared == null ? "—" : tl(m.declared), m.zNet == null ? "—" : tl(m.zNet), pct(m.zCoverage, 0), m.recalculated == null ? "—" : tl(m.recalculated), m.gap == null || Math.abs(m.gap) < 1 ? "—" : tl(m.gap)]) },
        { t: "p", text: `Toplam beyan ${tl(d.bridge.declared)}, denetlenmiş ciro ${tl(d.bridge.audited)}, fark ${tl(d.bridge.gap)}; ek ciro kirası ${tl(d.bridge.additionalRent)}.` },
      ],
    });
  if (d.lateDetail.length)
    sections.push({ id: "gec", title: "Geç ve verilmeyen beyanlar", blocks: [{ t: "table", columns: [{ label: "Dönem", width: 20 }, { label: "Gecikme (gün)", align: "right" }, { label: "Ceza önerisi", align: "right" }], rows: d.lateDetail.map((x) => [formatMonth(x.month), x.days ? String(x.days) : "Verilmedi", x.penalty > 0 ? tl(x.penalty) : "—"]) }] });
  sections.push({ id: "program", title: "Denetim programı", blocks: [{ t: "table", columns: [{ label: "#", width: 4 }, { label: "Adım", width: 56 }, { label: "Dayanak", width: 30 }], rows: auditProgram(s).map((p, i) => [String(i + 1), p.step, p.basis]) }] });
  sections.push({ id: "belgeler", title: "İstenecek belgeler", blocks: [{ t: "bullets", items: documentsFor(s) }] });
  sections.push({ id: "gorusme", title: "Kiracı görüşmesi soruları", blocks: [{ t: "numbered", items: interviewQuestions(s) }] });
  sections.push({ id: "yontem", title: "Yöntem ve sınırlamalar", blocks: [{ t: "bullets", items: METHOD.slice(0, 3) }] });
  return {
    kind: "magaza",
    title: "Mağaza denetim notu",
    subtitle: `${s.brand} · ${s.unit} · ${s.mall}`,
    meta: [
      { label: "Kiracı", value: s.tenant },
      { label: "Kategori", value: s.categoryName },
      { label: "Alan", value: `${s.netM2.toLocaleString("tr-TR")} m²` },
      { label: "Hazırlayan", value: opts.preparedBy },
      { label: "Kurum", value: opts.org },
      { label: "Tarih", value: formatDate(opts.today) },
    ],
    sections,
    confidentiality: "Gizli. Denetim çalışma kâğıdıdır; kiracıyla paylaşılmadan önce gözden geçirilmelidir.",
    generatedBy: opts.generatedBy,
    fileBase: `magaza-denetim-notu-${slug(s.brand)}-${slug(s.unit)}`,
  };
}
