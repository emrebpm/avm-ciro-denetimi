/**
 * Hukuki takip: alacak, cezai şart ve gecikme faizi hesabı, ihtarname taslağı.
 *
 * Hukuki dayanaklar (taslak metinlerde atıf yapılır; gönderimden önce avukat kontrolü şarttır):
 * - TBK m.315: kiracı kira bedelini ödemezse kiraya veren en az 30 gün süre vererek, süre içinde
 *   ödenmezse sözleşmeyi feshedeceğini yazılı olarak bildirir.
 * - TBK m.352/2: bir kira yılı içinde kira bedelini ödememesi yüzünden iki haklı ihtara sebep olan
 *   kiracıya karşı, kira yılı bitiminden itibaren bir ay içinde tahliye davası açılabilir.
 * - TTK m.22: tacir olan borçlu cezai şartın fahiş olduğu gerekçesiyle indirilmesini isteyemez.
 * - Gecikme faizi: sözleşmedeki oran; yoksa ticari işlerde avans faizi (3095 sayılı Kanun m.2/2).
 *   Oran değiştiği için dosya açılırken girilir.
 */
import type { LegalItem } from "@/db/schema";
import { addDays, diffDays } from "@/lib/dates";

export type LegalKind = "odeme_ihtari" | "beyan_ihtari" | "eksik_beyan";
export type LegalStatus = "taslak" | "gonderildi" | "teblig_edildi" | "odendi" | "dava" | "icra" | "kapandi";

export const LEGAL_KIND_INFO: Record<LegalKind, { label: string; short: string; noticeDays: number; basis: string }> = {
  odeme_ihtari: { label: "Kira ödeme ihtarı", short: "Ödeme ihtarı", noticeDays: 30, basis: "TBK m.315, m.352/2" },
  beyan_ihtari: { label: "Ciro beyanı ihtarı ve cezai şart", short: "Beyan ihtarı", noticeDays: 15, basis: "Sözleşmedeki beyan ve cezai şart hükmü" },
  eksik_beyan: { label: "Eksik beyan: fark kira ve cezai şart", short: "Eksik beyan", noticeDays: 15, basis: "Sözleşmedeki ciro kirası ve denetim hükmü" },
};

export const LEGAL_STATUS_INFO: Record<LegalStatus, { label: string; tone: "good" | "neutral" | "warn" | "serious" | "critical" }> = {
  taslak: { label: "Taslak", tone: "neutral" },
  gonderildi: { label: "Noterden gönderildi", tone: "warn" },
  teblig_edildi: { label: "Tebliğ edildi", tone: "warn" },
  odendi: { label: "Ödendi", tone: "good" },
  dava: { label: "Dava", tone: "critical" },
  icra: { label: "İcra takibi", tone: "critical" },
  kapandi: { label: "Kapandı", tone: "good" },
};

export const OPEN_STATUSES: LegalStatus[] = ["taslak", "gonderildi", "teblig_edildi", "dava", "icra"];

/** Varsayılan yıllık gecikme faizi; dosya açılırken güncel orana göre değiştirilmeli. */
export const DEFAULT_INTEREST_RATE = 0.4;
/** Sözleşmede oran yazmıyorsa geç beyan cezası: o ayın asgari kirasının %5'i. */
export const DEFAULT_LATE_DECLARATION_RATE = 0.05;

/** Sözleşmedeki geç beyan cezası metninden oranı okur ("…asgari kirasının %5'i…"). */
export function parsePenaltyRate(text: string | null | undefined): number {
  const m = text?.match(/%\s*(\d+(?:[.,]\d+)?)/);
  if (!m) return DEFAULT_LATE_DECLARATION_RATE;
  const v = Number(m[1].replace(",", ".")) / 100;
  return v > 0 && v < 1 ? v : DEFAULT_LATE_DECLARATION_RATE;
}

/** Basit faiz: tutar × yıllık oran × gün / 365 (vade gününden itibaren). */
export function simpleInterest(amount: number, from: string | null | undefined, to: string, annualRate: number) {
  if (!from || amount <= 0 || annualRate <= 0) return { days: 0, interest: 0 };
  const days = Math.max(0, diffDays(to, from));
  return { days, interest: Math.round(amount * annualRate * (days / 365) * 100) / 100 };
}

export type ClaimLine = LegalItem & { days: number; interest: number };

export type ClaimTotals = {
  lines: ClaimLine[];
  principal: number;
  penalty: number;
  interest: number;
  paid: number;
  balance: number;
};

