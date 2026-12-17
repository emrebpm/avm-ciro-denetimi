import "server-only";
import { attachmentHeader } from "@/lib/content-disposition";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ISectionOptions,
} from "docx";
import PptxGenJS from "pptxgenjs";
import { GRADE_LABEL, type Grade } from "@/domain/scorecard";
import { formatDate, formatMonth, formatPercent, formatTL } from "@/lib/format";
import { buildPlan, dataQuality, type PortfolioFacts } from "@/domain/wizard/facts";
import { executiveSummary, flaggedStores, portfolioActions } from "@/domain/wizard/narrative";
import type { ReportBlock, ReportModel } from "@/domain/wizard/report";
import { buildWorkbook } from "@/server/excel";

/* BPM kimliği (17.12.2026): gece laciverti #0f1b33, grafik ana serisi petrol yeşili #008a7c, kıyas gri #98a2b3,
   ek seriler mavi #3a63d1 ve pas #c2410c (uygulamadaki --chart-* ile aynı). */
const NAVY = "0F1B33";
const SERIES = "008A7C";
const GREY = "98A2B3";
const GREEN = "3A63D1";
const ORANGE = "C2410C";
const INK = "172033";
const MUTED = "5C667A";
const RULE = "CDD5E0";
const ZEBRA = "F4F6FA";
const FONT = "Arial";

const tl = (v: number) => formatTL(Math.round(v));
const GRADES: Grade[] = ["A", "B", "C", "D", "E"];

/* ------------------------------------------------------------------ */
/* Word                                                                 */
/* ------------------------------------------------------------------ */

const CONTENT_DXA = 9638; // A4, 2 cm kenar boşluğu
const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: RULE };
const borders = { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder };

function run(text: string, o: { bold?: boolean; size?: number; color?: string; italics?: boolean } = {}) {
  return new TextRun({ text, font: FONT, bold: o.bold, italics: o.italics, size: o.size ?? 20, color: o.color ?? INK });
}

function docTable(columns: { label: string; align?: "right"; width?: number }[], rows: string[][]): Table {
  const weights = columns.map((c) => c.width ?? 10);
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => Math.floor((w / total) * CONTENT_DXA));
  widths[widths.length - 1] += CONTENT_DXA - widths.reduce((a, b) => a + b, 0);
  const cell = (text: string, i: number, head: boolean, zebra: boolean) =>
    new TableCell({
      borders,
      width: { size: widths[i], type: WidthType.DXA },
      shading: head ? { fill: NAVY, type: ShadingType.CLEAR, color: "auto" } : zebra ? { fill: ZEBRA, type: ShadingType.CLEAR, color: "auto" } : undefined,
      margins: { top: 50, bottom: 50, left: 90, right: 90 },
      children: [new Paragraph({ alignment: columns[i].align === "right" ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [run(text, { bold: head, size: 17, color: head ? "FFFFFF" : INK })] })],
    });
  return new Table({
    width: { size: CONTENT_DXA, type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({ tableHeader: true, children: columns.map((c, i) => cell(c.label, i, true, false)) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(v, i, false, ri % 2 === 1)) })),
    ],
  });
}

function kpiTable(items: { label: string; value: string; note?: string }[]): Table {
  const perRow = 3;
  const w = Math.floor(CONTENT_DXA / perRow);
  const rows: TableRow[] = [];
  for (let i = 0; i < items.length; i += perRow) {
    const slice = items.slice(i, i + perRow);
    while (slice.length < perRow) slice.push({ label: "", value: "" });
    rows.push(
      new TableRow({
        cantSplit: true,
        children: slice.map(
          (k) =>
            new TableCell({
              borders,
              width: { size: w, type: WidthType.DXA },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [
                new Paragraph({ children: [run(k.label, { size: 16, color: MUTED })] }),
                new Paragraph({ spacing: { before: 40 }, children: [run(k.value, { bold: true, size: 26 })] }),
                ...(k.note ? [new Paragraph({ spacing: { before: 20 }, children: [run(k.note, { size: 15, color: MUTED })] })] : []),
              ],
            }),
        ),
      }),
    );
  }
  return new Table({ width: { size: w * perRow, type: WidthType.DXA }, columnWidths: Array(perRow).fill(w), rows });
}

