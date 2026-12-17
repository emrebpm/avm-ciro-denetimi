/**
 * Destek ve yazışma: talep kategorileri, öncelik ve yanıt hedefleri, durum akışı, çözüm sonuçları.
 * Saf işlevler: ekran, sunucu eylemi ve testler aynı kuralları kullanır.
 */
import type { Tone } from "@/components/ui/badge";

export type SupportCategory = "bulgu" | "beyan" | "sistem" | "oneri" | "genel";
export type SupportPriority = "dusuk" | "normal" | "yuksek" | "acil";
export type SupportStatus = "yeni" | "inceleniyor" | "bilgi_bekleniyor" | "cozuldu" | "kapandi";
export type SupportOutcome = "kabul" | "kismi" | "ret" | "bilgi" | "giderildi" | "planlandi" | "yinelenen";
/** taraf: talep eden taraf (kiracı ya da AVM kullanıcısı); destek: denetim ekibi; sistem: durum olayı. */
export type SupportSide = "taraf" | "destek" | "sistem";

export const CATEGORY_INFO: Record<SupportCategory, { label: string; short: string; hint: string }> = {
  bulgu: {
    label: "Bulgu veya vaka değerlendirmesi",
    short: "Bulgu / vaka",
    hint: "Denetim bulgusuna, vakaya ya da belge talebine itiraz, açıklama veya ek bilgi.",
  },
  beyan: {
    label: "Beyan ve ciro kirası",
    short: "Beyan / kira",
    hint: "Dönem beyanı, beyan düzeltmesi, tahakkuk ve ciro kirası hesabı.",
  },
  sistem: {
    label: "Sistem sorunu",
    short: "Sistem sorunu",
    hint: "Hata mesajı, erişim sorunu, yavaşlık ya da beklenmeyen davranış.",
  },
  oneri: {
    label: "Öneri ve geliştirme isteği",
    short: "Öneri",
    hint: "Yeni özellik, rapor ya da ekran iyileştirmesi önerisi.",
  },
  genel: {
    label: "Genel soru",
    short: "Genel",
    hint: "Yukarıdakilere girmeyen konular.",
  },
};
export const CATEGORIES = Object.keys(CATEGORY_INFO) as SupportCategory[];

/** İlk yanıt hedefi (saat). Takvim saati: hafta sonu ve tatil ayrıca düşülmez, ekranda açıkça yazar. */
export const PRIORITY_INFO: Record<SupportPriority, { label: string; hours: number; target: string; tone: Tone }> = {
  acil: { label: "Acil", hours: 4, target: "4 saat", tone: "critical" },
  yuksek: { label: "Yüksek", hours: 24, target: "1 gün", tone: "serious" },
  normal: { label: "Normal", hours: 48, target: "2 gün", tone: "neutral" },
  dusuk: { label: "Düşük", hours: 120, target: "5 gün", tone: "neutral" },
};
export const PRIORITIES: SupportPriority[] = ["dusuk", "normal", "yuksek", "acil"];

export const STATUS_INFO: Record<SupportStatus, { label: string; tone: Tone; hint: string; staffHint: string }> = {
  yeni: { label: "Yeni", tone: "brand", hint: "Denetim ekibi henüz yanıtlamadı", staffHint: "Talep henüz yanıtlanmadı" },
  inceleniyor: { label: "İnceleniyor", tone: "warn", hint: "Denetim ekibi üzerinde çalışıyor", staffHint: "Talep üzerinde çalışılıyor" },
  bilgi_bekleniyor: { label: "Bilgi bekleniyor", tone: "serious", hint: "Denetim ekibi sizden bilgi ya da belge bekliyor", staffHint: "Karşı taraftan bilgi ya da belge bekleniyor" },
  cozuldu: { label: "Çözüldü", tone: "good", hint: "Denetim ekibi sonucu bildirdi; onaylayıp kapatabilir ya da yeniden açabilirsiniz", staffHint: "Sonuç bildirildi; karşı tarafın onayı bekleniyor" },
  kapandi: { label: "Kapandı", tone: "neutral", hint: "Yazışma kapandı", staffHint: "Yazışma kapandı" },
};
export const OPEN_STATUSES: SupportStatus[] = ["yeni", "inceleniyor", "bilgi_bekleniyor"];
export const isOpenStatus = (s: string) => (OPEN_STATUSES as string[]).includes(s);

export const OUTCOME_INFO: Record<SupportOutcome, { label: string; categories: SupportCategory[] }> = {
  kabul: { label: "Talep yerinde bulundu", categories: ["bulgu", "beyan", "genel"] },
  kismi: { label: "Kısmen yerinde bulundu", categories: ["bulgu", "beyan", "genel"] },
  ret: { label: "Talep yerinde bulunmadı", categories: ["bulgu", "beyan", "oneri", "genel"] },
  bilgi: { label: "Açıklama yapıldı", categories: ["bulgu", "beyan", "sistem", "oneri", "genel"] },
  giderildi: { label: "Sorun giderildi", categories: ["sistem", "beyan", "genel"] },
  planlandi: { label: "Geliştirme planına alındı", categories: ["oneri", "sistem"] },
  yinelenen: { label: "Yinelenen talep", categories: ["bulgu", "beyan", "sistem", "oneri", "genel"] },
};
export const OUTCOMES = Object.keys(OUTCOME_INFO) as SupportOutcome[];
export const outcomesFor = (c: SupportCategory) => OUTCOMES.filter((o) => OUTCOME_INFO[o].categories.includes(c));

