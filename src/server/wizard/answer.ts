import "server-only";
import { sql } from "drizzle-orm";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { formatMonth, formatPercent, formatTL, formatNumber } from "@/lib/format";
import { possessive } from "@/lib/tr";
import { GRADE_LABEL } from "@/domain/scorecard";
import { buildPlan, type PortfolioFacts } from "@/domain/wizard/facts";
import { executiveSummary, explainSignal, flaggedStores, portfolioActions, storeName, whySuspicious } from "@/domain/wizard/narrative";
import { INTENTS, WIZARD_EXAMPLES, type Intent } from "@/domain/wizard/qa";
import { METRICS, parseQuestionDemo, periodText } from "@/domain/assistant/plan";
import { executePlan, lastClosedMonth } from "@/server/assistant/execute";
import { assistantMode, planWithClaude } from "@/server/assistant/claude";
import { mallIn, rows } from "@/server/queries/common";
import { classifyQuestion, narrate } from "./ai";
import { getPortfolioFacts } from "./facts";

/*
 * Sihirbaz soru-cevap: niyet → föyden sabit kodla cevap (metin + tablo + bağlantılar).
 * Gösterge sorguları ("cirosu en çok düşen 5 kiracı") mevcut "Soru sor" sorgu planıyla çalışır.
 */

export type AnswerTable = { columns: { key: string; label: string; numeric?: boolean }[]; rows: Record<string, string>[]; hrefs?: (string | null)[] };
export type WizardAnswer = {
  question: string;
  intent: Intent;
  intentLabel: string;
  title: string;
  text: string[];
  table?: AnswerTable;
  links: { href: string; label: string }[];
  by: "demo" | "claude";
  note?: string;
};

const tl = (v: number) => formatTL(Math.round(v));

