"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

const OPEN_HASHES = ["#giris", "#demo"];

/**
 * Açılış sayfasının giriş penceresi: giriş kartı sayfada değil, bu pencerede durur. Sayfadaki "#giris" ve
 * "#demo" bağlantıları pencereyi açar ("#demo" kartı demo listesine çevirir); e-postadaki bağlantı #demo ile
 * gelirse sayfa demo listesi açık yüklenir. Kapanınca adres çubuğundaki işaret temizlenir.
 * Kart pencerede hep yüklü kalır: hatalı girişte yazılan e-posta ve hata mesajı kaybolmaz.
 */
export function LoginDialog({ children, closeLabel }: { children: ReactNode; closeLabel: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const sync = () => {
      const open = OPEN_HASHES.includes(window.location.hash);
      if (open && !dialog.open) dialog.showModal();
      if (!open && dialog.open) dialog.close();
    };
    const onClose = () => {
      if (OPEN_HASHES.includes(window.location.hash)) history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    sync();
    window.addEventListener("hashchange", sync);
    dialog.addEventListener("close", onClose);
    return () => {
      window.removeEventListener("hashchange", sync);
      dialog.removeEventListener("close", onClose);
    };
  }, []);
  return (
    <dialog
      ref={ref}
      id="giris"
      aria-label={closeLabel}
      // Pencerenin dışına tıklanınca kapanır (karta tıklama pencereyi kapatmaz).
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="m-auto w-[min(440px,calc(100vw-24px))] max-w-none overflow-visible bg-transparent p-0 text-white backdrop:bg-[#04070e]/75 backdrop:backdrop-blur-[3px]"
    >
      <div id="demo" className="relative">
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label={closeLabel}
          className="absolute top-3.5 right-3.5 z-10 grid size-8 place-items-center rounded-[8px] text-white/60 hover:bg-white/10 hover:text-white"
        >
          <X className="size-[18px]" aria-hidden />
        </button>
        {children}
      </div>
    </dialog>
  );
}
