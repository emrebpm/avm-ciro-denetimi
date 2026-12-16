/**
 * Bildirim metinleri: haftalık özet e-postası ve kiracıya beyan hatırlatması.
 * Saf işlevler: veri sunucuda toplanır, burada metne ve HTML'e çevrilir (önizleme ve gönderim aynı çıktıyı kullanır).
 */

export type DigestTone = "kritik" | "uyari" | "bilgi";

export type DigestItem = {
  key: string;
  count: number;
  /** Başlık; {n} sayıyla değişir. */
  title: string;
  /** Kısa ayrıntı (ör. ilk üç kiracı). */
  detail?: string;
  href: string;
  tone: DigestTone;
};

export type WeeklyDigest = {
  userName: string;
  malls: string[];
  from: string; // YYYY-AA-GG (dahil)
  to: string; // YYYY-AA-GG (dahil)
  risky: number;
  missing: number;
  items: DigestItem[];
  kpi?: { label: string; value: string; note?: string } | null;
};

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** "7–13 Aralık 2026" / "28 Kasım – 4 Aralık 2026". */
export function weekRangeLabel(from: string, to: string): string {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  if (fy === ty && fm === tm) return `${fd}–${td} ${MONTHS[tm - 1]} ${ty}`;
  if (fy === ty) return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]} ${ty}`;
  return `${fd} ${MONTHS[fm - 1]} ${fy} – ${td} ${MONTHS[tm - 1]} ${ty}`;
}

/** "18 Aralık 2026" */
export const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

/** ISO hafta anahtarı (yinelenen gönderimi önlemek için): 2026-H51. */
export function isoWeekKey(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // haftanın perşembesi
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-H${String(week).padStart(2, "0")}`;
}