export async function answerQuestion(user: AuthUser, mallIds: number[], question: string): Promise<WizardAnswer> {
  const f = await getPortfolioFacts(user, mallIds);
  const categories = [...new Set(f.stores.map((s) => s.categoryName))];
  const { intent: it, by, note } = await classifyQuestion(question, {
    userId: user.id,
    stores: f.stores.map((s) => ({ leaseId: s.leaseId, brand: s.brand, unit: s.unit })),
    categories,
  });
  const base = { question, intent: it.intent, intentLabel: INTENTS[it.intent], by, note } as const;
  const n = it.n || 5;
  const storeRow = (s: PortfolioFacts["stores"][number]) => ({
    store: `${s.brand} · ${s.unit}`,
    mall: s.mall,
    grade: `${s.grade} · ${s.score}`,
    risk: formatNumber(s.risk),
    effect: s.rentEffect > 0 ? tl(s.rentEffect) : "—",
    action: s.action,
  });
  const storeCols = [
    { key: "store", label: "Mağaza" },
    { key: "mall", label: "AVM" },
    { key: "grade", label: "Karne" },
    { key: "risk", label: "Uyum riski", numeric: true },
    { key: "effect", label: "Kira etkisi", numeric: true },
    { key: "action", label: "Öneri" },
  ];

  if (!f.hasData) return { ...base, title: "Henüz veri yok", text: ["Kiracılar aylık beyan verdikçe sihirbaz soruları yanıtlar."], links: [{ href: "/yonetim/veri-aktarimi", label: "Veri aktarımı" }] };

  switch (it.intent) {
    case "neden": {
      const match = it.store ? f.stores.find((s) => `${s.brand} ${s.unit}`.toLocaleLowerCase("tr") === it.store!.toLocaleLowerCase("tr")) ?? f.stores.find((s) => it.store!.toLocaleLowerCase("tr").includes(s.unit.toLocaleLowerCase("tr")) || it.store!.toLocaleLowerCase("tr").includes(s.brand.toLocaleLowerCase("tr"))) : null;
      if (!match) return { ...base, title: "Mağaza bulunamadı", text: ["Soruda geçen mağazayı seçili AVM'lerde bulamadım. Marka adını ya da birim kodunu (ör. L-120) yazmayı deneyin."], links: [] };
      const s = match;
      const text = [
        `${storeName(s)}: karne notu ${s.grade} (${GRADE_LABEL[s.grade].toLocaleLowerCase("tr")}, ${s.score} puan), beyan uyum riski ${formatNumber(s.risk)}/100${s.rentEffect > 0 ? `, tahmini kira etkisi ${tl(s.rentEffect)}` : ""}.`,
        ...whySuspicious(s),
        `Öneri: ${s.action}. ${s.reason}`,
      ];
      const narr = await narrate({ userId: user.id, task: "Mağazanın neden riskli olduğunu ve ne yapılması gerektiğini 2-3 kısa paragrafta açıkla.", facts: { magaza: s }, fallback: text.join("\n\n"), names: [s.brand, s.tenant] });
      return {
        ...base,
        note: narr.note ?? note,
        by: narr.by,
        title: `${s.brand} · ${s.unit}`,
        text: narr.text.split(/\n{2,}/),
        table: s.signals.length
          ? {
              columns: [
                { key: "code", label: "Kod" },
                { key: "title", label: "Kontrol" },
                { key: "certainty", label: "Kesinlik" },
                { key: "months", label: "Ay", numeric: true },
                { key: "effect", label: "Kira etkisi", numeric: true },
              ],
              rows: s.signals.slice(0, 8).map((g) => ({ code: g.code, title: g.title, certainty: g.certainty === "kesin" ? "Kesin" : g.certainty === "guclu" ? "Güçlü" : "Zayıf", months: String(g.months), effect: g.rentEffect > 0 ? tl(g.rentEffect) : "—" })),
              hrefs: s.signals.slice(0, 8).map((g) => g.href ?? null),
            }
          : undefined,
        links: [
          { href: `/sihirbaz?adim=derin&sozlesme=${s.leaseId}`, label: "Derin denetimi aç" },
          { href: `/kiraci-karnesi/${s.leaseId}`, label: "Kiracı karnesi" },
          { href: `/magazalar/${s.unitId}`, label: "Mağaza analizi" },
        ],
      };
    }
    case "en_riskli": {
      const list = flaggedStores(f).slice(0, n);
      return {
        ...base,
        title: `En riskli ${list.length} mağaza`,
        text: [list.length ? `Sıra kesin bulgu, tahmini kira etkisi ve karne puanına göredir. İlk sırada ${storeName(list[0])}: ${list[0].signals[0] ? explainSignal(list[0].signals[0]) : list[0].reason}` : "Seçili AVM'lerde işaretli mağaza yok."],
        table: { columns: storeCols, rows: list.map(storeRow), hrefs: list.map((s) => `/sihirbaz?adim=derin&sozlesme=${s.leaseId}`) },
        links: [{ href: "/denetim", label: "Denetim masası" }, { href: "/sihirbaz?adim=plan", label: "Denetim planı önerisi" }],
      };
    }
    case "kayip": {
      const src = [...f.bySource].sort((a, b) => b.rentEffect - a.rentEffect);
      return {
        ...base,
        title: "Tahmini kira etkisi",
        text: [
          `İşaretli mağazaların son 12 aydaki tahmini kira etkisi toplam ${tl(f.totals.rentEffect)}; tahmini eksik beyan ${tl(f.totals.turnoverEffect)}. Son analiz ayında (${f.riskMonth ? formatMonth(f.riskMonth) : "—"}) risk puanı 30 ve üstü mağazaların kira etkisi ${tl(f.kpi.flaggedRentLoss)}.`,
          "Tutarlar tahminidir; kesin bulgu taşıyanlar belgeye dayanır, diğerleri belge talebi ve saha testiyle doğrulanmalıdır.",
        ],
        table: { columns: [{ key: "src", label: "Kontrol kaynağı" }, { key: "stores", label: "Mağaza", numeric: true }, { key: "effect", label: "Kira etkisi", numeric: true }], rows: src.map((x) => ({ src: x.label, stores: String(x.stores), effect: tl(x.rentEffect) })) },
        links: [{ href: "/kiraci-karnesi", label: "Kiracı karnesi" }],
      };
    }
    case "beyan": {
      const list = f.stores.filter((s) => s.missing || s.late).sort((a, b) => b.missing - a.missing || b.late - a.late).slice(0, Math.max(n, 10));
      return {
        ...base,
        title: "Geç ya da verilmeyen beyanlar",
        text: [`Son 12 ayda toplam ${f.totals.missingDecl} aylık beyan verilmedi, ${f.totals.lateDecl} beyan süresinden sonra geldi. ${formatMonth(f.month)} için ${f.kpi.expected} beyandan ${f.kpi.declared} beyan alındı.`],
        table: {
          columns: [{ key: "store", label: "Mağaza" }, { key: "mall", label: "AVM" }, { key: "missing", label: "Verilmeyen", numeric: true }, { key: "late", label: "Geç", numeric: true }, { key: "action", label: "Öneri" }],
          rows: list.map((s) => ({ store: `${s.brand} · ${s.unit}`, mall: s.mall, missing: String(s.missing), late: String(s.late), action: s.missing ? "Beyanı iste, cezayı uygula" : "Geç beyan cezasını uygula" })),
          hrefs: list.map((s) => `/kiraci-karnesi/${s.leaseId}`),
        },
        links: [{ href: "/beyanlar", label: "Beyan takibi" }, { href: "/sihirbaz?adim=yazisma", label: "Belge talebi taslağı" }],
      };
    }
    case "odeme": {
      const list = f.stores.filter((s) => s.overdue > 0).sort((a, b) => b.overdue30 - a.overdue30 || b.overdue - a.overdue).slice(0, Math.max(n, 10));
      return {
        ...base,
        title: "Vadesi geçen kira",
        text: [`Vadesi geçmiş kira bakiyesi ${tl(f.totals.overdue)}; 30 günü aşan kısım ${tl(f.totals.overdue30)}. İşyeri kirasında 30 gün süreli ödeme ihtarı (TBK 315) tahliyeye dayanak olabilir; ihtarname avukat incelemesinden geçmelidir.`],
        table: {
          columns: [{ key: "store", label: "Mağaza" }, { key: "overdue", label: "Açık bakiye", numeric: true }, { key: "o30", label: "30 günü aşan", numeric: true }, { key: "days", label: "En eski (gün)", numeric: true }],
          rows: list.map((s) => ({ store: `${s.brand} · ${s.unit}`, overdue: tl(s.overdue), o30: s.oldestOverdueDays > 30 ? tl(s.overdue30) : "—", days: String(s.oldestOverdueDays) })),
          hrefs: list.map((s) => `/hukuki?sozlesme=${s.leaseId}`),
        },
        links: [{ href: "/hukuki", label: "Hukuki takip" }],
      };
    }
    case "ayrilma": {
      const list = [...f.stores].sort((a, b) => b.churn - a.churn).filter((s) => s.churn >= 15).slice(0, Math.max(n, 8));
      return {
        ...base,
        title: "Ayrılma riski",
        text: [`${f.totals.churnHigh} mağazada önümüzdeki 12 ay için ayrılma olasılığı %30'un üzerinde. Olasılık kira/ciro oranı, ciro eğilimi, m² verimi, ödeme gecikmesi ve sözleşme bitişinden hesaplanır.`],
        table: {
          columns: [{ key: "store", label: "Mağaza" }, { key: "churn", label: "Olasılık", numeric: true }, { key: "ocr", label: "Kira/ciro", numeric: true }, { key: "yoy", label: "Ciro (12 ay)", numeric: true }, { key: "exp", label: "Bitişe (ay)", numeric: true }],
          rows: list.map((s) => ({ store: `${s.brand} · ${s.unit}`, churn: formatPercent(s.churn / 100, 0), ocr: formatPercent(s.ocr), yoy: formatPercent(s.yoy12, 1, true), exp: String(Math.max(0, s.monthsToExpiry)) })),
          hrefs: list.map((s) => `/kiraci-karnesi/${s.leaseId}`),
        },
        links: [{ href: "/kiraci-karnesi", label: "Kiracı karnesi" }],
      };
    }
    case "z_eksik":
      return {
        ...base,
        title: "Z raporu gelmeyen mağazalar",
        text: [f.zMissing.length ? `${formatMonth(f.month)} ayında belge protokolü olan ${f.zMissing.length} mağazadan hiç Z raporu gelmedi. Bu mağazalarda beyan belgeyle doğrulanamıyor.` : "Belge protokolü olan tüm mağazalardan Z raporu geliyor."],
        table: f.zMissing.length
          ? { columns: [{ key: "store", label: "Mağaza" }, { key: "mall", label: "AVM" }, { key: "pos", label: "POS kaydı" }, { key: "decl", label: "Beyan" }], rows: f.zMissing.map((z) => ({ store: `${z.brand} · ${z.code}`, mall: z.mall, pos: z.has_pos ? "Var" : "Yok", decl: z.declared ? "Verildi" : "Yok" })), hrefs: f.zMissing.map((z) => `/magazalar/${z.unit_id}`) }
          : undefined,
        links: [{ href: "/panel", label: "Genel bakış" }],
      };
    case "kategori": {
      const cats = it.category ? f.byCategory.filter((c) => c.category.toLocaleLowerCase("tr") === it.category!.toLocaleLowerCase("tr")) : f.byCategory;
      const list = it.category ? f.stores.filter((s) => s.categoryName.toLocaleLowerCase("tr") === it.category!.toLocaleLowerCase("tr")) : [];
      return {
        ...base,
        title: it.category ? `${it.category} kategorisi` : "Kategoriler",
        text: [it.category && cats[0] ? `${cats[0].stores} mağaza, son 12 ay ciro ${tl(cats[0].turnover12)}, ortalama karne puanı ${cats[0].avgScore}; ${cats[0].flagged} mağaza işaretli.` : `${f.byCategory.length} kategori. Ortalama karne puanı en düşük kategori ${[...f.byCategory].sort((a, b) => a.avgScore - b.avgScore)[0]?.category ?? "—"}.`],
        table: list.length
          ? { columns: storeCols, rows: list.map(storeRow), hrefs: list.map((s) => `/sihirbaz?adim=derin&sozlesme=${s.leaseId}`) }
          : { columns: [{ key: "cat", label: "Kategori" }, { key: "stores", label: "Mağaza", numeric: true }, { key: "turnover", label: "Ciro (12 ay)", numeric: true }, { key: "score", label: "Ort. karne", numeric: true }, { key: "flagged", label: "İşaretli", numeric: true }], rows: cats.map((c) => ({ cat: c.category, stores: String(c.stores), turnover: tl(c.turnover12), score: String(c.avgScore), flagged: String(c.flagged) })) },
        links: [{ href: "/raporlar?kirilim=kategori", label: "Dönem raporları" }],
      };
    }
    case "ne_yapmali": {
      const acts = portfolioActions(f);
      const narr = await narrate({ userId: user.id, task: "AVM yönetimine 'ne yapmalıyız' sorusunun cevabını öncelik sırasıyla, her eylem bir cümle olacak biçimde yaz.", facts: { eylemler: acts, ozet: f.totals }, fallback: acts.map((a, i) => `${i + 1}. ${a.title}: ${a.detail}.`).join("\n"), names: f.stores.map((s) => s.brand) });
      return { ...base, by: narr.by, note: narr.note ?? note, title: "Önerilen eylemler", text: narr.text.split(/\n+/), links: acts.slice(0, 4).map((a) => ({ href: a.href, label: a.title })) };
    }
    case "notlar":
      return {
        ...base,
        title: "Karne notu dağılımı",
        text: [`${f.totals.leases} sözleşme: A ${f.grades.A}, B ${f.grades.B}, C ${f.grades.C}, D ${f.grades.D}, E ${f.grades.E}. D ve E notlu ${f.grades.D + f.grades.E} mağaza müdahale gerektiriyor.`],
        links: [{ href: "/kiraci-karnesi", label: "Kiracı karnesi" }],
      };
    case "plan": {
      const p = buildPlan(f.stores);
      return {
        ...base,
        title: "Denetim planı önerisi",
        text: [`${p.lines.length} mağaza için toplam ${formatNumber(p.totalDays, 1)} adam-gün iş öneriliyor; beklenen geri kazanım ${tl(p.expected)}. Kesin bulgular ilk sırada, ardından geri kazanım / iş yükü oranına göre.`],
        table: {
          columns: [{ key: "store", label: "Mağaza" }, { key: "action", label: "İş" }, { key: "days", label: "Adam-gün", numeric: true }, { key: "exp", label: "Beklenen", numeric: true }, { key: "q", label: "Çeyrek" }],
          rows: p.lines.slice(0, Math.max(n, 10)).map((l) => ({ store: `${l.store.brand} · ${l.store.unit}`, action: l.label, days: formatNumber(l.days, 1), exp: tl(l.expected), q: `Ç${l.quarter}` })),
        },
        links: [{ href: "/sihirbaz?adim=plan", label: "Planın tamamı" }, { href: "/denetim-plani", label: "Denetim planı" }],
      };
    }
    case "ozet": {
      const sum = executiveSummary(f);
      const narr = await narrate({ userId: user.id, task: "Yönetici özetini 3 kısa paragrafta yaz.", facts: { kpi: f.kpi, toplamlar: f.totals, notlar: f.grades, kaynaklar: f.bySource }, fallback: [sum.headline, ...sum.paragraphs].join("\n\n"), names: f.stores.map((s) => s.brand) });
      return { ...base, by: narr.by, note: narr.note ?? note, title: "Genel durum", text: narr.text.split(/\n{2,}/), links: [{ href: "/sihirbaz?adim=ozet", label: "Yönetici özeti" }, { href: "/sihirbaz?adim=rapor", label: "Rapor ve sunum" }] };
    }
    case "sorgu":
      return queryAnswer(user, mallIds, question, base);
    default:
      return {
        ...base,
        title: "Bu soruyu anlayamadım",
        text: ["Mağaza adı, risk, kira kaybı, beyan, ödeme, ayrılma riski, kategori ya da ciro göstergeleriyle ilgili bir soru deneyin. Örnekler:", ...WIZARD_EXAMPLES.slice(0, 5).map((e) => `• ${e}`)],
        links: [],
      };
  }
}

