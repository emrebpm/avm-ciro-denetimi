import type { ReactNode } from "react";
import { BPM } from "@/lib/brand";

/**
 * Oturum dışı tek kartlık ekranlar (davet, şifre belirleme, şifre sıfırlama): giriş ekranıyla aynı koyu zemin ve kart.
 * Arama motorları dizinlemez (sayfalar metadata ile noindex verir).
 */
export function AuthShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-screen flex-col bg-[#0a1426] text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_70%_55%_at_50%_35%,rgba(14,124,115,0.16),transparent_70%)]" />
      <header className="flex h-16 items-center px-5 sm:px-8">
        <a href="/giris" className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/bpm-logo-white.png" alt="BPM" width={66} height={28} className="h-7 w-auto" />
          <span aria-hidden className="h-5 w-px bg-white/25" />
          <span className="font-display text-[15px] font-semibold tracking-[-0.01em]">AVM Ciro Denetimi</span>
        </a>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-[440px] rounded-[22px] border border-white/10 bg-[#0f1b33]/[0.92] p-7 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.8)] sm:p-8">{children}</div>
        {footer ? <div className="mt-4 max-w-[440px] text-center text-[12.5px] text-white/55">{footer}</div> : null}
      </main>
      <footer className="px-5 pb-5 text-[12px] text-white/50 sm:px-8">
        © 2026 BPM Türkiye ·{" "}
        <a href={`mailto:${BPM.support}`} className="underline decoration-white/25 underline-offset-[3px] hover:text-white">
          {BPM.support}
        </a>
      </footer>
    </div>
  );
}

/** Koyu karttaki giriş alanı (giriş ekranıyla aynı görünüm). */
export const authField =
  "h-11 w-full rounded-[10px] border border-white/15 bg-white/[0.05] px-3.5 text-[15px] text-white transition-[border-color,box-shadow] placeholder:text-white/35 hover:border-white/25 focus:border-white/60 focus:ring-[3px] focus:ring-white/10 focus:outline-none focus-visible:outline-none";
