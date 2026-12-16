/**
 * Vaka akışı: denetçiye her an yalnız sıradaki adımı göstermek için.
 * Sıra: belge iste → kiracının yanıtını bekle → (gerekirse) yerinde denetim → karar.
 * Belge talebi süresinde yanıtlanmazsa yerinde denetim önerilir.
 */
import { diffDays } from "@/lib/dates";
import { formatMonth } from "@/lib/format";

export const DOC_ITEMS = [
  { value: "z_raporlari", label: "Günlük Z raporları" },
  { value: "pos_ekstresi", label: "Banka POS ekstreleri" },
  { value: "mali_hafiza", label: "ÖKC mali hafıza raporu" },
  { value: "kdv_beyannamesi", label: "KDV beyannamesi" },
  { value: "e_arsiv", label: "e-Arşiv / e-Fatura özeti" },
] as const;

export type DocItem = (typeof DOC_ITEMS)[number]["value"];

export const DOC_LABEL = new Map<string, string>(DOC_ITEMS.map((d) => [d.value, d.label]));

/** Bulgunun dayandığı veriye göre istenecek belge (kural kodu → belge türleri). */
const RULE_DOCS: Record<string, DocItem[]> = {
  R01: ["pos_ekstresi"],
  R02: ["z_raporlari"],
  R03: ["z_raporlari", "pos_ekstresi"],
  R04: ["z_raporlari", "mali_hafiza"],
  R05: ["z_raporlari", "mali_hafiza"],
  R06: ["z_raporlari"],
  R07: ["z_raporlari"],
  R08: ["z_raporlari", "pos_ekstresi"],
  R14: ["z_raporlari", "e_arsiv"],
  R16: ["z_raporlari", "e_arsiv"],
  R24: ["kdv_beyannamesi"],
  R25: ["pos_ekstresi"],
};

/**
 * Vakadaki kural bulgularına göre önerilen belgeler. Bulgu yoksa (örneklem, elle açılan vaka) ya da
 * kural istatistikselse (tahmin, emsal) temel set: Z raporları ve POS ekstreleri.
 * Sıra her zaman DOC_ITEMS sırasıdır.
 */
export function suggestDocuments(ruleCodes: string[]): DocItem[] {
  const set = new Set<DocItem>();
  for (const code of ruleCodes) for (const d of RULE_DOCS[code] ?? ["z_raporlari", "pos_ekstresi"]) set.add(d);
  if (set.size === 0) set.add("z_raporlari").add("pos_ekstresi");
  return DOC_ITEMS.map((d) => d.value).filter((v) => set.has(v));
}

export type CaseStep = "belge" | "bekle" | "yerinde" | "karar";

export type NextStep = {
  step: CaseStep;
  title: string;
  /** Açıklama metni; {n} yer tutucusu vars ile doldurulur (çeviri anahtarı sabit kalsın diye). */
  reason: string;
  vars?: Record<string, number>;
  /** Bekleyen belge talebinin son tarihine kalan gün (geçtiyse negatif). */
  daysLeft?: number;
};

export const STEP_TITLES: Record<CaseStep, string> = {
  belge: "Kiracıdan belge iste",
  bekle: "Kiracının yanıtını bekle",
  yerinde: "Yerinde denetim yap",
  karar: "Karar ver ve kapat",
};

export function nextCaseStep(input: {
  status: string;
  docs: { status: string; due_date: string }[];
  eventKinds: string[];
  today: string;
}): NextStep | null {
  if (input.status === "kapandi") return null;
  const step = (s: CaseStep, reason: string, daysLeft?: number, vars?: Record<string, number>): NextStep => ({ step: s, title: STEP_TITLES[s], reason, daysLeft, vars });
  const hasField = input.eventKinds.includes("yerinde_denetim");
  const open = (d: { status: string }) => d.status === "beklemede" || d.status === "kismen";
  const pending = input.docs.filter(open).sort((a, b) => (a.due_date < b.due_date ? 1 : -1))[0];
  const answered = input.docs.some((d) => !open(d));

  if (hasField) return step("karar", "Yerinde denetim sonucu kaydedildi. Belgeye dayanarak karar verin; doğrulanan fark ek ciro kirası olarak tahakkuk eder.");
  if (pending?.status === "kismen") {
    const left = diffDays(pending.due_date, input.today);
    if (left < 0) return step("yerinde", "Süre doldu; kiracı istenen belgelerin bir kısmını yükledi. Gelenleri inceleyin, eksikler için yerinde denetim önerilir.", left, { n: -left });
    return step("bekle", "Kiracı belgelerin bir kısmını yükledi; kalanlar bekleniyor (süre dolmasına {n} gün var). Gelen belgeleri şimdiden inceleyebilirsiniz.", left, { n: left });
  }
  if (pending) {
    const left = diffDays(pending.due_date, input.today);
    if (left < 0) return step("yerinde", "Kiracı belge talebine süresinde yanıt vermedi ({n} gün gecikti). Yerinde denetim önerilir.", left, { n: -left });
    return step("bekle", left === 0 ? "Kiracının yanıtı bekleniyor; süre bugün doluyor." : "Kiracının yanıtı bekleniyor; süre dolmasına {n} gün var.", left, { n: left });
  }
  if (answered) return step("karar", "Kiracı belge talebine yanıt verdi. Belgeleri inceleyip karar verin; belgeler yetersizse yerinde denetim yapın.");
  return step("belge", "İlk adım kiracıdan belge istemek. Bulgulara göre önerilen belgeler seçili; tek tuşla gönderebilirsiniz.");
}

/** Tek tuşla belge talebinde kiracıya giden standart mesaj. */
export function docRequestMessage(month: string, monthTo?: string | null) {
  const period = monthTo && monthTo !== month ? `${formatMonth(month)} – ${formatMonth(monthTo)}` : formatMonth(month);
  return `${period} dönemi beyanlarınızın sözleşmenin denetim maddesi kapsamında doğrulanması için aşağıdaki belgeleri paylaşmanızı rica ederiz.`;
}