function blocksToDocx(blocks: ReportBlock[], listCounter: { n: number }): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const b of blocks) {
    switch (b.t) {
      case "lead":
        out.push(new Paragraph({ spacing: { after: 120 }, children: [run(b.text, { bold: true, size: 22 })] }));
        break;
      case "p":
        out.push(new Paragraph({ spacing: { after: 120, line: 276 }, children: [run(b.text)] }));
        break;
      case "note":
        out.push(new Paragraph({ spacing: { before: 60, after: 120 }, children: [run(b.text, { size: 16, color: MUTED, italics: true })] }));
        break;
      case "h3":
        out.push(new Paragraph({ heading: HeadingLevel.HEADING_3, spacing: { before: 200, after: 80 }, children: [run(b.text, { bold: true, size: 21, color: NAVY })] }));
        break;
      case "bullets":
        for (const it of b.items) out.push(new Paragraph({ numbering: { reference: "madde", level: 0 }, spacing: { after: 60 }, children: [run(it)] }));
        break;
      case "numbered": {
        const instance = ++listCounter.n;
        for (const it of b.items) out.push(new Paragraph({ numbering: { reference: "sira", level: 0, instance }, spacing: { after: 60 }, children: [run(it)] }));
        break;
      }
      case "kpis":
        out.push(kpiTable(b.items), new Paragraph({ spacing: { after: 120 }, children: [] }));
        break;
      case "table":
        if (b.caption) out.push(new Paragraph({ keepNext: true, spacing: { before: 160, after: 80 }, children: [run(b.caption, { bold: true, size: 19 })] }));
        out.push(docTable(b.columns, b.rows), new Paragraph({ spacing: { after: 120 }, children: [] }));
        break;
    }
  }
  return out;
}

/** Rapor modelinden Word belgesi. */
export async function reportDocx(m: ReportModel): Promise<Buffer> {
  const counter = { n: 0 };
  const cover: (Paragraph | Table)[] = [
    new Paragraph({ spacing: { before: 1800 }, border: { top: { style: BorderStyle.SINGLE, size: 24, color: NAVY, space: 12 } }, children: [run("BPM Turkey · AVM Ciro Denetimi", { size: 18, color: MUTED })] }),
    new Paragraph({ spacing: { before: 240, after: 120 }, children: [run(m.title, { bold: true, size: 48, color: NAVY })] }),
    new Paragraph({ spacing: { after: 600 }, children: [run(m.subtitle, { size: 26 })] }),
    docTable([{ label: "Bilgi", width: 28 }, { label: "Değer", width: 72 }], m.meta.map((x) => [x.label, x.value])),
    new Paragraph({ spacing: { before: 600 }, children: [run(m.confidentiality, { size: 17, color: MUTED })] }),
    new Paragraph({ spacing: { before: 80 }, children: [run(`Metin: ${m.generatedBy}. Rakamlar uygulama kayıtlarından hesaplanmıştır.`, { size: 16, color: MUTED })] }),
    new Paragraph({ spacing: { before: 600 }, children: [run("İçindekiler", { bold: true, size: 22, color: NAVY })] }),
    ...m.sections.map((s, i) => new Paragraph({ spacing: { after: 40 }, children: [run(`${i + 1}. ${s.title}`, { size: 19 })] })),
    new Paragraph({ children: [new PageBreak()] }),
  ];
  const body: (Paragraph | Table)[] = [];
  m.sections.forEach((s, i) => {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: i ? 360 : 0, after: 140 }, children: [run(`${i + 1}. ${s.title}`, { bold: true, size: 28, color: NAVY })] }));
    body.push(...blocksToDocx(s.blocks, counter));
  });
  const section: ISectionOptions = {
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [run(`${m.title} · ${m.subtitle}`, { size: 15, color: MUTED })] })] }) },
    footers: {
      default: new Footer({
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [run("Gizli · ", { size: 15, color: MUTED }), new TextRun({ font: FONT, size: 15, color: MUTED, children: ["Sayfa ", PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })],
          }),
        ],
      }),
    },
    children: [...cover, ...body],
  };
  const doc = new Document({
    creator: "AVM Ciro Denetimi",
    title: m.title,
    description: m.subtitle,
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    numbering: {
      config: [
        { reference: "madde", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }] },
        { reference: "sira", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 300 } } } }] },
      ],
    },
    sections: [section],
  });
  return Packer.toBuffer(doc);
}

/* ------------------------------------------------------------------ */
/* PowerPoint                                                           */
/* ------------------------------------------------------------------ */

let logoCache: string | null | undefined;
async function logoData(): Promise<string | null> {
  if (logoCache !== undefined) return logoCache;
  try {
    const buf = await readFile(path.join(process.cwd(), "public", "brand", "bpm-logo-white.png"));
    logoCache = `image/png;base64,${buf.toString("base64")}`;
  } catch {
    logoCache = null;
  }
  return logoCache;
}

