"use client";

import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { TOUR_EVENT } from "./user-menu";

type Step = { target?: string; title: string; body: string };

const MALL_STEPS: Step[] = [
  { target: '[data-tour="menu"]', title: "Menü", body: "Menü denetimin akışını izler: 1 Veri toplama, 2 Risk analizi, 3 Denetim testleri (belgeye dayalı olan üstte), 4 Vaka ve tahsilat, 5 Raporlama. Klavyeden: g ve sayfanın harfi (ör. g sonra d: denetim masası)." },
  { target: 'a[href="/veri-yukleme"]', title: "Veri yükleme rehberi", body: "Hangi verinin kim tarafından, nasıl ve nereye girildiğini tek tabloda gösterir; satırdaki düğme ilgili ekranı açar." },
  { target: '[data-tour="kapsam"]', title: "AVM seçimi", body: "Bütün ekranlar burada seçtiğiniz AVM'ye göre süzülür. Tüm AVM'leri birlikte de görebilirsiniz." },
  { target: '[data-tour="arama"]', title: "Ara veya sayfaya git", body: "Ctrl K ya da / ile açılır. Mağaza, marka ya da birim kodu yazın; sorunuzu doğrudan asistana da gönderebilirsiniz." },
  { target: 'a[href="/asistan"]', title: "Soru sor", body: "\"Geçen yıla göre en çok düşen 5 kiracı hangisi?\" gibi sorular yazın; tablo ve grafik gelir." },
  { target: '[data-tour="nasil"]', title: "Bu rakam nasıl hesaplandı?", body: "Göstergelerin yanındaki soru işareti hesabı formülüyle ve bu ekrandaki rakamlarla gösterir." },
  { target: '[data-tour="isler"]', title: "Bekleyen işler", body: "Rolünüze göre onay, yanıt ya da süre bekleyen işler. Satıra tıklayınca işin yapıldığı ekran açılır." },
  { target: '[data-tour="kullanici"]', title: "Tercihler", body: "Koyu tema, İngilizce arayüz, satır aralığı, klavye kısayolları ve bu tur burada." },
];

const TENANT_STEPS: Step[] = [
  { target: '[data-tour="menu"]', title: "Menü", body: "Beyan, belge ve taleplerinize buradan ulaşırsınız." },
  { target: 'a[href="/portal/beyan"]', title: "Beyan gir", body: "Aylık beyanınızı girin. Geçen ayla ve geçen yılla kıyas, olağandışı bir tutarı gönderimden önce gösterir." },
  { target: 'a[href="/portal/belgeler"]', title: "Belgeler", body: "Z raporunu telefondan fotoğraflayıp yükleyin; tutarlar otomatik okunur, siz yalnız kontrol edersiniz." },
  { target: '[data-tour="isler"]', title: "Bekleyen işler", body: "Rolünüze göre onay, yanıt ya da süre bekleyen işler. Satıra tıklayınca işin yapıldığı ekran açılır." },
  { target: '[data-tour="kullanici"]', title: "Tercihler", body: "Koyu tema, İngilizce arayüz, satır aralığı, klavye kısayolları ve bu tur burada." },
];

const STORAGE = "avm_tanitim_turu_v1";

function visibleRect(sel?: string): DOMRect | null {
  if (!sel) return null;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return r;
  }
  return null;
}

/**
 * Kısa arayüz turu. İlk girişteki davet sayfa akışındaki satırdır (story-tour.tsx TourInvite; hiçbir kartın üstüne
 * binmez); tur kullanıcı menüsünden ya da komut menüsünden her zaman yeniden başlatılabilir.
 */
export function Tour({ tenant }: { tenant: boolean }) {
  const t = useT();
  const steps = tenant ? TENANT_STEPS : MALL_STEPS;
  const [i, setI] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [card, setCard] = useState<{ top: number; left: number } | null>(null);

  const finish = useCallback((v: string) => {
    localStorage.setItem(STORAGE, v);
    setI(null);
  }, []);

  useEffect(() => {
    const start = () => setI(0);
    window.addEventListener(TOUR_EVENT, start);
    return () => window.removeEventListener(TOUR_EVENT, start);
  }, []);

  const measure = useCallback(() => {
    if (i == null) return;
    const r = visibleRect(steps[i].target);
    setRect(r);
    const w = Math.min(340, window.innerWidth - 24);
    const h = 170;
    if (!r) {
      setCard({ top: Math.max(12, window.innerHeight / 2 - h / 2), left: window.innerWidth / 2 - w / 2 });
      return;
    }
    const below = r.bottom + 10;
    const top = below + h < window.innerHeight ? below : Math.max(12, r.top - h - 10);
    const left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12));
    setCard({ top, left });
  }, [i, steps]);

  useLayoutEffect(() => {
    if (i == null) return;
    const el = steps[i].target ? document.querySelector<HTMLElement>(steps[i].target!) : null;
    el?.scrollIntoView({ block: "nearest" });
    const id = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(id);
  }, [i, steps, measure]);

  useEffect(() => {
    if (i == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish("kapatildi");
      if (e.key === "ArrowRight") setI((x) => (x == null ? x : Math.min(steps.length - 1, x + 1)));
      if (e.key === "ArrowLeft") setI((x) => (x == null ? x : Math.max(0, x - 1)));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [i, steps.length, measure, finish]);

  if (i == null) return null;
  const step = steps[i];
  const last = i === steps.length - 1;
  return (
    <div className="no-print fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label={t("Tanıtım turu")}>
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-[8px] transition-all duration-150"
          style={{ top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8, boxShadow: "0 0 0 2px var(--color-brand-500), 0 0 0 9999px rgba(1, 4, 9, 0.5)" }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-[rgba(1,4,9,0.5)]" />
      )}
      <div style={{ top: card?.top ?? -9999, left: card?.left ?? -9999 }} className="fixed w-[340px] max-w-[calc(100vw-24px)] rounded-[6px] border border-line bg-surface p-3.5 text-[13px] text-ink shadow-[var(--shadow-pop)]">
        <p className="text-[11px] text-ink-3">{t("{i} / {n}", { i: i + 1, n: steps.length })}</p>
        <p className="mt-0.5 text-[14px] font-semibold">{t(step.title)}</p>
        <p className="mt-1 text-ink-2">{t(step.body)}</p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button type="button" onClick={() => finish("kapatildi")} className="text-[12px] text-ink-3 hover:text-ink hover:underline">
            {t("Turu kapat")}
          </button>
          <div className="flex gap-2">
            {i > 0 ? (
              <button type="button" onClick={() => setI(i - 1)} className="h-7 rounded-[6px] border border-line-strong bg-surface-2 px-2.5 text-[12px] hover:bg-hover">
                {t("Geri")}
              </button>
            ) : null}
            <button
              type="button"
              autoFocus
              onClick={() => (last ? finish("tamamlandi") : setI(i + 1))}
              className="h-7 rounded-[6px] border border-black/15 bg-action px-2.5 text-[12px] font-medium text-white hover:bg-action-hover"
            >
              {last ? t("Bitir") : t("İleri")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
