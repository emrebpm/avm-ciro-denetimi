"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, BookOpenText, X } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import { TOUR_EVENT } from "./user-menu";
import { MEETING_EVENT, STORY_EVENT } from "./events";
import { useHydrated, useStored, writeStored } from "./use-stored";

/** Tur sürerken adım numarası; bitince "bitti", kapatılınca "kapatildi". Sayfalar arasında gezerken korunur. */
const KEY = "avm_hikaye_turu_v1";
/** Davet satırının gösterilip gösterilmeyeceği (arayüz turuyla ortak anahtar). */
export const INVITE_KEY = "avm_tanitim_turu_v1";

/** Demodaki hikâye mağazası (Vadi, Lalezar AVM L-120): sunucuda birim koduyla bulunur. */
/** rent: ciro kirası ekranını görür; cases: vaka açabilir (yoksa vaka adımı bulgu adımına katılır). */
export type StoryInfo = { unitId: number; name: string; code: string; rent: boolean; cases: boolean; cta: boolean };

/** target: sırayla denenen seçiciler; görünür olan ilk öğe vurgulanır. */
type Step = { path: string; target?: string[]; title: string; body: string; next?: string };

function storySteps(s: StoryInfo): Step[] {
  const store = `/magazalar/${s.unitId}`;
  const steps: Step[] = [
    {
      path: "/panel",
      target: [`[data-tour='kesin-magaza-${s.unitId}']`, "#kesin-bulgular-kart"],
      title: "Kanıtlı fark bulundu",
      body: "Her mağazanın beyanı Z raporu, banka POS kaydı, omnikanal satış ve geçmiş verisiyle karşılaştırılır. {ad} için belgeyle kanıtlanmış ve henüz vaka açılmamış fark burada, kira etkisiyle birlikte duruyor.",
      next: "{ad} mağazasına git",
    },
    {
      path: store,
      target: ["#ciro"],
      title: "Beyan belgelerin altında",
      body: "Yeşil çizgi kiracının aylık beyanı; mavi noktalar Z raporu, turuncu noktalar banka POS kart tahsilatı. Son ayda beyan, Z raporlarının toplamının belirgin biçimde altında kalıyor.",
    },
    {
      path: store,
      target: ["#bulgular"],
      title: "Her bulgu kanıtıyla",
      body: s.cases
        ? "Kesin bulgu belgeye dayanır: hangi kuralın hangi tutarları karşılaştırdığı ve önerilen işlem yazar. Güçlü bulgular tahmin modellerinden gelir ve tek başına fatura dayanağı olmaz."
        : "Kesin bulgu belgeye dayanır: hangi kuralın hangi tutarları karşılaştırdığı ve önerilen işlem yazar. Denetçi bu bulgudan vaka açar; kiracıdan Z raporu ve POS dökümü istenir, talep kiracının portalına düşer.",
    },
  ];
  if (s.cases)
    steps.push({
      path: store,
      target: ["[data-tour='vaka-ac']"],
      title: "Vaka ve belge talebi",
      body: "Denetçi vaka açınca kiracıdan Z raporu ve POS dökümü istenir; talep kiracının portalına düşer. Kiracı belgeyi yükleyince fark ek kira taslağına yazılır.",
    });
  if (s.rent)
    steps.push({
      path: "/ciro-kirasi?tur=denetim_farki",
      target: ["a[href$='tur=denetim_farki']"],
      title: "Fark faturaya dönüşür",
      body: "Doğrulanan fark ek kira olarak tahakkuk defterine yazılır ve onaydan sonra ERP'ye partiyle aktarılır. Onaylı kayıt değişmez; düzeltme ayrı satır olur.",
    });
  return steps;
}

const samePath = (stepPath: string, pathname: string) => stepPath.split("?")[0] === pathname;

