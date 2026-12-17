/**
 * "AI ile yap": sihirbazın denetimi baştan sona kendisinin yürüttüğü yol. Adımlar sırayla çalışır, her adımın
 * sonucu koşu kaydına (ai_runs.steps) yazılır. Yetki gerektiren adımlar kullanıcının rolüne göre çalışır ya da
 * atlanır; e-posta hiçbir zaman kendiliğinden gitmez, yalnız onaya bağlı taslak hazırlanır.
 *
 * "Kendim yapacağım" yolu aynı ekranları adım adım elle yürütür (sihirbaz adımları ve menüdeki 5 adımlı akış).
 */
import type { Permission } from "@/lib/auth/rbac";
import type { TFunc } from "@/lib/i18n";

export const AUTO_STEPS = [
  { key: "veri", title: "Veri kontrolü", desc: "Sözleşme, beyan, Z raporu, POS ve dış veri kapsamı; veri kalitesi puanı" },
  { key: "tahakkuk", title: "Ciro kirası hesabı", desc: "Son kapanan ayın ciro kirası taslakları beyanlardan yeniden hesaplanır", perm: "kira.onayla" },
  { key: "analiz", title: "Kural, model ve istatistik testleri", desc: "Kural motoru, tahmin ve regresyon modeli, Benford ve diğer istatistiksel testler" },
  { key: "kontroller", title: "Mutabakat, omnikanal, saha ve ödeme kontrolleri", desc: "Tüm kontrol sonuçları kiracı karnesinde tek skorda birleşir" },
  { key: "vaka", title: "Kesin bulgularda vaka açma", desc: "Belgeye dayalı kesin bulgu taşıyan mağaza-aylar için denetim vakası açılır", perm: "vaka.yonet" },
  { key: "plan", title: "Denetim planı önerisi", desc: "Risk sırasına göre saha, belge ve tam denetim; adam-gün ve beklenen geri kazanım" },
  { key: "hukuk", title: "Tahsilat ve ihtar adayları", desc: "Vadesi geçen kira, geç beyan cezası, faiz; ihtar kararı size kalır", perm: "hukuk.gor" },
  { key: "rapor", title: "Rapor, sunum ve çalışma kâğıdı", desc: "Word denetim raporu, PowerPoint yönetim sunumu ve Excel çalışma kâğıdı" },
  { key: "eposta", title: "Yönetime e-posta taslağı", desc: "Rapor ve sunum ekli e-posta yönetim için hazırlanır" },
  { key: "ozet", title: "Yönetici özeti ve sonuç", desc: "Bulgular, kira etkisi ve öncelikli eylemler tek sayfada" },
] as const satisfies readonly { key: string; title: string; desc: string; perm?: Permission }[];

export type AutoStepKey = (typeof AUTO_STEPS)[number]["key"];

export const AUTO_STEP_KEYS = AUTO_STEPS.map((s) => s.key) as AutoStepKey[];

/** Koşuda sıradaki adım (tamamlanan adım sayısına göre); hepsi bittiyse null. */
export function nextAutoStep(doneCount: number): AutoStepKey | null {
  return AUTO_STEP_KEYS[doneCount] ?? null;
}

export const AUTO_STATUS = {
  tamam: { label: "Tamamlandı", tone: "good", mark: "✓" },
  uyari: { label: "Dikkat", tone: "warn", mark: "▲" },
  atlandi: { label: "Atlandı", tone: "neutral", mark: "–" },
  hata: { label: "Çalışmadı", tone: "critical", mark: "✕" },
} as const;

export const RUN_STATUS = {
  calisiyor: { label: "Çalışıyor", tone: "brand" },
  tamamlandi: { label: "Tamamlandı", tone: "good" },
  hata: { label: "Yarıda kaldı", tone: "critical" },
  iptal: { label: "Durduruldu", tone: "neutral" },
} as const;

/** Yarıda kalan koşu bu süreden sonra sürdürülemez (yeni koşu başlatılır). */
export const RUN_RESUME_MINUTES = 30;

/** Koşu kaldığı yerden sürdürülebilir mi (çalışıyor ve son 30 dakikada başlamış). */
export function isResumable(r: { status: string; startedAt: Date | string }, now = Date.now()): boolean {
  return r.status === "calisiyor" && now - new Date(r.startedAt).getTime() < RUN_RESUME_MINUTES * 60_000;
}

/**
 * Analiz yeniden çalıştırılmalı mı: hiç analiz yoksa, son analiz kapanan ayı kapsamıyorsa ya da analizden sonra
 * yeni beyan veya belge geldiyse.
 */
export function analysisIsStale(run: { toMonth: string; finishedAt: string | null } | null, month: string, lastDataAt: string | null): boolean {
  if (!run || !run.finishedAt) return true;
  if (run.toMonth < month) return true;
  return !!lastDataAt && lastDataAt > run.finishedAt;
}

/** Koşu satırını kullanıcının dilinde yazar; metin değerleri (kaynak, test, eylem adı) de çevrilir. */
export function lineText(t: TFunc, l: { t: string; v?: Record<string, string | number> }): string {
  if (!l.v) return t(l.t);
  return t(l.t, Object.fromEntries(Object.entries(l.v).map(([k, x]) => [k, typeof x === "string" ? t(x) : x])));
}
