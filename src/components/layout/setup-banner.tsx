"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Henüz sözleşme yüklenmemiş ortamda tüm AVM ekranlarının üstünde ince yönlendirme (genel bakış ve aktarım sayfası hariç). */
export function SetupBanner({ canImport }: { canImport: boolean }) {
  const path = usePathname();
  if (path === "/panel" || path.startsWith("/yonetim/veri-aktarimi") || path === "/veri-yukleme" || path === "/hesap") return null;
  return (
    <p className="mx-3 mt-4 rounded-[12px] border border-brand-200 bg-brand-50 px-4 py-2 text-center text-[12.5px] text-ink-2 sm:mx-5 xl:mx-auto xl:max-w-[1400px]" role="note">
      <strong className="font-semibold">Veriler henüz yüklenmedi.</strong>{" "}
      {canImport ? (
        <>
          Ekranlar, mağaza ve sözleşme listeniz yüklenince dolar ·{" "}
          <Link href="/yonetim/veri-aktarimi" className="font-medium text-brand-700 underline underline-offset-2">
            Excel ile toplu aktarıma git
          </Link>{" "}
          ·{" "}
          <Link href="/veri-yukleme" className="font-medium text-brand-700 underline underline-offset-2">
            Veri yükleme rehberi
          </Link>
        </>
      ) : (
        "Sistem yöneticiniz mağaza ve sözleşme listesini yüklediğinde ekranlar dolacak."
      )}
    </p>
  );
}
