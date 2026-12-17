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
import { createHash } from "node:crypto";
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
  /** Hesap kimliği: IBAN ya da hesap numarasının maskeli izi (son 4 hane + özet), bkz. accountRefOf. */
  accountRef?: string | null;
};

type StatementLine = BankLine & { bank: string | null; documentId: number };

/**
 * Hesap numarası ya da IBAN'ın saklanan izi: açık numara tutulmaz (son 4 hane + SHA-256'nın ilk 8 hanesi). Aynı hesap
 * her ekstrede aynı izi verir, iki ayrı hesap ayrılır (B04).
 */
export function accountRefOf(raw: string | null | undefined): string | null {
  const norm = (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (norm.length < 4) return null;
  return `…${norm.slice(-4)}#${createHash("sha256").update(norm).digest("hex").slice(0, 8)}`;
}

/**
 * Farklı ekstrelerde tekrar eden hareketi bir kez sayar, bir dosyadaki eşit tutarlı ayrı hareketleri korur.
 *
 * Anahtar hesap bağlamındadır (B04): iki ayrı hesabın aynı gün, aynı açıklama ve tutarlı hareketleri ayrı kalır.
 * Hesap kimliği olmayan satır, başka bir hesabın aynı hareketiyle eşleşirse ikisinin aynı hareket olup olmadığı
 * bilinemez: eksik faturalama yönünde (tek sayılır) karar verilir ve satır `ambiguous` olarak denetçiye gösterilir.
 */
export function dedupeStatementLines<T extends StatementLine>(lines: T[]): { lines: T[]; duplicates: number; ambiguous: number; ambiguousAmount: number } {
  const seen = new Map<string, Map<number, Set<string>>>();
  const occurrences = new Map<number, Map<string, number>>();
  let duplicates = 0;
  let ambiguous = 0;
  let ambiguousAmount = 0;
  const kept = lines.filter((line) => {
    const bank = fold(line.bank?.trim() ?? "");
    const account = line.accountRef?.trim() || null;
    const ref = line.transactionRef?.trim();
    const signature = JSON.stringify([bank, line.txnDate, line.valueDate, line.kind, line.amount, line.commission,
      line.terminalId, line.merchantTaxNo, fold(line.description.trim()).replace(/\s+/g, " ")]);
    const document = occurrences.get(line.documentId) ?? new Map<string, number>();
    occurrences.set(line.documentId, document);
    const docKey = JSON.stringify([account ?? "", signature]);
    const count = (document.get(docKey) ?? 0) + 1;
    document.set(docKey, count);
    const key = ref ? JSON.stringify([bank, line.txnDate, line.terminalId, line.merchantTaxNo, ref]) : signature;
    const ordinal = ref ? 1 : count;
    const byOrdinal = seen.get(key) ?? new Map<number, Set<string>>();
    seen.set(key, byOrdinal);
    const accounts = byOrdinal.get(ordinal) ?? new Set<string>();
    byOrdinal.set(ordinal, accounts);
    const id = account ?? "";
    if (accounts.has(id)) {
      duplicates++;
      return false;
    }
    // Biri kimliksiz, diğeri kimlikli eşleşme: aynı hareket olabilir; tek sayılır ve işaretlenir.
    if (accounts.size && (!account || accounts.has(""))) {
      ambiguous++;
      ambiguousAmount += Math.abs(line.amount);
      accounts.add(id);
      return false;
    }
    accounts.add(id);
    return true;
  });
  return { lines: kept, duplicates, ambiguous, ambiguousAmount: Math.round(ambiguousAmount * 100) / 100 };
}

/** Tekrar eden hareketler çıkarılmış satırlar (bkz. dedupeStatementLines). */
export function distinctStatementLines<T extends StatementLine>(lines: T[]): T[] {
  return dedupeStatementLines(lines).lines;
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

/**
 * Açıklamadan satır türü. Alacak (pozitif) hareket POS ya da nakit belirtisi taşıyorsa tahsilattır; açıklamada komisyon
 * bilgisi geçmesi ("POS tahsilat, kom. 10 TL") onu komisyon satırı yapmaz (B05). Biçimin kendi işlem kodu varsa
 * (MT940 :61: NCHG/NCOM) o önce gelir.
 */
export function classify(description: string, amount: number, code?: string | null): BankLineKind {
  const d = fold(description);
  if (code && /^(CHG|COM)$/i.test(code)) return "komisyon";
  if (amount > 0 && /(pos|uye isyeri|uye is yeri|uiy|kredi karti tahsilat|vpos|sanal pos|batch)/.test(d)) return "pos";
  if (amount > 0 && /(nakit|para yatir|atm yatir|kasa yatir|yatirilan|hasilat yatir|cash)/.test(d)) return "nakit";
  if (/komisyon|hizmet bedeli|blokaj ucreti/.test(d)) return "komisyon";
  return "diger";
}

/**
 * "1.234,56", "1234.56", "1,234.56", "-1 234,56", "1.234,56-", "(1.234,56)" biçimlerini sayıya çevirir. Dilbilgisine
 * uymayan değer ("1-2", "1,2,3", "12a") NaN döner (B05): satır sessizce başka bir tutar olarak okunmaz.
 */
export function parseAmount(raw: string): number {
  let s = raw.trim().replace(/\s|TL|₺|TRY/gi, "");
  if (!s) return NaN;
  let neg = false;
  if (/^\(.+\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  } else if (/^[+-]/.test(s)) {
    neg = s[0] === "-";
    s = s.slice(1);
  } else if (/-$/.test(s)) {
    neg = true;
    s = s.slice(0, -1);
  }
  if (!/^\d[\d.,]*$/.test(s) || /[.,]$/.test(s)) return NaN;
  const grouped = (int: string, sep: "." | ",") => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(int);
  let v: number;
  if (s.includes(",") && s.includes(".")) {
    const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    const thou = dec === "," ? "." : ",";
    const parts = s.split(dec);
    if (parts.length !== 2 || !/^\d+$/.test(parts[1]) || !grouped(parts[0], thou)) return NaN;
    v = Number(`${parts[0].split(thou).join("")}.${parts[1]}`);
  } else if (s.includes(",")) {
    const parts = s.split(",");
    if (parts.length === 2) v = Number(`${parts[0]}.${parts[1]}`);
    else if (grouped(s, ",")) v = Number(parts.join(""));
    else return NaN;
  } else if (s.includes(".")) {
    const parts = s.split(".");
    // 2.500 → binlik ayırıcı; 2.50 → ondalık
    if (grouped(s, ".")) v = Number(parts.join(""));
    else if (parts.length === 2) v = Number(s);
    else return NaN;
  } else v = Number(s);
  if (!Number.isFinite(v)) return NaN;
  return neg ? -v : v;
}

/** Takvimde gerçekten var olan gün mü (30 Şubat değil). */
export function isCalendarDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** "16.12.2026", "16/12/2026", "2026-12-16", "261216" (MT940) → ISO. Takvimde olmayan gün (30.02.2026) null döner. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let iso: string | null = null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) iso = `${m[1]}-${m[2]}-${m[3]}`;
  else if ((m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/))) iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  else if ((m = s.match(/^(\d{2})(\d{2})(\d{2})$/))) iso = `20${m[1]}-${m[2]}-${m[3]}`;
  return iso && isCalendarDate(iso) ? iso : null;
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

const HEADER_KEYS: Record<keyof Omit<BankLine, "kind"> | "kind" | "credit" | "debit" | "currency", RegExp> = {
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
  accountRef: /^(iban|hesap no|hesap numarasi|hesap)$/,
  kind: /^(tur|islem turu|tip)/,
  currency: /^(para birimi|doviz|doviz cinsi|doviz kodu|doviz turu|currency|ccy|pb)$/,
};

/** Türk lirası yazımları (ISO TRY, eski TRL/YTL, TL, ₺). Para birimi bilgisi hiç yoksa ekstre TL hesabın kabul edilir. */
const TRY_CODES = new Set(["try", "tl", "trl", "ytl", "₺", "turk lirasi"]);
const isTry = (raw: string) => TRY_CODES.has(fold(raw).replace(/\s+/g, " ").trim());
/** Tutar başlığında döviz belirtisi ("Tutar (EUR)", "USD Tutar"). */
const FOREIGN_IN_HEADER = /\b(eur|usd|gbp|chf|jpy|sar|aed|rub|euro|dolar|sterlin)\b/;

/**
 * Döviz hareketleri ciro ve kira hesabına giremez (K04): kurla çevirme, onaylı kur ve kur tarihi gerektirir. TRY dışı ya
 * da boş para birimi olan dosya satır satır ayıklanmaz, bütünüyle durdurulur; kullanıcı TL hesabın ekstresini yükler.
 */
function currencyError(found: Map<string, number>, where: string) {
  const list = [...found].map(([c, n]) => `${c || "boş"}: ${n} satır`).join(", ");
  return `${where} TRY dışında ya da boş para birimi var (${list}). Döviz hareketleri ciroyla karşılaştırılamaz; yalnız TL hesabın ekstresini yükleyin.`;
}

/** Başlıklı CSV. Ayırıcı (; , sekme) kendiliğinden bulunur. */
export function parseBankCsv(text: string, opts: { valueLagDays?: number } = {}): ParsedStatement {
  const rows = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (rows.length < 2) return { lines: [], errors: ["Dosyada başlık ve en az bir satır olmalı."], errorCount: 1 };
  const sep = [";", "\t", ","].sort((a, b) => rows[0].split(b).length - rows[0].split(a).length)[0];
  const header = splitCsvLine(rows[0], sep).map(fold);
  const col = (k: keyof typeof HEADER_KEYS) => header.findIndex((h) => HEADER_KEYS[k].test(h));
  const idx = Object.fromEntries((Object.keys(HEADER_KEYS) as (keyof typeof HEADER_KEYS)[]).map((k) => [k, col(k)])) as Record<keyof typeof HEADER_KEYS, number>;
  const errors: string[] = [];
  if (idx.txnDate < 0 && idx.valueDate < 0) errors.push("Tarih sütunu bulunamadı (İşlem tarihi veya Valör).");
  if (idx.amount < 0 && idx.credit < 0) errors.push("Tutar sütunu bulunamadı (Tutar veya Alacak).");
  const moneyHeaders = [idx.amount, idx.credit, idx.debit].filter((i) => i >= 0).map((i) => header[i]);
  if (moneyHeaders.some((h) => FOREIGN_IN_HEADER.test(h) && !/\b(tl|try)\b/.test(h))) errors.push(`Tutar sütunu döviz cinsinden görünüyor (${moneyHeaders.join(", ")}). Yalnız TL hesabın ekstresini yükleyin.`);
  if (errors.length) return { lines: [], errors, errorCount: errors.length };
  if (idx.currency >= 0) {
    const foreign = new Map<string, number>();
    for (const r of rows.slice(1)) {
      const raw = (splitCsvLine(r, sep)[idx.currency] ?? "").trim();
      if (!isTry(raw)) foreign.set(raw.toUpperCase(), (foreign.get(raw.toUpperCase()) ?? 0) + 1);
    }
    if (foreign.size) return { lines: [], errors: [currencyError(foreign, "Dosyada")], errorCount: 1 };
  }
  const lines: BankLine[] = [];
  rows.slice(1).forEach((r, i) => {
    const c = splitCsvLine(r, sep);
    const get = (k: keyof typeof HEADER_KEYS) => (idx[k] >= 0 ? (c[idx[k]] ?? "") : "");
    const bad = (why: string) => errors.push(`${i + 2}. satır: ${why}`);
    // Dolu ama okunamayan hücre satırı hataya gönderir; başka bir değere (valör, 0) sessizce düşülmez (B05).
    const txnRaw = get("txnDate").trim();
    const valRaw = get("valueDate").trim();
    const txn = txnRaw ? parseDate(txnRaw) : null;
    const val = valRaw ? parseDate(valRaw) : null;
    if ((txnRaw && !txn) || (valRaw && !val)) return bad(`tarih geçersiz (${txnRaw && !txn ? txnRaw : valRaw})`);
    if (!txn && !val) return bad("tarih yok");
    const cell = (k: "amount" | "credit" | "debit" | "commission") => {
      const raw = get(k).trim();
      return raw ? parseAmount(raw) : 0;
    };
    const amount = idx.amount >= 0 ? (get("amount").trim() ? cell("amount") : NaN) : cell("credit") - (idx.debit >= 0 ? cell("debit") : 0);
    if (!Number.isFinite(amount)) return bad(`tutar okunamadı (${get("amount") || get("credit") || get("debit") || "boş"})`);
    const commissionRaw = cell("commission");
    if (!Number.isFinite(commissionRaw)) return bad(`komisyon okunamadı (${get("commission")})`);
    const description = get("description");
    const typeCell = fold(get("kind"));
    const kind: BankLineKind = /pos/.test(typeCell) ? "pos" : /nakit/.test(typeCell) ? "nakit" : /komisyon/.test(typeCell) ? "komisyon" : classify(`${typeCell} ${description}`, amount);
    lines.push({
      txnDate: txn ?? addDays(val!, -(opts.valueLagDays ?? 1)),
      valueDate: val ?? txn!,
      kind,
      amount,
      commission: Math.abs(commissionRaw),
      terminalId: get("terminalId") || null,
      merchantTaxNo: get("merchantTaxNo").replace(/\D/g, "") || null,
      description,
      transactionRef: get("transactionRef").slice(0, 160) || null,
      accountRef: accountRefOf(get("accountRef")),
    });
  });
  return { lines, errors: errors.slice(0, 20), errorCount: errors.length };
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
 * MT940: :61: satırı YYMMDD[MMDD]C|D[RC][fon kodu]tutar[işlem tipi][referans], :86: açıklama, :25: hesap. İşlem tarihi
 * yoksa valörden `valueLagDays` gün geri gidilir. Açıklamadaki "VKN 1234567890" ve "TERM T123" kalıpları okunur. Tutar
 * SWIFT biçiminde (virgül ondalık, tek virgül) olmalıdır; "1,2,3" gibi tutar ya da takvimde olmayan tarih satırı hataya
 * gönderir (B05). İşlem tipi (NCHG/NCOM komisyon) açıklamadan önce gelir.
 */
export function parseMt940(text: string, opts: { valueLagDays?: number } = {}): ParsedStatement {
  const lines: BankLine[] = [];
  const errors: string[] = [];
  const blocks = text.replace(/\r/g, "").split(/\n(?=:\d{2}[A-Z]?:)/);
  let account: string | null = null;
  const foreign = new Map<string, number>();
  let pending: { value: string; entry: string | null; amount: number; transactionRef: string | null; code: string | null } | null = null;
  const flush = (desc: string) => {
    if (!pending) return;
    const txn = pending.entry ? entryDate(pending.value, pending.entry) : addDays(pending.value, -(opts.valueLagDays ?? 1));
    const vkn = desc.match(/VKN[:\s]*(\d{10,11})/i)?.[1] ?? null;
    const term = desc.match(/TERM(?:INAL)?[:\s]*([A-Z0-9]{2,})/i)?.[1] ?? null;
    const commission = Math.abs(parseAmount(desc.match(/KOM(?:ISYON)?[:\s]*([\d.,]+)/i)?.[1] ?? "0") || 0);
    lines.push({
      txnDate: txn, valueDate: pending.value, kind: classify(desc, pending.amount, pending.code), amount: pending.amount, commission, terminalId: term,
      merchantTaxNo: vkn, description: desc.trim(), transactionRef: pending.transactionRef, accountRef: account,
    });
    pending = null;
  };
  for (const b of blocks) {
    const tag = b.match(/^:(\d{2}[A-Z]?):/)?.[1];
    const body = b.replace(/^:\d{2}[A-Z]?:/, "");
    if (tag === "25") {
      flush("");
      account = accountRefOf(body.split("\n")[0]);
    } else if (tag === "60F" || tag === "60M" || tag === "62F" || tag === "62M" || tag === "64") {
      // Bakiye satırı: D/C + YYMMDD + para birimi + tutar. Hesabın para birimi buradan okunur (K04).
      const ccy = body.match(/^[CD]\d{6}([A-Z]{3})/)?.[1];
      if (ccy && !isTry(ccy)) foreign.set(ccy, (foreign.get(ccy) ?? 0) + 1);
    } else if (tag === "61") {
      flush("");
      const m = body.match(/^(\d{6})(\d{4})?(R?[CD])[A-Z]?([\d,]+)([NSF][A-Z0-9]{3})?/);
      const value = m ? parseDate(m[1]) : null;
      const entry = m?.[2] ?? null;
      const amountOk = !!m && /^\d+(,\d*)?$/.test(m[4]);
      if (!m || !value || !amountOk || (entry && !isCalendarDate(entryDate(value, entry)))) {
        errors.push(`:61: satırı okunamadı (${!m ? "biçim" : !value || entry ? "tarih" : "tutar"}): ${body.slice(0, 30)}`);
        continue;
      }
      const amt = parseAmount(m[4]);
      if (!Number.isFinite(amt)) {
        errors.push(`:61: satırı okunamadı (tutar): ${body.slice(0, 30)}`);
        continue;
      }
      const bankRef = body.split("\n")[0].match(/\/\/([^\s/]{1,16})/)?.[1] ?? null;
      pending = { value, entry, amount: m[3].endsWith("D") ? -amt : amt, transactionRef: bankRef, code: m[5]?.slice(1) ?? null };
    } else if (tag === "86") flush(body.replace(/\n/g, " "));
  }
  flush("");
  if (foreign.size) return { lines: [], errors: [currencyError(foreign, "MT940 bakiye satırlarında (:60F:/:62F:)")], errorCount: 1 };
  if (!lines.length && !errors.length) errors.push("MT940 dosyasında hareket (:61:) bulunamadı.");
  return { lines, errors: errors.slice(0, 20), errorCount: errors.length };
}

export type ParsedStatement = { lines: BankLine[]; errors: string[]; errorCount: number };

/** Dosyanın finansal özeti (önizleme): alacak, borç ve net toplam, hesap izleri. */
export function statementSummary(lines: BankLine[]) {
  const credit = lines.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0);
  const debit = lines.filter((l) => l.amount < 0).reduce((s, l) => s + l.amount, 0);
  return { credit: r2(credit), debit: r2(debit), net: r2(credit + debit), accounts: [...new Set(lines.map((l) => l.accountRef).filter((x): x is string => !!x))] };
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
