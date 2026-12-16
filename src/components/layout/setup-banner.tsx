"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Henüz sözleşme yüklenmemiş ortamda tüm AVM ekranlarının üstünde ince yönlendirme (genel bakış ve aktarım sayfası hariç). */
export function SetupBanner({ canImport }: { canImport: boolean }) {
  const path = usePathname();
  if (path === "/panel" || path.startsWith("/yonetim/veri-aktarimi") || path === "/hesap") return null;
  return (
    <p className="border-b border-[#54aeff66] bg-[#ddf4ff] px-4 py-1.5 text-center text-[12.5px] text-ink-2" role="note">
      <strong className="font-semibold">Veriler henüz yüklenmedi.</strong>{" "}
      {canImport ? (
        <>
          Ekranlar, mağaza ve sözleşme listeniz yüklenince dolar ·{" "}
          <Link href="/yonetim/veri-aktarimi" className="font-medium text-brand-700 underline underline-offset-2">
            Veri aktarımına git
          </Link>
        </>
      ) : (
        "Sistem yöneticiniz mağaza ve sözleşme listesini yüklediğinde ekranlar dolacak."
      )}
    </p>
  );
}