/** Dosyanın bugünkü alacak dökümü: asıl alacak, cezai şart, faiz, tahsilat ve bakiye. */
export function claimTotals(file: { items: LegalItem[]; interestRate: number; status: LegalStatus; closedAt?: string | null }, payments: { amount: number; date: string }[], asOf: string): ClaimTotals {
  const end = file.closedAt ? file.closedAt.slice(0, 10) : asOf;
  const lines = file.items.map((i) => {
    const { days, interest } = i.kind === "ceza" ? { days: 0, interest: 0 } : simpleInterest(i.amount, i.due, end, file.interestRate);
    return { ...i, days, interest };
  });
  const principal = lines.filter((l) => l.kind !== "ceza").reduce((a, l) => a + l.amount, 0);
  const penalty = lines.filter((l) => l.kind === "ceza").reduce((a, l) => a + l.amount, 0);
  const interest = lines.reduce((a, l) => a + l.interest, 0);
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  return { lines, principal, penalty, interest, paid, balance: Math.max(0, Math.round((principal + penalty + interest - paid) * 100) / 100) };
}

/** Kira yılı: sözleşme başlangıcının yıl dönümünden itibaren 12 ay. */
export function leaseYear(startDate: string, on: string) {
  const md = startDate.slice(4, 10) === "-02-29" ? "-02-28" : startDate.slice(4, 10);
  startDate = `${startDate.slice(0, 4)}${md}`;
  let from = `${on.slice(0, 4)}${startDate.slice(4, 10)}`;
  if (from > on) from = `${Number(on.slice(0, 4)) - 1}${startDate.slice(4, 10)}`;
  const to = addDays(`${Number(from.slice(0, 4)) + 1}${from.slice(4, 10)}`, -1);
  return { from, to };
}

/**
 * TBK 352/2: aynı kira yılında tebliğ edilmiş ödeme ihtarı sayısı. İkinci haklı ihtardan sonra
 * kira yılı bitiminden itibaren bir ay içinde tahliye davası açılabilir.
 */
export function justifiedNotices(startDate: string, files: { kind: LegalKind; servedAt: string | null }[], on: string) {
  const y = leaseYear(startDate, on);
  const count = files.filter((f) => f.kind === "odeme_ihtari" && f.servedAt && f.servedAt >= y.from && f.servedAt <= y.to).length;
  return { count, yearFrom: y.from, yearTo: y.to, suitUntil: addDays(y.to, 30) };
}