/** Gösterge sorgusu: "Soru sor" sorgu planı ile. */
async function queryAnswer(user: AuthUser, mallIds: number[], question: string, base: Pick<WizardAnswer, "question" | "intent" | "intentLabel" | "by" | "note">): Promise<WizardAnswer> {
  const lastMonth = await lastClosedMonth(user, mallIds);
  if (!lastMonth) return { ...base, title: "Henüz beyan verisi yok", text: ["Kiracılar aylık beyan verdikçe sorular yanıtlanır."], links: [] };
  const names = await withScope(user.scope, async (tx) => ({
    categories: (await rows<{ name: string }>(tx, sql`select distinct c.name from categories c join brands b on b.category_id = c.id order by 1`)).map((r) => r.name),
    malls: (await rows<{ name: string }>(tx, sql`select name from malls m where ${mallIn("m.id", mallIds)} order by 1`)).map((r) => r.name),
  }));
  let plan = assistantMode() === "claude" ? ((await planWithClaude(question, { userId: user.id, ...names, lastMonth })).plan ?? null) : null;
  plan ??= parseQuestionDemo(question, names);
  if (!plan || plan.unsupported) return { ...base, title: "Bu soru verilerle yanıtlanamıyor", text: [plan?.unsupported ?? "Ciro, m² verimi, risk, kira etkisi, geç beyan ya da kira/ciro oranı içeren bir soru deneyin."], links: [] };
  const a = await executePlan(user, mallIds, plan, lastMonth);
  const unit = METRICS[plan.metric].unit;
  const fmt = (v: number | null) => (v == null ? "—" : unit === "tl" ? formatTL(v) : unit === "oran" ? formatPercent(v) : formatNumber(v, unit === "puan" ? 0 : 0));
  const cmp = !!a.range.cmpFrom;
  const first = a.rows[0];
  return {
    ...base,
    title: plan.title,
    text: [
      first
        ? plan.grain === "ay"
          ? `${periodText(a.range.from, a.range.to)} dönemi, ${a.rows.length} ay.`
          : `En başta ${first.label}: ${fmt(first.value)}${first.deltaPct != null ? ` (${formatPercent(first.deltaPct, 1, true)})` : ""}. Dönem: ${periodText(a.range.from, a.range.to)}.${a.total > a.rows.length ? ` ${possessive(String(a.total))} ilk ${a.rows.length} satırı gösteriliyor.` : ""}`
        : "Bu ölçütlere uyan veri yok.",
      ...(cmp && /d[uü]ş/i.test(question) && a.rows.length && a.rows.every((r) => r.deltaPct != null && r.deltaPct > 0) ? ["Kıyas döneminde düşüş gösteren satır yok; en az artanlar listeleniyor."] : []),
    ],
    table: {
      columns: [{ key: "label", label: plan.grain === "ay" ? "Ay" : "Satır" }, { key: "value", label: METRICS[plan.metric].label, numeric: true }, ...(cmp ? [{ key: "cmp", label: "Kıyas", numeric: true }, { key: "chg", label: "Değişim", numeric: true }] : [])],
      rows: a.rows.map((r) => ({ label: plan.grain === "ay" ? formatMonth(r.key) : r.label, value: fmt(r.value), cmp: fmt(r.cmp), chg: formatPercent(r.deltaPct, 1, true) })),
      hrefs: a.rows.map((r) => (plan.grain === "kiraci" ? `/magazalar/${r.key.split("-")[0]}` : null)),
    },
    links: [{ href: `/asistan?q=${encodeURIComponent(question)}`, label: "Soru sor ekranında aç" }],
  };
}