/** Seçicileri sırayla dener, görünür (boyutu olan) ilk öğeyi döndürür. */
function visibleTarget(sels?: string[]): HTMLElement | null {
  for (const sel of sels ?? []) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

/**
 * Demo için hikâyeli tur: e-postadan gelen ziyaretçiye ürünün değerini tek bir mağaza üzerinden gösterir
 * (bulgu → mağaza sayfasında belgeyle fark → kanıt → vaka → ek kira). Adımlar farklı sayfalardadır; sayfa değişince tur
 * kaldığı adımdan sürer. Arayüz turu (tour.tsx) kullanıcı menüsünden ayrıca açılabilir.
 */
export function StoryTour({ story }: { story: StoryInfo }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const steps = useMemo(() => storySteps(story), [story]);
  const stored = useStored(KEY);
  const n = stored == null ? NaN : Number(stored);
  const i = Number.isInteger(n) && n >= 0 && n < steps.length ? n : null;
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [card, setCard] = useState<{ top: number; left: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const start = () => {
      writeStored(INVITE_KEY, "hikaye");
      writeStored(KEY, "0");
      if (!samePath(steps[0].path, window.location.pathname)) router.push(steps[0].path);
    };
    window.addEventListener(STORY_EVENT, start);
    return () => window.removeEventListener(STORY_EVENT, start);
  }, [steps, router]);

  const go = useCallback(
    (to: number) => {
      writeStored(KEY, String(to));
      if (!samePath(steps[to].path, pathname)) router.push(steps[to].path);
    },
    [pathname, router, steps],
  );
  const finish = useCallback((v: "bitti" | "kapatildi") => writeStored(KEY, v), []);

  const here = i != null && samePath(steps[i].path, pathname);
  const measure = useCallback(() => {
    if (i == null) return;
    const r = here ? (visibleTarget(steps[i].target)?.getBoundingClientRect() ?? null) : null;
    setRect(r);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(360, vw - 24);
    const h = cardRef.current?.offsetHeight || 240;
    // Hedefin altına, sığmazsa üstüne; ikisine de sığmazsa (uzun kart, telefon) ekranın sağ altına.
    const corner = { top: Math.max(12, vh - h - 12), left: Math.max(12, vw - w - 12) };
    if (!r) return setCard(corner);
    const left = Math.max(12, Math.min(r.left, vw - w - 12));
    if (r.bottom + 10 + h <= vh - 12) setCard({ top: r.bottom + 10, left });
    else if (r.top - 10 - h >= 12) setCard({ top: r.top - 10 - h, left });
    else setCard(corner);
  }, [i, here, steps]);

  // Sayfa akışla geldiği için hedef birkaç yüz milisaniye sonra çıkabilir: bulunana kadar (en çok 6 sn) beklenir,
  // sonra üst çubuğun altına kaydırılır ve kart konumlanır.
  useEffect(() => {
    if (i == null || !here) return;
    const sels = steps[i].target;
    let tries = 0;
    let timer: number | undefined;
    let frame = 0;
    const find = () => {
      const el = visibleTarget(sels);
      if (sels && !el && tries++ < 40) {
        timer = window.setTimeout(find, 150);
        return;
      }
      if (el) {
        // Üst çubuk ve (mağaza sayfasındaki gibi) yapışkan bölüm çubuğu hedefin başlığını örtmesin.
        let bar = document.querySelector("header")?.getBoundingClientRect().bottom ?? 72;
        const nav = document.querySelector<HTMLElement>("[data-section-nav]");
        if (nav) bar = Math.max(bar, (parseFloat(getComputedStyle(nav).top) || 0) + nav.offsetHeight);
        el.style.scrollMarginTop = `${Math.round(bar + 12)}px`;
        el.scrollIntoView({ block: "start" });
      }
      frame = requestAnimationFrame(() => {
        measure();
        frame = requestAnimationFrame(measure);
      });
    };
    find();
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [i, here, steps, measure]);

  useEffect(() => {
    if (i == null) return;
    const id = requestAnimationFrame(measure);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish("kapatildi");
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [i, measure, finish]);

  if (i == null) return null;
  const step = steps[i];
  const last = i === steps.length - 1;
  const nextLabel = step.next ? t(step.next, { ad: story.name }) : t("İleri");
  return (
    <div className="no-print" role="dialog" aria-modal="false" aria-label={t("Hikâye turu")}>
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[65] rounded-[12px] transition-all duration-150"
          style={{ top: rect.top - 5, left: rect.left - 5, width: rect.width + 10, height: rect.height + 10, boxShadow: "0 0 0 2px var(--color-brand-500), 0 0 0 9999px rgba(1, 4, 9, 0.38)" }}
        />
      ) : null}
      <div
        ref={cardRef}
        style={{ top: card?.top ?? -9999, left: card?.left ?? -9999 }}
        className="fixed z-[70] w-[360px] max-w-[calc(100vw-24px)] rounded-[12px] border border-line bg-surface p-4 text-[13px] text-ink shadow-[var(--shadow-pop)]"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11.5px] font-medium text-brand-600">{t("Hikâye turu · {i} / {n}", { i: i + 1, n: steps.length })}</p>
          <button type="button" onClick={() => finish("kapatildi")} className="flex size-6 items-center justify-center rounded-[6px] text-ink-3 hover:bg-hover" aria-label={t("Turu kapat")}>
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
        <p className="mt-1 font-display text-[15px] font-bold">{t(step.title)}</p>
        <p className="mt-1 leading-relaxed text-ink-2">{t(step.body, { ad: story.name })}</p>
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {!here ? (
            <Link href={step.path} className="mr-auto text-[12.5px] font-medium text-brand-600 hover:underline">
              {t("Bu adımın ekranını aç")}
            </Link>
          ) : null}
          {i > 0 ? (
            <button type="button" onClick={() => go(i - 1)} className="h-8 rounded-[8px] border border-line-strong bg-surface-2 px-3 text-[12.5px] hover:bg-hover">
              {t("Geri")}
            </button>
          ) : null}
          {last ? (
            <>
              {story.cta ? (
                <button
                  type="button"
                  onClick={() => {
                    finish("bitti");
                    window.dispatchEvent(new Event(MEETING_EVENT));
                  }}
                  className="h-8 rounded-[8px] border border-line-strong bg-surface px-3 text-[12.5px] font-medium hover:bg-hover"
                >
                  {t("Görüşme talep edin")}
                </button>
              ) : null}
              <button type="button" autoFocus onClick={() => finish("bitti")} className="h-8 rounded-[8px] border border-black/15 bg-action px-3 text-[12.5px] font-semibold text-white hover:bg-action-hover">
                {t("Bitir")}
              </button>
            </>
          ) : (
            <button type="button" autoFocus onClick={() => go(i + 1)} className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-black/15 bg-action px-3 text-[12.5px] font-semibold text-white hover:bg-action-hover">
              {nextLabel} <ArrowRight className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * İlk girişte ana sayfada, içeriğin akışında duran kapatılabilir davet satırı (hiçbir kartın üstüne binmez).
 * Demoda hikâye turunu, öteki durumlarda arayüz turunu önerir.
 */
export function TourInvite({ story }: { story: StoryInfo | null }) {
  const t = useT();
  const pathname = usePathname();
  const home = pathname === "/panel" || pathname === "/portal";
  const hydrated = useHydrated();
  const invited = useStored(INVITE_KEY);
  const storyState = useStored(KEY);
  if (!hydrated || !home || invited || storyState) return null;
  const close = (v: string) => writeStored(INVITE_KEY, v);
  return (
    <div role="status" className="no-print mx-auto mt-4 w-full max-w-[1400px] px-3 sm:px-5 xl:px-0">
      <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-brand-200 bg-brand-50 px-4 py-3 text-[13.5px] text-ink sm:flex-row sm:items-center">
        <BookOpenText className="hidden size-5 shrink-0 text-brand-600 sm:block" aria-hidden />
        <p className="min-w-0 flex-1">
          {story ? (
            <>
              <span className="font-semibold">{t("Demoyu iki dakikada gezin.")}</span> {t("{ad} mağazasının eksik beyanının nasıl bulunduğunu ve ek kiraya nasıl dönüştüğünü {n} adımda görün.", { ad: story.name, n: storySteps(story).length })}
            </>
          ) : (
            <>
              <span className="font-semibold">{t("Uygulamayı bir dakikada tanıyın")}.</span> {t("Menü, arama, kısayollar ve hesap açıklamaları üzerinden kısa bir tur.")}
            </>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              close(story ? "hikaye" : "tur");
              window.dispatchEvent(new Event(story ? STORY_EVENT : TOUR_EVENT));
            }}
            className="h-9 rounded-[10px] border border-action bg-action px-3.5 text-[13px] font-semibold text-white hover:bg-action-hover"
          >
            {story ? t("Hikâyeyi başlat") : t("Turu başlat")}
          </button>
          {story ? (
            <button
              type="button"
              onClick={() => {
                close("tur");
                window.dispatchEvent(new Event(TOUR_EVENT));
              }}
              className="h-9 rounded-[10px] px-2.5 text-[13px] text-ink-2 hover:bg-brand-100"
            >
              {t("Arayüz turu")}
            </button>
          ) : null}
          <button type="button" onClick={() => close("kapatildi")} className="flex size-9 items-center justify-center rounded-[10px] text-ink-3 hover:bg-brand-100 hover:text-ink" aria-label={t("Kapat")}>
            <X className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