const tl = (v: number) => `${v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const date = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

export type NoticeInput = {
  kind: LegalKind;
  orgName: string;
  mallName: string;
  tenantName: string;
  taxNo: string | null;
  taxOffice: string | null;
  brand: string;
  unitCode: string;
  contractNo: string;
  startDate: string;
  items: LegalItem[];
  interestRate: number;
  noticeDays: number;
  today: string;
  penaltyClause?: string | null;
  dueDay?: number;
  caseRef?: string | null;
  turnoverGap?: number | null;
};

/**
 * Noter gönderim kaydının karşılaştırma anahtarı: aynı noterlik ve yevmiye numarası iki dosyada olamaz.
 * "Beşiktaş 5. Noterliği, yevmiye 20431" ile "beşiktaş 5. noterliği yevmiye no: 20431" aynı anahtarı verir.
 */
export function notaryKey(text: string): string {
  const norm = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/[^0-9a-zçğıöşü]+/g, " ").trim();
  const m = /^(.*?)\byevmiye\b\D*(\d+)/iu.exec(text);
  if (!m) return norm(text);
  const office = norm(m[1]).replace(/\b(noterli[ğg]i|noteri|noter)\b/g, "").replace(/\s+/g, " ").trim();
  return `${office}|${m[2]}`;
}

/** İhtarname taslağı (noter aracılığıyla gönderilecek metin). */
export function buildNoticeText(n: NoticeInput): string {
  const rent = n.items.filter((i) => i.kind !== "ceza");
  const penalty = n.items.filter((i) => i.kind === "ceza");
  const principal = rent.reduce((a, i) => a + i.amount, 0);
  const penaltySum = penalty.reduce((a, i) => a + i.amount, 0);
  const subject =
    n.kind === "odeme_ihtari"
      ? "Ödenmeyen kira bedellerinin ödenmesi, aksi halde kira sözleşmesinin feshi (TBK m.315)"
      : n.kind === "beyan_ihtari"
        ? "Ciro beyan yükümlülüğünün ihlali ve cezai şartın ödenmesi"
        : "Denetimde tespit edilen eksik ciro beyanına ait kira farkı ve cezai şartın ödenmesi";
  const list = (xs: LegalItem[]) => xs.map((i) => `   - ${i.label}${i.due ? ` (vade ${date(i.due)})` : ""}: ${tl(i.amount)}`).join("\n");
  const p: string[] = [];
  p.push(
    `Muhatap ile şirketimiz arasında ${date(n.startDate)} başlangıç tarihli, ${n.contractNo} numaralı kira sözleşmesi bulunmaktadır. Muhatap, ${n.mallName} bünyesindeki ${n.unitCode} numaralı bağımsız bölümü "${n.brand}" markasıyla kiracı sıfatıyla kullanmaktadır.`,
  );
  if (n.kind === "odeme_ihtari") {
    p.push(`Sözleşme uyarınca ödenmesi gereken aşağıdaki kira bedelleri vadesinde ödenmemiştir:\n${list(rent)}\n   Toplam: ${tl(principal)}`);
    p.push(
      `İşbu ihtarnamenin tebliğinden itibaren ${n.noticeDays} gün içinde yukarıdaki kira borcunun, vade tarihlerinden itibaren işleyecek yıllık %${(n.interestRate * 100).toLocaleString("tr-TR")} gecikme faiziyle birlikte ödenmesini; bu süre içinde ödenmemesi halinde Türk Borçlar Kanunu m.315 uyarınca kira sözleşmesinin feshedileceğini ve tahliye ile alacağın tahsili için yasal yollara başvurulacağını ihtar ederiz.`,
    );
    p.push("İşbu ihtarname, Türk Borçlar Kanunu m.352/2 bakımından haklı ihtar niteliğindedir.");
  } else if (n.kind === "beyan_ihtari") {
    p.push(
      `Sözleşmenin ciro beyanı hükmü uyarınca aylık ciro beyanının izleyen ayın ${n.dueDay ?? 10}. gününe kadar verilmesi gerekirken aşağıdaki dönemlerde beyan süresinde verilmemiş ya da hiç verilmemiştir. ${n.penaltyClause ? `Sözleşmedeki "${n.penaltyClause}" hükmü uyarınca` : "Sözleşmedeki cezai şart hükmü uyarınca"} doğan cezai şart:\n${list(penalty)}\n   Toplam: ${tl(penaltySum)}`,
    );
    p.push(
      `İşbu ihtarnamenin tebliğinden itibaren ${n.noticeDays} gün içinde eksik beyanların tamamlanmasını ve cezai şart bedelinin ödenmesini; beyan yükümlülüğüne aykırılığın sürmesi halinde sözleşmeden doğan denetim hakkının kullanılacağını ve sözleşmeye aykırılık nedeniyle yasal yollara başvurulacağını ihtar ederiz.`,
    );
  } else {
    p.push(
      `${n.caseRef ? `${n.caseRef} ile yürütülen` : "Sözleşmeden doğan denetim hakkı kapsamında yapılan"} ciro denetiminde${n.turnoverGap ? ` beyan edilen cironun ${tl(n.turnoverGap)} eksik olduğu` : " beyan edilen cironun eksik olduğu"} tespit edilmiştir. Bu farka isabet eden kira ve sözleşme uyarınca talep edilen tutarlar:\n${list(n.items)}\n   Toplam: ${tl(principal + penaltySum)}`,
    );
    p.push(
      `İşbu ihtarnamenin tebliğinden itibaren ${n.noticeDays} gün içinde yukarıdaki tutarın, vade tarihlerinden itibaren işleyecek yıllık %${(n.interestRate * 100).toLocaleString("tr-TR")} gecikme faiziyle birlikte ödenmesini ve ilgili dönemler için düzeltme beyanı verilmesini; aksi halde alacağın tahsili için yasal yollara başvurulacağını ihtar ederiz.`,
    );
  }
  if (principal > 0) p.push("Yukarıdaki kira tutarları KDV hariçtir; ilgili faturalarda gösterilen KDV ile birlikte ödenmesi gerekir.");
  if (penaltySum > 0) p.push("Muhatabın tacir olması halinde, Türk Ticaret Kanunu m.22 uyarınca cezai şartın fahiş olduğu gerekçesiyle indirilmesi istenemez.");
  p.push("Şirketimizin sözleşmeden ve kanundan doğan tüm hakları saklıdır.");

  return [
    "İHTARNAME",
    "",
    `KEŞİDECİ   : ${n.orgName}, ${n.mallName} yönetimi`,
    `MUHATAP    : ${n.tenantName}${n.taxNo ? ` (${/^\d{11}$/.test(n.taxNo) ? "TCKN" : "VKN"} ${n.taxNo}${n.taxOffice ? `, ${n.taxOffice} V.D.` : ""})` : ""}`,
    `KONU       : ${subject}`,
    "",
    "AÇIKLAMALAR:",
    "",
    ...p.map((t, i) => `${i + 1}. ${t}\n`),
    "Sayın Noter: Üç nüsha olarak düzenlenen işbu ihtarnamenin bir nüshasının muhataba tebliğini, bir nüshasının dairenizde saklanmasını ve tebliğ şerhli bir nüshasının tarafımıza verilmesini rica ederiz.",
    "",
    date(n.today),
    "",
    "KEŞİDECİ",
    n.orgName,
  ].join("\n");
}