/** "Bu hafta 3 kiracı riskli, 2 beyan eksik" */
export function digestHeadline(d: Pick<WeeklyDigest, "risky" | "missing" | "items">): string {
  const parts: string[] = [];
  if (d.risky) parts.push(`${d.risky} kiracı riskli`);
  if (d.missing) parts.push(`${d.missing} beyan eksik`);
  if (parts.length) return `Bu hafta ${parts.join(", ")}`;
  return d.items.length ? "Bu hafta bakmanız gereken işler var" : "Bu hafta bekleyen önemli iş yok";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fill = (s: string, n: number) => s.replace("{n}", String(n));

const TONE: Record<DigestTone, { bar: string; label: string }> = {
  kritik: { bar: "#b42318", label: "Öncelikli" },
  uyari: { bar: "#9a6700", label: "Takip" },
  bilgi: { bar: "#181878", label: "Bilgi" },
};

/**
 * E-posta HTML'i: tablo düzeni ve satır içi stil (e-posta istemcileri CSS dosyası okumaz).
 * Her satır tek tıkla ilgili ekrana gider.
 */
export function renderDigestEmail(d: WeeklyDigest, opts: { baseUrl: string; settingsUrl?: string }): { subject: string; html: string; text: string } {
  const base = opts.baseUrl.replace(/\/$/, "");
  const link = (href: string) => (href.startsWith("http") ? href : `${base}${href}`);
  const headline = digestHeadline(d);
  const range = weekRangeLabel(d.from, d.to);
  const subject = `${headline} · Haftalık özet ${range}`;

  const rows = d.items
    .map((it) => {
      const tone = TONE[it.tone];
      return `<tr><td style="padding:0 0 10px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dfe1e8;border-left:4px solid ${tone.bar};border-radius:4px;background:#ffffff">
<tr><td style="padding:12px 14px;font:14px/1.4 Arial,Helvetica,sans-serif;color:#1b1c2b">
<div style="font-size:11px;font-weight:bold;letter-spacing:.04em;text-transform:uppercase;color:${tone.bar}">${tone.label}</div>
<div style="margin-top:2px;font-size:15px;font-weight:bold">${esc(fill(it.title, it.count))}</div>
${it.detail ? `<div style="margin-top:3px;color:#5b5f73;font-size:13px">${esc(it.detail)}</div>` : ""}
</td><td align="right" style="padding:12px 14px;white-space:nowrap"><a href="${esc(link(it.href))}" style="display:inline-block;padding:7px 12px;background:#181878;color:#ffffff;text-decoration:none;border-radius:4px;font:bold 13px Arial,Helvetica,sans-serif">Aç &rarr;</a></td></tr>
</table></td></tr>`;
    })
    .join("\n");

  const empty = `<tr><td style="padding:14px;border:1px solid #dfe1e8;border-radius:4px;background:#ffffff;font:14px Arial,Helvetica,sans-serif;color:#5b5f73">Bu hafta bekleyen önemli iş yok. İyi çalışmalar.</td></tr>`;

  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f8"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="background:#181878;padding:14px 18px;border-radius:4px 4px 0 0;font:bold 15px Arial,Helvetica,sans-serif;color:#ffffff">BPM · AVM Ciro Denetimi</td></tr>
<tr><td style="background:#ffffff;padding:18px;border:1px solid #dfe1e8;border-top:0;font:14px/1.5 Arial,Helvetica,sans-serif;color:#1b1c2b">
<div style="color:#5b5f73;font-size:13px">Haftalık özet · ${esc(range)}${d.malls.length ? ` · ${esc(d.malls.join(", "))}` : ""}</div>
<div style="margin-top:4px;font-size:20px;font-weight:bold">${esc(headline)}</div>
${d.kpi ? `<div style="margin-top:8px;color:#5b5f73;font-size:13px">${esc(d.kpi.label)}: <b style="color:#1b1c2b">${esc(d.kpi.value)}</b>${d.kpi.note ? ` (${esc(d.kpi.note)})` : ""}</div>` : ""}
</td></tr>
<tr><td style="padding:14px 0 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows || empty}
</table></td></tr>
<tr><td style="padding:8px 4px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#7a7f93">
Bu e-posta her pazartesi sabah, AVM Ciro Denetimi uygulamasındaki yetkinize göre hazırlanır. Rakamlar gönderim anındaki verilerdir.
${opts.settingsUrl ? `<br>Almak istemiyorsanız <a href="${esc(link(opts.settingsUrl))}" style="color:#181878">Hesabım</a> ekranından kapatabilirsiniz.` : ""}
</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `Haftalık özet · ${range}`,
    headline,
    d.kpi ? `${d.kpi.label}: ${d.kpi.value}${d.kpi.note ? ` (${d.kpi.note})` : ""}` : "",
    "",
    ...(d.items.length ? d.items.map((it) => `- ${fill(it.title, it.count)}${it.detail ? ` (${it.detail})` : ""}: ${link(it.href)}`) : ["Bu hafta bekleyen önemli iş yok."]),
    "",
    opts.settingsUrl ? `Almak istemiyorsanız: ${link(opts.settingsUrl)}` : "",
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");

  return { subject, html, text };
}

/* ------------------------------------------------------------------ */
/* Kiracıya beyan hatırlatması                                         */
/* ------------------------------------------------------------------ */

/** Hatırlatma aşaması: son günden 3 gün önce, son gün ve 1 gün gecikince. */
export type ReminderStage = "3_gun" | "son_gun" | "gecikti";

/** Bugün hangi aşama? Hiçbiri değilse null. */
export function reminderStage(due: string, today: string): ReminderStage | null {
  const diff = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (diff === 3) return "3_gun";
  if (diff === 0) return "son_gun";
  if (diff === -1) return "gecikti";
  return null;
}

/** Bu dönem için sıradaki hatırlatma günü (bugün dahil); hepsi geçtiyse null. */
export function nextReminderDay(due: string, today: string): { day: string; stage: ReminderStage } | null {
  const at = (n: number) => new Date(Date.parse(`${due}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const plan: [string, ReminderStage][] = [
    [at(-3), "3_gun"],
    [due, "son_gun"],
    [at(1), "gecikti"],
  ];
  const next = plan.find(([d]) => d >= today);
  return next ? { day: next[0], stage: next[1] } : null;
}

/**
 * WhatsApp şablonu "beyan_hatirlatma" (Meta'da Utility, Türkçe) üç değişken alır:
 *   Merhaba, {{1}} mağazanızın {{2}} ciro beyanı için son gün {{3}}. Beyanı AVM portalından girebilirsiniz.
 * SMS aynı metnin kısa hâlidir. Değişkenler: mağaza (marka ve birim), dönem, son gün metni.
 */
export function reminderParams(r: { brand: string; unitCode: string; periodLabel: string; due: string; stage: ReminderStage }): string[] {
  const dueText = r.stage === "gecikti" ? `${dayLabel(r.due)} idi (süre geçti)` : r.stage === "son_gun" ? `bugün (${dayLabel(r.due)})` : dayLabel(r.due);
  return [`${r.brand} ${r.unitCode}`, r.periodLabel, dueText];
}

export const WHATSAPP_TEMPLATE_TEXT = "Merhaba, {{1}} mağazanızın {{2}} ciro beyanı için son gün {{3}}. Beyanı AVM portalından girebilirsiniz.";

export function reminderText(params: string[], portalUrl: string): string {
  return `Merhaba, ${params[0]} mağazanızın ${params[1]} ciro beyanı için son gün ${params[2]}. Beyan: ${portalUrl}`;
}

/** Türkiye cep telefonu: 05xx…, 5xx…, 905xx…, +90 5xx… → +905xxxxxxxxx. Geçersizse null. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let d = input.replace(/\D/g, "");
  if (d.startsWith("0090")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = `9${d}`;
  if (d.length === 10 && d.startsWith("5")) d = `90${d}`;
  return /^905\d{9}$/.test(d) ? `+${d}` : null;
}

/** +905321234567 → +90 532 123 45 67 */
export const formatPhone = (e164: string) => e164.replace(/^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/, "+90 $1 $2 $3 $4");
