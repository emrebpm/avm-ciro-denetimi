import type { Metadata } from "next";
import { BPM } from "@/lib/brand";
import { getT } from "@/lib/i18n/server";
import { selfResetAvailable } from "@/server/actions/password-links";
import { AuthShell } from "@/components/layout/auth-shell";
import { ResetRequestForm } from "./reset-form";

export const metadata: Metadata = { title: "Şifremi unuttum", robots: { index: false, follow: false } };

/**
 * Şifre sıfırlama isteği. E-posta servisi (Resend) tanımlı ortamda bağlantı e-postayla gider; demoda ve servis
 * tanımlı değilken yalnız kime başvurulacağı anlatılır.
 */
export default async function ForgotPage() {
  const t = await getT();
  const available = await selfResetAvailable();
  return (
    <AuthShell footer={<a href="/giris" className="underline decoration-white/25 underline-offset-[3px] hover:text-white">{t("Giriş ekranına dön")}</a>}>
      <h1 className="font-display text-[22px] font-semibold tracking-[-0.01em]">{t("Şifremi unuttum")}</h1>
      {available ? (
        <>
          <p className="mt-2 text-[14px] leading-relaxed text-white/70">{t("Hesabınızın e-posta adresini yazın; yeni şifre belirleme bağlantısını gönderelim.")}</p>
          <ResetRequestForm />
        </>
      ) : (
        <div className="mt-3 space-y-3 text-[14px] leading-relaxed text-white/70">
          <p>{t("Bu ortamda şifre e-postayla sıfırlanmıyor.")}</p>
          <p>
            {t("Kiracıysanız AVM yönetiminize yazın: Kullanıcılar ekranından size yeni davet bağlantısı gönderirler. AVM çalışanıysanız kurumunuzun sistem yöneticisi geçici şifre verir; ilk girişte kendi şifrenizi belirlersiniz.")}
          </p>
          <p>
            {t("Yöneticinize ulaşamıyorsanız")}{" "}
            <a href={`mailto:${BPM.support}?subject=${encodeURIComponent("AVM Ciro Denetimi şifre sıfırlama")}`} className="text-white underline decoration-white/30 underline-offset-[3px]">
              {t("BPM destek")}
            </a>
            .
          </p>
        </div>
      )}
    </AuthShell>
  );
}