type Slide = ReturnType<PptxGenJS["addSlide"]>;

function slideTitle(s: Slide, title: string, kicker?: string) {
  if (kicker) s.addText(kicker.toLocaleUpperCase("tr"), { x: 0.5, y: 0.32, w: 12.3, h: 0.3, fontFace: FONT, fontSize: 10, color: GREY, bold: true, charSpacing: 1 });
  s.addText(title, { x: 0.5, y: 0.58, w: 12.3, h: 0.7, fontFace: FONT, fontSize: 24, bold: true, color: NAVY, valign: "top", fit: "shrink" });
}

function slideTable(s: Slide, columns: { label: string; align?: "right"; width?: number }[], rows: string[][], o: { x?: number; y?: number; w?: number; fontSize?: number } = {}) {
  const w = o.w ?? 12.3;
  const weights = columns.map((c) => c.width ?? 10);
  const total = weights.reduce((a, b) => a + b, 0);
  const fs = o.fontSize ?? 11;
  s.addTable(
    [
      columns.map((c) => ({ text: c.label, options: { bold: true, color: "FFFFFF", fill: { color: NAVY }, align: c.align ?? "left" } })),
      ...rows.map((r, ri) => r.map((v, i) => ({ text: v, options: { align: columns[i].align ?? "left", fill: { color: ri % 2 ? ZEBRA : "FFFFFF" } } }))),
    ] as PptxGenJS.TableRow[],
    { x: o.x ?? 0.5, y: o.y ?? 1.45, w, colW: weights.map((x) => (x / total) * w), fontFace: FONT, fontSize: fs, color: INK, border: { type: "solid", pt: 0.5, color: RULE }, margin: [3, 5, 3, 5], valign: "middle", autoPage: false },
  );
}

function kpiTiles(s: Slide, items: { label: string; value: string; note?: string }[], y: number) {
  const n = items.length;
  const gap = 0.15;
  const w = (12.3 - gap * (n - 1)) / n;
  items.forEach((k, i) => {
    const x = 0.5 + i * (w + gap);
    s.addShape("rect", { x, y, w, h: 1.25, fill: { color: "FFFFFF" }, line: { color: RULE, width: 0.75 } });
    s.addShape("rect", { x, y, w: 0.06, h: 1.25, fill: { color: NAVY }, line: { color: NAVY, width: 0 } });
    s.addText(k.label, { x: x + 0.18, y: y + 0.08, w: w - 0.25, h: 0.3, fontFace: FONT, fontSize: 10, color: MUTED });
    s.addText(k.value, { x: x + 0.18, y: y + 0.38, w: w - 0.25, h: 0.48, fontFace: FONT, fontSize: 20, bold: true, color: INK, fit: "shrink" });
    if (k.note) s.addText(k.note, { x: x + 0.18, y: y + 0.86, w: w - 0.25, h: 0.3, fontFace: FONT, fontSize: 9, color: MUTED, fit: "shrink" });
  });
}

const chartBase = {
  fontFace: FONT,
  catAxisLabelFontSize: 10,
  valAxisLabelFontSize: 9,
  catAxisLabelColor: MUTED,
  valAxisLabelColor: MUTED,
  valGridLine: { color: "E3E5EA", size: 0.5 },
  catGridLine: { style: "none" as const },
  valAxisLineShow: false,
  showLegend: false,
  dataLabelFontSize: 9,
  dataLabelColor: INK,
};

