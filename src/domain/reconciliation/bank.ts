/**
 * Banka ekstresi mutabakatı.
 *
 * - POS: Banka hesabına geçen üye işyeri tahsilatı (brüt = net + komisyon) işlem gününe göre Z raporundaki
 *   kart satışıyla gün gün eşleştirilir. Valör tarihinden işlem gününe dönüş için ekstredeki işlem tarihi,
 *   yoksa kullanıcının verdiği valör gün sayısı kullanılır.
 * - Nakit: Z raporundaki nakit satış bankaya yatırılan nakitle kıyaslanır. Yatırılan nakit Z nakdinden
 *   fazlaysa kayıt dışı nakit satış vardır; düzenli büyük açık ve eşik altına bölünmüş yatırmalar işaretlenir.
 * - Başka vergi numarası: Ekstrede üye işyeri VKN'si kiracınınkinden farklı POS tahsilatı varsa ciro başka
 *   şirkete akıyordur.
 *
 * Desteklenen biçimler: MT940 (SWIFT) ve başlıklı CSV (Excel'den "CSV olarak kaydet").
 */
import { addDays, monthStart } from "@/lib/dates";

export type BankLineKind = "pos" | "nakit" | "komisyon" | "diger";

export type BankLine = {
  txnDate: string;
  valueDate: string;
  kind: BankLineKind;
  amount: number; // hesaba geçen tutar (+ alacak)
  commission: number; // POS komisyonu (pozitif)
  terminalId: string | null;
  merchantTaxNo: string | null;
  description: string;
  transactionRef?: string | null;
};

type StatementLine = BankLine & { bank: string | null; documentId: number };

/** Kimlik yoksa farklı ekstrelerdeki aynı satırı tekilleştir, bir dosyadaki eşit tutarlı hareketleri koru. */
export function distinctStatementLines<T extends StatementLine>(lines: T[]): T[] {
  const seen = new Map<string, Set<number>>();
  const occurrences = new Map<number, Map<string, number>>();
  return lines.filter((line) => {
    const bank = fold(line.bank?.trim() ?? "");
    const ref = line.transactionRef?.trim();
    const signature = JSON.stringify([bank, line.txnDate, line.valueDate, line.kind, line.amount, line.commission,
      line.terminalId, line.merchantTaxNo, fold(line.description.trim()).replace(/\s+/g, " ")]);
    const document = occurrences.get(line.documentId) ?? new Map<string, number>();
    occurrences.set(line.documentId, document);
    const count = (document.get(signature) ?? 0) + 1;
    document.set(signature, count);
    const key = ref ? JSON.stringify([bank, line.txnDate, line.terminalId, line.merchantTaxNo, ref]) : signature;
    const ordinals = seen.get(key) ?? new Set<number>();
    const ordinal = ref ? 1 : count;
    if (ordinals.has(ordinal)) return false;
    ordinals.add(ordinal);
    seen.set(key, ordinals);
    return true;
  });
}

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/İ/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Açıklamadan satır türü. */
export function classify(description: string, amount: number): BankLineKind {
  const d = fold(description);
  if (/komisyon|hizmet bedeli|blokaj ucreti/.test(d)) return "komisyon";
  if (amount > 0 && /(pos|uye isyeri|uye is yeri|uiy|kredi karti tahsilat|vpos|sanal pos|batch)/.test(d)) return "pos";
  if (amount > 0 && /(nakit|para yatir|atm yatir|kasa yatir|yatirilan|hasilat yatir|cash)/.test(d)) return "nakit";
  return "diger";
}

