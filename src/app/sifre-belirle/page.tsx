import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";
import { AuthShell } from "@/components/layout/auth-shell";
import { NewPasswordForm } from "@/components/forms/new-password-form";
import { setOwnPassword } from "@/server/actions/password-links";
import { logout } from "@/app/giris/actions";

export const metadata: Metadata = { title: "Şifre belirleme", robots: { index: false, follow: false } };

/** Yöneticinin verdiği geçici şifreyle giren kullanıcı, uygulamaya geçmeden önce kendi şifresini belirler. */
export default async function SetPasswordPage() {
  const user = await getSessionUser();
  if (!user) redirect("/giris");
  if (!user.mustChangePassword) redirect(homePath(user.role));
  const t = await getT();
  return (
    <AuthShell
      footer={
        <form action={logout}>
          <button type="submit" className="underline decoration-white/25 underline-offset-[3px] hover:text-white">
            {t("Bu hesap benim değil, çıkış yap")}
          </button>
        </form>
      }
    >
      <p className="text-[12.5px] font-semibold tracking-[0.06em] text-[#6fd6c7] uppercase">{t("İlk giriş")}</p>
      <h1 className="mt-1.5 font-display text-[22px] font-semibold tracking-[-0.01em]">{t("Kendi şifrenizi belirleyin")}</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-white/70">
        {t("Geçici şifreyle girdiniz. Devam etmeden önce yalnız sizin bildiğiniz bir şifre belirleyin; diğer cihazlardaki oturumlarınız kapanır.")}
      </p>
      <div className="mt-4 rounded-[10px] border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-[13px]">
        <span className="text-white/55">{t("Giriş e-postanız")}</span>
        <span className="ml-2 font-medium break-all text-white">{user.email}</span>
      </div>
      <NewPasswordForm action={setOwnPassword} email={user.email} submitLabel={t("Şifremi kaydet ve devam et")} />
    </AuthShell>
  );
}