export const RATING_LABELS = ["", "Hiç memnun değilim", "Memnun değilim", "Kararsızım", "Memnunum", "Çok memnunum"] as const;

/** "DST-00042": yazışmada ve telefonda anılan talep numarası. */
export const ticketCode = (id: number) => `DST-${String(id).padStart(5, "0")}`;

/** "DST-42", "dst 42", "#42" ya da "42" → 42 (arama kutusu için). */
export function parseTicketCode(q: string): number | null {
  const m = q.trim().match(/^(?:dst[-\s]?|#)?0*(\d{1,9})$/i);
  return m ? Number(m[1]) : null;
}

/** İlk yanıt hedefi: açılıştan önceliğin saatine kadar. */
export function dueAt(createdAt: Date, priority: SupportPriority): Date {
  return new Date(createdAt.getTime() + PRIORITY_INFO[priority].hours * 3_600_000);
}

export type SlaState = { state: "karsilandi" | "gecikti_karsilandi" | "suruyor" | "gecikti" | "yok"; minutesLeft: number | null };

/**
 * İlk yanıt hedefinin durumu. Denetçinin başlattığı yazışmada ve kapanmış talepte hedef izlenmez.
 * minutesLeft: süren talepte kalan dakika (gecikmede negatif).
 */
export function slaState(t: { dueAt: Date | string | null; firstResponseAt: Date | string | null; status: string; origin?: string }, now: Date): SlaState {
  if (!t.dueAt || t.origin === "denetci") return { state: "yok", minutesLeft: null };
  const due = new Date(t.dueAt).getTime();
  if (t.firstResponseAt) return { state: new Date(t.firstResponseAt).getTime() <= due ? "karsilandi" : "gecikti_karsilandi", minutesLeft: null };
  if (!isOpenStatus(t.status)) return { state: "yok", minutesLeft: null };
  const left = Math.round((due - now.getTime()) / 60_000);
  return { state: left < 0 ? "gecikti" : "suruyor", minutesLeft: left };
}

/** "3 sa 20 dk", "2 gün 4 sa", "45 dk" (işaretsiz). */
export function durationLabel(minutes: number, locale: "tr" | "en" = "tr"): string {
  const u = locale === "en" ? { d: "d", h: "h", m: "min" } : { d: "gün", h: "sa", m: "dk" };
  const m = Math.abs(Math.round(minutes));
  if (m < 60) return `${m} ${u.m}`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} ${u.h} ${m % 60} ${u.m}` : `${h} ${u.h}`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} ${u.d} ${h % 24} ${u.h}` : `${d} ${u.d}`;
}

/**
 * Yeni bir mesajdan sonra talebin durumu.
 * - Denetim ekibinin mesajı: istenen durum (yanıtla + "bilgi bekleniyor" / "çözüldü"), seçilmezse "inceleniyor".
 * - Talep eden tarafın mesajı: bilgi bekleniyor ya da çözülmüş talep yeniden incelemeye döner; kapanmış talebe yazılamaz.
 * - İç not durumu değiştirmez.
 */
export function statusAfterMessage(current: SupportStatus, side: "taraf" | "destek", kind: "mesaj" | "ic_not", requested?: SupportStatus | null): SupportStatus {
  if (kind === "ic_not") return current === "yeni" ? "inceleniyor" : current;
  if (side === "destek") return requested && requested !== "yeni" ? requested : current === "kapandi" ? "kapandi" : "inceleniyor";
  if (current === "bilgi_bekleniyor" || current === "cozuldu") return "inceleniyor";
  return current;
}

/** Talebe kim yazabilir: kapanmış talebe kimse; denetim ekibi her açık talebe; talep eden taraf yalnız kendi talebine. */
export function canWrite(status: string, role: { manage: boolean; party: boolean }): boolean {
  if (status === "kapandi") return false;
  return role.manage || role.party;
}

/** Bekleyen işler: denetim ekibinin sırası mı (son söz talep edende ve talep açık)? */
export function awaitingSupport(t: { status: string; lastPartyAt: Date | string | null; lastSupportAt: Date | string | null }): boolean {
  if (t.status !== "yeni" && t.status !== "inceleniyor") return false;
  if (!t.lastPartyAt) return false;
  return !t.lastSupportAt || new Date(t.lastPartyAt).getTime() > new Date(t.lastSupportAt).getTime();
}

/** Mesaj metni sınırları (ekranda ve sunucuda aynı). */
export const SUBJECT_MAX = 160;
export const BODY_MIN = 5;
export const BODY_MAX = 8000;
export const MAX_ATTACHMENTS = 5;