/** "1.234,56", "1234.56", "-1 234,56" biçimlerini sayıya çevirir. */
export function parseAmount(raw: string): number {
  let s = raw.trim().replace(/\s|TL|₺|TRY/gi, "");
  if (!s) return NaN;
  // Eksi başta ("-1.234,56"), sonda ("1.234,56-", bazı banka dökümleri) ya da parantez içinde olabilir.
  const neg = /^-|-$/.test(s) || /^\(.*\)$/.test(s);
  s = s.replace(/[()+-]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // 2.500 → binlik ayırıcı
  const v = Number(s);
  return neg ? -v : v;
}

/** "16.12.2026", "16/12/2026", "2026-12-16", "261216" (MT940) → ISO. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (m) return `20${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (q && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else q = !q;
    } else if (c === sep && !q) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

const HEADER_KEYS: Record<keyof Omit<BankLine, "kind"> | "kind" | "credit" | "debit", RegExp> = {
  txnDate: /^(islem tarihi|tarih|islem t)/,
  valueDate: /^(valor|valor tarihi|deger tarihi)/,
  description: /^(aciklama|islem aciklamasi|detay)/,
  amount: /^(tutar|islem tutari|net tutar|miktar)/,
  credit: /^(alacak|giris)/,
  debit: /^(borc|cikis)/,
  commission: /^(komisyon|kesinti)/,
  terminalId: /^(terminal|terminal no|uye isyeri no|isyeri no)/,
  merchantTaxNo: /^(vkn|vergi no|uye isyeri vkn|tckn\/vkn)/,
  transactionRef: /^(islem (no|numarasi|referansi)|referans|dekont no|transaction id)/,
  kind: /^(tur|islem turu|tip)/,
};

/** Başlıklı CSV. Ayırıcı (; , sekme) kendiliğinden bulunur. */
export function parseBankCsv(text: string, opts: { valueLagDays?: number } = {}): { lines: BankLine[]; errors: string[] } {
  const rows = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (rows.length < 2) return { lines: [], errors: ["Dosyada başlık ve en az bir satır olmalı."] };
  const sep = [";", "\t", ","].sort((a, b) => rows[0].split(b).length - rows[0].split(a).length)[0];
  const header = splitCsvLine(rows[0], sep).map(fold);
  const col = (k: keyof typeof HEADER_KEYS) => header.findIndex((h) => HEADER_KEYS[k].test(h));
  const idx = Object.fromEntries((Object.keys(HEADER_KEYS) as (keyof typeof HEADER_KEYS)[]).map((k) => [k, col(k)])) as Record<keyof typeof HEADER_KEYS, number>;
  const errors: string[] = [];
  if (idx.txnDate < 0 && idx.valueDate < 0) errors.push("Tarih sütunu bulunamadı (İşlem tarihi veya Valör).");
  if (idx.amount < 0 && idx.credit < 0) errors.push("Tutar sütunu bulunamadı (Tutar veya Alacak).");
  if (errors.length) return { lines: [], errors };
  const lines: BankLine[] = [];
  rows.slice(1).forEach((r, i) => {
    const c = splitCsvLine(r, sep);
    const get = (k: keyof typeof HEADER_KEYS) => (idx[k] >= 0 ? (c[idx[k]] ?? "") : "");
    const txn = parseDate(get("txnDate"));
    const val = parseDate(get("valueDate"));
    const amount = idx.amount >= 0 ? parseAmount(get("amount")) : parseAmount(get("credit") || "0") - (idx.debit >= 0 ? parseAmount(get("debit") || "0") || 0 : 0);
    if ((!txn && !val) || !Number.isFinite(amount)) {
      errors.push(`${i + 2}. satır okunamadı`);
      return;
    }
    const description = get("description");
    const typeCell = fold(get("kind"));
    const kind: BankLineKind = /pos/.test(typeCell) ? "pos" : /nakit/.test(typeCell) ? "nakit" : /komisyon/.test(typeCell) ? "komisyon" : classify(`${typeCell} ${description}`, amount);
    const commission = Math.abs(parseAmount(get("commission") || "0") || 0);
    lines.push({
      txnDate: txn ?? addDays(val!, -(opts.valueLagDays ?? 1)),
      valueDate: val ?? txn!,
      kind,
      amount,
      commission,
      terminalId: get("terminalId") || null,
      merchantTaxNo: get("merchantTaxNo").replace(/\D/g, "") || null,
      description,
      transactionRef: get("transactionRef").slice(0, 160) || null,
    });
  });
  return { lines, errors: errors.slice(0, 20) };
}

/**
 * MT940 işlem tarihi (MMDD) valörün yılını taşımaz: valör yeni yıla geçmişse (31.12 işlem, 02.01 valör) işlem bir önceki
 * yıla aittir; tersi (işlem ocak, valör aralık) olağan değildir ama simetrik ele alınır.
 */
export function entryDate(valueDate: string, mmdd: string): string {
  const year = Number(valueDate.slice(0, 4));
  const vMonth = Number(valueDate.slice(5, 7));
  const eMonth = Number(mmdd.slice(0, 2));
  const y = eMonth - vMonth > 6 ? year - 1 : vMonth - eMonth > 6 ? year + 1 : year;
  return `${y}-${mmdd.slice(0, 2)}-${mmdd.slice(2, 4)}`;
}

/**
 * MT940: :61: satırı YYMMDD[MMDD]C|D[RC]tutar…, :86: açıklama. İşlem tarihi yoksa valörden
 * `valueLagDays` gün geri gidilir. Açıklamadaki "VKN 1234567890" ve "TERM T123" kalıpları okunur.
 */
export function parseMt940(text: string, opts: { valueLagDays?: number } = {}): { lines: BankLine[]; errors: string[] } {
  const lines: BankLine[] = [];
  const errors: string[] = [];
  const blocks = text.replace(/\r/g, "").split(/\n(?=:\d{2}[A-Z]?:)/);
  let pending: { value: string; entry: string | null; amount: number; transactionRef: string | null } | null = null;
  const flush = (desc: string) => {
    if (!pending) return;
    const txn = pending.entry ? entryDate(pending.value, pending.entry) : addDays(pending.value, -(opts.valueLagDays ?? 1));
    const vkn = desc.match(/VKN[:\s]*(\d{10,11})/i)?.[1] ?? null;
    const term = desc.match(/TERM(?:INAL)?[:\s]*([A-Z0-9]{2,})/i)?.[1] ?? null;
    const commission = Math.abs(parseAmount(desc.match(/KOM(?:ISYON)?[:\s]*([\d.,]+)/i)?.[1] ?? "0") || 0);
    lines.push({ txnDate: txn, valueDate: pending.value, kind: classify(desc, pending.amount), amount: pending.amount, commission, terminalId: term, merchantTaxNo: vkn, description: desc.trim(), transactionRef: pending.transactionRef });
    pending = null;
  };
  for (const b of blocks) {
    const tag = b.match(/^:(\d{2}[A-Z]?):/)?.[1];
    const body = b.replace(/^:\d{2}[A-Z]?:/, "");
    if (tag === "61") {
      flush("");
      const m = body.match(/^(\d{6})(\d{4})?(R?[CD])[A-Z]?([\d,]+)/);
      if (!m) {
        errors.push(`:61: satırı okunamadı: ${body.slice(0, 30)}`);
        continue;
      }
      const value = parseDate(m[1])!;
      const amt = parseAmount(m[4]);
      const bankRef = body.split("\n")[0].match(/\/\/([^\s/]{1,16})/)?.[1] ?? null;
      pending = { value, entry: m[2] ?? null, amount: m[3].endsWith("D") ? -amt : amt, transactionRef: bankRef };
    } else if (tag === "86") flush(body.replace(/\n/g, " "));
  }
  flush("");
  if (!lines.length && !errors.length) errors.push("MT940 dosyasında hareket (:61:) bulunamadı.");
  return { lines, errors };
}

export function parseBankFile(text: string, opts: { valueLagDays?: number } = {}) {
  return /:61:/.test(text) && /:20:|:25:/.test(text) ? { format: "MT940" as const, ...parseMt940(text, opts) } : { format: "CSV" as const, ...parseBankCsv(text, opts) };
}

/* ------------------------------------------------------------------ */
/* Mutabakat                                                           */
/* ------------------------------------------------------------------ */

export type ZDay = { date: string; card: number; cash: number; other: number };

/** `unmatched`: valör penceresindeki Z kartıyla açıklanamayan banka tutarı (fazla sayılan kısım). */
export type PosDay = { date: string; zCard: number; bankGross: number; diff: number; covered: boolean; unmatched: number };

/**
 * Gün gün POS mutabakatı (Z kart satışı KDV dahil, banka brüt = tahsilat + komisyon). `onlyZDays`: Z raporu olmayan günlerin tahsilatı fazla sayılmaz (beyan o günleri zaten kapsar;
 * Z'si eksik gün "Z'de olmayan satış" kanıtı değildir), ayda `uncovered` olarak ayrıca gösterilir.
 */
export function reconcilePos(lines: BankLine[], z: ZDay[], opts: { tolerance?: number; ownTaxNo?: string; onlyZDays?: boolean; windowDays?: number } = {}) {
  const bank = new Map<string, number>();
  const foreign = new Map<string, { amount: number; days: Set<string>; terminals: Set<string> }>();
  const own = (opts.ownTaxNo ?? "").replace(/\D/g, "");
  for (const l of lines) {
    if (l.kind !== "pos") continue;
    const gross = l.amount + l.commission;
    if (own && l.merchantTaxNo && l.merchantTaxNo !== own) {
      // Başka şirkete kayıtlı terminal: Z ile değil, ayrı bulgu olarak raporlanır
      const f = foreign.get(l.merchantTaxNo) ?? { amount: 0, days: new Set<string>(), terminals: new Set<string>() };
      f.amount += gross;
      f.days.add(l.txnDate);
      if (l.terminalId) f.terminals.add(l.terminalId);
      foreign.set(l.merchantTaxNo, f);
      continue;
    }
    bank.set(l.txnDate, (bank.get(l.txnDate) ?? 0) + gross);
  }
  const zMap = new Map(z.map((d) => [d.date, d]));
  const dates = [...new Set([...bank.keys()])].sort();
  const tol = opts.tolerance ?? 0.01;
  // Valör kayması (F1): kartlı satış bankaya birkaç gün sonra (hafta sonu, ay sonu) yansıyabilir. Her banka tutarı önce son
  // `windowDays` gündeki karşılanmamış Z kartını tüketir; yalnız açıklanamayan kalan fazla sayılır. Ay sınırını da aşar.
  const window = opts.windowDays ?? 3;
  const pending: { date: string; left: number }[] = [];
  const unmatched = new Map<string, number>();
  for (const d of [...new Set([...bank.keys(), ...zMap.keys()])].sort()) {
    const zc = zMap.get(d)?.card ?? 0;
    if (zc > 0) pending.push({ date: d, left: zc });
    const earliest = addDays(d, -window);
    while (pending.length && (pending[0].date < earliest || pending[0].left <= 0.005)) pending.shift();
    let b = bank.get(d) ?? 0;
    for (const p of pending) {
      if (b <= 0) break;
      const take = Math.min(p.left, b);
      p.left -= take;
      b -= take;
    }
    if (bank.has(d)) unmatched.set(d, b);
  }
  const days: PosDay[] = dates.map((d) => {
    const zd = zMap.get(d);
    const zc = zd?.card ?? 0;
    const b = bank.get(d) ?? 0;
    return { date: d, zCard: r2(zc), bankGross: r2(b), diff: r2(b - zc), covered: !!zd, unmatched: r2(unmatched.get(d) ?? 0) };
  });
  const counted = (d: PosDay) => !opts.onlyZDays || d.covered;
  const isOver = (d: PosDay) => counted(d) && d.unmatched > Math.max(50, d.bankGross * tol);
  const over = days.filter(isOver);
  const byMonth = new Map<string, { zCard: number; bank: number; over: number; days: number; uncovered: number }>();
  for (const d of days) {
    const k = monthStart(d.date);
    const v = byMonth.get(k) ?? { zCard: 0, bank: 0, over: 0, days: 0, uncovered: 0 };
    v.zCard += d.zCard;
    v.bank += d.bankGross;
    v.days++;
    if (isOver(d)) v.over += d.unmatched;
    if (!counted(d)) v.uncovered += d.bankGross;
    byMonth.set(k, v);
  }
  return {
    days,
    overDays: over.length,
    overAmount: r2(over.reduce((s, d) => s + d.unmatched, 0)),
    months: [...byMonth].map(([month, v]) => ({ month, zCard: r2(v.zCard), bank: r2(v.bank), over: r2(v.over), days: v.days, uncovered: r2(v.uncovered) })),
    foreign: [...foreign].map(([taxNo, f]) => ({ taxNo, amount: r2(f.amount), days: f.days.size, terminals: [...f.terminals] })),
  };
}

/**
 * Nakit izi: aylık Z nakit satışı ile yatırılan nakit. Bölünmüş yatırma: aynı gün 2+ yatırma ve her biri
 * yaygın bildirim eşiklerinin (`thresholds`) %10 altında.
 */
export function reconcileCash(lines: BankLine[], z: ZDay[], opts: { thresholds?: number[] } = {}) {
  const thresholds = opts.thresholds ?? [50_000, 100_000, 250_000];
  const dep = lines.filter((l) => l.kind === "nakit" && l.amount > 0);
  const byMonth = new Map<string, { zCash: number; deposits: number; count: number }>();
  for (const d of z) {
    const k = monthStart(d.date);
    const v = byMonth.get(k) ?? { zCash: 0, deposits: 0, count: 0 };
    v.zCash += d.cash;
    byMonth.set(k, v);
  }
  for (const l of dep) {
    const k = monthStart(l.txnDate);
    const v = byMonth.get(k) ?? { zCash: 0, deposits: 0, count: 0 };
    v.deposits += l.amount;
    v.count++;
    byMonth.set(k, v);
  }
  const depMonths = new Set(dep.map((l) => monthStart(l.txnDate)));
  const months = [...byMonth]
    .filter(([m]) => depMonths.has(m))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, zCash: r2(v.zCash), deposits: r2(v.deposits), count: v.count, ratio: v.zCash > 0 ? Math.round((v.deposits / v.zCash) * 1000) / 1000 : null }));
  const byDay = new Map<string, number[]>();
  for (const l of dep) byDay.set(l.txnDate, [...(byDay.get(l.txnDate) ?? []), l.amount]);
  const structuring = [...byDay]
    .filter(([, amts]) => amts.length >= 2 && amts.filter((a) => thresholds.some((t) => a >= t * 0.9 && a < t)).length >= 2)
    .map(([date, amts]) => ({ date, count: amts.length, total: r2(amts.reduce((s, a) => s + a, 0)) }));
  const excess = months.filter((m) => m.zCash > 0 && m.deposits > m.zCash * 1.02);
  const shortfall = months.filter((m) => m.ratio != null && m.ratio < 0.5);
  return { months, structuring, excess, shortfall };
}

const r2 = (x: number) => Math.round(x * 100) / 100;