/** Yönetim sunumu (16:9). */
export async function portfolioPptx(f: PortfolioFacts, opts: { preparedBy: string; org: string; summary?: string[]; generatedBy: string }): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = opts.preparedBy;
  pptx.company = opts.org;
  pptx.title = "Kiracı ciro denetimi: yönetim sunumu";
  const mallText = f.mallNames.join(", ") || "Seçili AVM'ler";
  pptx.defineSlideMaster({
    title: "ICERIK",
    background: { color: "FFFFFF" },
    objects: [
      { rect: { x: 0, y: 0, w: "100%", h: 0.12, fill: { color: NAVY } } },
      { line: { x: 0.5, y: 7.0, w: 12.3, h: 0, line: { color: RULE, width: 0.5 } } },
      { text: { text: `Kiracı ciro denetimi · ${mallText} · ${formatMonth(f.month)} · Gizli`, options: { x: 0.5, y: 7.05, w: 10, h: 0.3, fontFace: FONT, fontSize: 9, color: GREY } } },
    ],
    slideNumber: { x: 12.3, y: 7.05, w: 0.5, h: 0.3, fontFace: FONT, fontSize: 9, color: GREY, align: "right" },
  });
  const logo = await logoData();

  // 1. Kapak
  const cover = pptx.addSlide();
  cover.background = { color: NAVY };
  if (logo) cover.addImage({ data: logo, x: 0.6, y: 0.55, w: 1.6, h: 0.52, sizing: { type: "contain", w: 1.6, h: 0.52 } });
  cover.addText("Kiracı ciro denetimi", { x: 0.6, y: 2.4, w: 11, h: 0.9, fontFace: FONT, fontSize: 40, bold: true, color: "FFFFFF" });
  cover.addText(`Yönetim sunumu · ${formatMonth(f.month)}`, { x: 0.6, y: 3.3, w: 11, h: 0.5, fontFace: FONT, fontSize: 20, color: "D6D8F5" });
  cover.addText(mallText, { x: 0.6, y: 3.85, w: 11, h: 0.4, fontFace: FONT, fontSize: 16, color: "D6D8F5" });
  cover.addText(`${opts.preparedBy} · ${opts.org} · ${formatDate(f.today)}`, { x: 0.6, y: 6.4, w: 9, h: 0.35, fontFace: FONT, fontSize: 12, color: "B8BBE8" });
  cover.addText("Gizli", { x: 10.8, y: 6.4, w: 2, h: 0.35, fontFace: FONT, fontSize: 12, color: "B8BBE8", align: "right" });

  if (!f.hasData) {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    slideTitle(s, "Henüz denetlenecek veri yok", "Durum");
    s.addText("Kiracılar aylık beyan verdikçe sunum otomatik dolar.", { x: 0.5, y: 1.6, w: 12, h: 0.5, fontFace: FONT, fontSize: 16, color: INK });
    return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  }

  const sum = executiveSummary(f);
  const flagged = flaggedStores(f);
  const k = f.kpi;

  // 2. Yönetici özeti
  {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    slideTitle(s, sum.headline, "Yönetici özeti");
    kpiTiles(
      s,
      [
        { label: `Net ciro, ${formatMonth(f.month)}`, value: tl(k.monthNet), note: k.monthYoy != null ? `Geçen yıla göre ${formatPercent(k.monthYoy, 1, true)}` : undefined },
        { label: "İşaretli mağaza", value: String(flagged.length), note: `${f.stores.filter((x) => x.certain).length} kesin bulgu` },
        { label: "Tahmini kira etkisi", value: tl(f.totals.rentEffect), note: "Son 12 ay, KDV hariç" },
        { label: "Vadesi geçen kira", value: tl(f.totals.overdue), note: `30 günü aşan ${tl(f.totals.overdue30)}` },
      ],
      1.55,
    );
    const paras = (opts.summary?.length ? opts.summary : sum.paragraphs).slice(0, 3);
    s.addText(
      paras.map((t) => ({ text: t, options: { breakLine: true, paraSpaceAfter: 8 } })),
      { x: 0.5, y: 3.0, w: 7.4, h: 3.8, fontFace: FONT, fontSize: 12.5, color: INK, valign: "top", fit: "shrink" },
    );
    s.addShape("rect", { x: 8.2, y: 3.0, w: 4.6, h: 3.8, fill: { color: ZEBRA }, line: { color: ZEBRA, width: 0 } });
    s.addText("Öncelikli eylemler", { x: 8.4, y: 3.1, w: 4.2, h: 0.35, fontFace: FONT, fontSize: 12, bold: true, color: NAVY });
    s.addText(
      sum.bullets.slice(0, 5).map((t) => ({ text: t, options: { bullet: { type: "number" as const }, breakLine: true, paraSpaceAfter: 6 } })),
      { x: 8.4, y: 3.5, w: 4.25, h: 3.2, fontFace: FONT, fontSize: 11, color: INK, valign: "top", fit: "shrink" },
    );
  }

  // 3. Dönem karşılaştırması
  if (f.monthCompare.length) {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    const cur = f.monthCompare.find((m) => m.key === "cur");
    const ly = f.monthCompare.find((m) => m.key === "ly");
    slideTitle(s, cur && ly && ly.net ? `Net ciro geçen yılın aynı ayına göre ${formatPercent(cur.net / ly.net - 1, 1, true)}` : "Dönem karşılaştırması", "Dönem karşılaştırması");
    const names = { cur: "Son ay", prev: "Önceki ay", ly: "Geçen yıl" } as const;
    const order = ["ly", "prev", "cur"] as const;
    const list = order.map((key) => f.monthCompare.find((m) => m.key === key)).filter((m) => !!m);
    s.addChart(pptx.ChartType.bar, [{ name: "Net ciro", labels: list.map((m) => `${names[m.key]}\n${formatMonth(m.month, true)}`), values: list.map((m) => Math.round(m.net)) }], {
      ...chartBase,
      x: 0.5,
      y: 1.5,
      w: 6.3,
      h: 5.2,
      barDir: "col",
      chartColors: [GREY, GREY, SERIES],
      barGapWidthPct: 60,
      showValue: true,
      dataLabelFormatCode: '#,##0.0,,"mn ₺"',
      valAxisLabelFormatCode: '#,##0,,"mn"',
      valAxisHidden: true,
      valGridLine: { style: "none" },
    });
    slideTable(
      s,
      [{ label: "Dönem", width: 16 }, { label: "Beyan", align: "right" }, { label: "Zamanında", align: "right" }, { label: "Risk ≥ 30", align: "right" }, { label: "Kesin", align: "right" }],
      list.map((m) => [`${names[m.key]} (${formatMonth(m.month, true)})`, `${m.declared}/${m.expected}`, m.expected ? formatPercent(m.onTime / m.expected, 0) : "—", m.flagged == null ? "—" : String(m.flagged), m.certain == null ? "—" : String(m.certain)]),
      { x: 7.1, y: 1.6, w: 5.7, fontSize: 11 },
    );
  }

  // 4. Karne dağılımı + kaynaklara göre kira etkisi
  {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    const bad = f.grades.D + f.grades.E;
    slideTitle(s, `${bad} mağaza D ve E notunda; müdahale gerektiriyor`, "Kiracı karnesi");
    s.addChart(pptx.ChartType.bar, [{ name: "Mağaza", labels: GRADES.map((g) => `${g} · ${GRADE_LABEL[g]}`), values: GRADES.map((g) => f.grades[g]) }], {
      ...chartBase,
      x: 0.5,
      y: 1.5,
      w: 5.6,
      h: 5.2,
      barDir: "col",
      chartColors: [SERIES],
      showValue: true,
      dataLabelFormatCode: "0",
      valAxisHidden: true,
      valGridLine: { style: "none" },
      catAxisLabelFontSize: 9,
    });
    const src = [...f.bySource].filter((x) => x.rentEffect > 0).sort((a, b) => a.rentEffect - b.rentEffect);
    if (src.length) {
      s.addText("Kontrol kaynağına göre tahmini kira etkisi", { x: 6.5, y: 1.5, w: 6.3, h: 0.35, fontFace: FONT, fontSize: 12, bold: true, color: INK });
      s.addChart(pptx.ChartType.bar, [{ name: "Kira etkisi", labels: src.map((x) => x.label), values: src.map((x) => Math.round(x.rentEffect)) }], {
        ...chartBase,
        x: 6.5,
        y: 1.9,
        w: 6.3,
        h: 4.8,
        barDir: "bar",
        chartColors: [SERIES],
        showValue: true,
        dataLabelFormatCode: '#,##0,"bin ₺"',
        valAxisHidden: true,
        valGridLine: { style: "none" },
      });
    }
  }

  // 5. En riskli mağazalar
  {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    const top = flagged.slice(0, 10);
    slideTitle(s, top.length ? `İlk sırada ${top[0].brand}: ${top[0].action.toLocaleLowerCase("tr")}` : "İşaretli mağaza yok", "En riskli mağazalar");
    slideTable(
      s,
      [{ label: "Mağaza", width: 22 }, { label: "AVM", width: 14 }, { label: "Karne", width: 8 }, { label: "Risk", align: "right", width: 6 }, { label: "Kira etkisi", align: "right", width: 12 }, { label: "Öneri", width: 30 }],
      top.map((x) => [`${x.brand} · ${x.unit}`, x.mall, `${x.grade} · ${x.score}`, String(Math.round(x.risk)), x.rentEffect > 0 ? tl(x.rentEffect) : "—", x.action]),
      { fontSize: 11 },
    );
  }

  // 6. Kategori görünümü
  if (f.byCategory.length) {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    const cats = [...f.byCategory].sort((a, b) => b.turnover12 - a.turnover12);
    const worst = [...f.byCategory].sort((a, b) => a.avgScore - b.avgScore)[0];
    slideTitle(s, `Ortalama karne puanı en düşük kategori: ${worst.category} (${worst.avgScore})`, "Kategori görünümü");
    s.addChart(pptx.ChartType.bar, [{ name: "Ciro (12 ay)", labels: cats.map((c) => c.category).reverse(), values: cats.map((c) => Math.round(c.turnover12)).reverse() }], {
      ...chartBase,
      x: 0.5,
      y: 1.5,
      w: 6,
      h: 5.2,
      barDir: "bar",
      chartColors: [SERIES],
      showValue: true,
      dataLabelFormatCode: '#,##0.0,,"mn ₺"',
      valAxisHidden: true,
      valGridLine: { style: "none" },
    });
    slideTable(
      s,
      [{ label: "Kategori", width: 18 }, { label: "Mağaza", align: "right" }, { label: "Ort. karne", align: "right" }, { label: "İşaretli", align: "right" }, { label: "Kira etkisi", align: "right", width: 14 }],
      cats.map((c) => [c.category, String(c.stores), String(c.avgScore), String(c.flagged), c.rentEffect > 0 ? tl(c.rentEffect) : "—"]),
      { x: 6.8, y: 1.55, w: 6, fontSize: 10.5 },
    );
  }

  // 7. Tahsilat ve ayrılma riski
  {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    slideTitle(s, `Vadesi geçen kira ${tl(f.totals.overdue)}; ${f.totals.churnHigh} mağazada ayrılma riski yüksek`, "Tahsilat ve ayrılma riski");
    const overdue = f.stores.filter((x) => x.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 8);
    const churn = f.stores.filter((x) => x.churn >= 30).sort((a, b) => b.churn - a.churn).slice(0, 8);
    s.addText("Vadesi geçen kira", { x: 0.5, y: 1.45, w: 6, h: 0.35, fontFace: FONT, fontSize: 12, bold: true, color: INK });
    if (overdue.length) slideTable(s, [{ label: "Mağaza", width: 20 }, { label: "Bakiye", align: "right", width: 12 }, { label: "En eski (gün)", align: "right", width: 10 }], overdue.map((x) => [`${x.brand} · ${x.unit}`, tl(x.overdue), String(x.oldestOverdueDays)]), { x: 0.5, y: 1.85, w: 6, fontSize: 10.5 });
    else s.addText("Vadesi geçen kira yok.", { x: 0.5, y: 1.85, w: 6, h: 0.4, fontFace: FONT, fontSize: 12, color: MUTED });
    s.addText("Ayrılma riski yüksek mağazalar", { x: 6.8, y: 1.45, w: 6, h: 0.35, fontFace: FONT, fontSize: 12, bold: true, color: INK });
    if (churn.length) slideTable(s, [{ label: "Mağaza", width: 20 }, { label: "Olasılık", align: "right", width: 9 }, { label: "Kira/ciro", align: "right", width: 9 }, { label: "Bitişe (ay)", align: "right", width: 9 }], churn.map((x) => [`${x.brand} · ${x.unit}`, formatPercent(x.churn / 100, 0), formatPercent(x.ocr), String(Math.max(0, x.monthsToExpiry))]), { x: 6.8, y: 1.85, w: 6, fontSize: 10.5 });
    else s.addText("Ayrılma riski yüksek mağaza yok.", { x: 6.8, y: 1.85, w: 6, h: 0.4, fontFace: FONT, fontSize: 12, color: MUTED });
  }

  // 8. Önerilen eylemler
  {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    const acts = portfolioActions(f);
    slideTitle(s, "Önerilen eylemler ve karar beklenen konular", "Eylem planı");
    slideTable(
      s,
      [{ label: "#", width: 3 }, { label: "Eylem", width: 30 }, { label: "Kapsam", width: 38 }, { label: "Tutar", align: "right", width: 12 }],
      acts.slice(0, 9).map((a, i) => [String(i + 1), a.title, a.detail, a.amount > 0 ? tl(a.amount) : "—"]),
      { fontSize: 11 },
    );
  }

  // 9. Denetim planı ve veri kalitesi
  {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    const plan = buildPlan(f.stores);
    const q = dataQuality(f);
    slideTitle(s, `${plan.lines.length} mağaza, ${plan.totalDays.toLocaleString("tr-TR")} adam-gün; beklenen geri kazanım ${tl(plan.expected)}`, "Denetim planı önerisi");
    const quarters = ([1, 2, 3, 4] as const).filter((qq) => plan.lines.some((l) => l.quarter === qq));
    s.addText("Çeyreğe göre beklenen geri kazanım", { x: 0.5, y: 1.45, w: 5.4, h: 0.35, fontFace: FONT, fontSize: 12, bold: true, color: INK });
    if (quarters.length) s.addChart(
      pptx.ChartType.bar,
      [{ name: "Beklenen geri kazanım", labels: quarters.map((qq) => `Ç${qq} · ${plan.lines.filter((l) => l.quarter === qq).length} mağaza`), values: quarters.map((qq) => plan.lines.filter((l) => l.quarter === qq).reduce((a, l) => a + l.expected, 0)) }],
      { ...chartBase, x: 0.5, y: 1.85, w: 5.4, h: 3.3, barDir: "col", chartColors: [GREEN], showValue: true, dataLabelFormatCode: '#,##0,"bin ₺"', valAxisHidden: true, valGridLine: { style: "none" } },
    );
    slideTable(
      s,
      [{ label: "Veri kalitesi", width: 18 }, { label: "Puan", align: "right", width: 6 }, { label: "Açıklama", width: 40 }],
      q.parts.map((p) => [p.label, String(Math.round(p.score * 100)), p.detail]),
      { x: 6.2, y: 1.55, w: 6.6, fontSize: 10 },
    );
    s.addText(`Denetime hazırlık puanı ${q.score}/100`, { x: 0.5, y: 5.3, w: 5.4, h: 0.4, fontFace: FONT, fontSize: 14, bold: true, color: q.score >= 70 ? GREEN : ORANGE });
    s.addText("Kapasite çeyrek başına 20 adam-gün varsayıldı. Kesin bulgular ilk çeyrekte.", { x: 0.5, y: 5.75, w: 5.4, h: 0.6, fontFace: FONT, fontSize: 10.5, color: MUTED });
  }

  // 10. Yöntem
  {
    const s = pptx.addSlide({ masterName: "ICERIK" });
    slideTitle(s, "Yöntem ve sonraki adımlar", "Ek");
    s.addText(
      [
        "Rakamlar beyan, Z raporu, banka POS, tahsilat ve sözleşme kayıtlarından hesaplandı; tahmini kira etkisi son 12 ay, KDV hariç.",
        "Kesin bulgu belgeye dayanır; diğer işaretler belge talebi ya da saha testiyle doğrulanmalıdır.",
        "Karne notu kural, istatistik, mutabakat, ödeme, hukuk ve saha kontrollerinin ağırlıklı birleşimidir.",
        "Sonraki adım: onaylanan eylemler için vaka açılması, belge taleplerinin gönderilmesi ve denetim planının onaylanması.",
      ].map((t) => ({ text: t, options: { bullet: true, breakLine: true, paraSpaceAfter: 10 } })),
      { x: 0.5, y: 1.5, w: 12.3, h: 4.5, fontFace: FONT, fontSize: 14, color: INK, valign: "top" },
    );
    s.addText(`Metin: ${opts.generatedBy}`, { x: 0.5, y: 6.4, w: 12.3, h: 0.3, fontFace: FONT, fontSize: 9, color: GREY });
  }

  return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
}

/* ------------------------------------------------------------------ */
/* Excel çalışma dosyası                                                */
/* ------------------------------------------------------------------ */

export async function portfolioWorkbook(f: PortfolioFacts): Promise<Buffer> {
  const plan = buildPlan(f.stores);
  const q = dataQuality(f);
  const title = `${f.mallNames.join(", ")} · ${formatMonth(f.month)}`;
  return buildWorkbook([
    {
      name: "Mağazalar",
      title: `Kiracı ciro denetimi çalışma dosyası · ${title}`,
      columns: [
        { header: "AVM", key: "mall", width: 18 },
        { header: "Birim", key: "unit", width: 10 },
        { header: "Marka", key: "brand", width: 22 },
        { header: "Kiracı", key: "tenant", width: 28 },
        { header: "Kategori", key: "categoryName", width: 16 },
        { header: "m²", key: "netM2", width: 8, format: "int" },
        { header: "Karne notu", key: "grade", width: 10 },
        { header: "Karne puanı", key: "score", width: 11, format: "int" },
        { header: "Uyum riski", key: "risk", width: 10, format: "int" },
        { header: "Kesin bulgu", key: "certainText", width: 10 },
        { header: "Ciro (12 ay)", key: "turnover12", width: 16, format: "tl" },
        { header: "Ciro değişimi (12 ay)", key: "yoy12", width: 12, format: "pct" },
        { header: "Kira / ciro", key: "ocr", width: 10, format: "pct" },
        { header: "m² verimi (aylık)", key: "m2Sales", width: 14, format: "tl" },
        { header: "Tahmini eksik ciro", key: "turnoverEffect", width: 16, format: "tl" },
        { header: "Tahmini kira etkisi", key: "rentEffect", width: 16, format: "tl" },
        { header: "Vadesi geçen", key: "overdue", width: 14, format: "tl" },
        { header: "30 günü aşan", key: "overdue30", width: 14, format: "tl" },
        { header: "Geç beyan", key: "late", width: 9, format: "int" },
        { header: "Verilmeyen beyan", key: "missing", width: 9, format: "int" },
        { header: "Ayrılma olasılığı", key: "churnRate", width: 10, format: "pct" },
        { header: "Bitişe (ay)", key: "monthsToExpiry", width: 9, format: "int" },
        { header: "Öneri", key: "action", width: 30 },
        { header: "Gerekçe", key: "reason", width: 50 },
      ],
      rows: f.stores.map((s) => ({ ...s, certainText: s.certain ? "Evet" : "", churnRate: s.churn / 100 })),
    },
    {
      name: "Kontrol işaretleri",
      title: "Mağaza bazında kontrol işaretleri (son 12 ay)",
      columns: [
        { header: "Mağaza", key: "store", width: 26 },
        { header: "AVM", key: "mall", width: 18 },
        { header: "Kod", key: "code", width: 8 },
        { header: "Kontrol", key: "title", width: 34 },
        { header: "Kaynak", key: "source", width: 12 },
        { header: "Kesinlik", key: "certainty", width: 10 },
        { header: "Ay sayısı", key: "months", width: 9, format: "int" },
        { header: "Son dönem", key: "lastPeriod", width: 12, format: "date" },
        { header: "Ciro etkisi", key: "turnoverEffect", width: 14, format: "tl" },
        { header: "Kira etkisi", key: "rentEffect", width: 14, format: "tl" },
        { header: "Açıklama", key: "message", width: 60 },
      ],
      rows: f.stores.flatMap((s) => s.signals.map((g) => ({ ...g, store: `${s.brand} · ${s.unit}`, mall: s.mall }))),
    },
    {
      name: "Denetim planı",
      title: `Risk bazlı denetim planı önerisi · ${plan.lines.length} mağaza`,
      columns: [
        { header: "Sıra", key: "i", width: 6, format: "int" },
        { header: "Mağaza", key: "store", width: 26 },
        { header: "AVM", key: "mall", width: 18 },
        { header: "İş", key: "label", width: 32 },
        { header: "Adam-gün", key: "days", width: 10 },
        { header: "Beklenen geri kazanım", key: "expected", width: 16, format: "tl" },
        { header: "Çeyrek", key: "q", width: 8 },
      ],
      rows: plan.lines.map((l, i) => ({ i: i + 1, store: `${l.store.brand} · ${l.store.unit}`, mall: l.store.mall, label: l.label, days: l.days, expected: l.expected, q: `Ç${l.quarter}` })),
    },
    {
      name: "Kategoriler",
      columns: [
        { header: "Kategori", key: "category", width: 22 },
        { header: "Mağaza", key: "stores", width: 9, format: "int" },
        { header: "Ciro (12 ay)", key: "turnover12", width: 16, format: "tl" },
        { header: "Ort. karne", key: "avgScore", width: 10, format: "int" },
        { header: "İşaretli", key: "flagged", width: 9, format: "int" },
        { header: "Kira etkisi", key: "rentEffect", width: 14, format: "tl" },
      ],
      rows: f.byCategory,
    },
    {
      name: "Eylemler",
      columns: [
        { header: "Eylem", key: "title", width: 46 },
        { header: "Kapsam", key: "detail", width: 60 },
        { header: "Adet", key: "count", width: 8, format: "int" },
        { header: "Tutar", key: "amount", width: 14, format: "tl" },
      ],
      rows: portfolioActions(f),
    },
    {
      name: "Veri kalitesi",
      title: `Denetime hazırlık puanı ${q.score}/100`,
      columns: [
        { header: "Alan", key: "label", width: 26 },
        { header: "Puan", key: "score", width: 8, format: "pct" },
        { header: "Ağırlık", key: "weight", width: 8, format: "pct" },
        { header: "Açıklama", key: "detail", width: 80 },
      ],
      rows: q.parts,
    },
  ]);
}

export const MIME = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

export function fileResponse(buf: Buffer, filename: string, kind: keyof typeof MIME) {
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": MIME[kind],
      "Content-Disposition": attachmentHeader(filename),
      "Cache-Control": "no-store",
    },
  });
}
