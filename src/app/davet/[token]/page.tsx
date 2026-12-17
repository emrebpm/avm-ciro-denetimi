import type { Metadata } from "next";
import { appDb } from "@/db/client";
import { getT } from "@/lib/i18n/server";
import { isDemoMode } from "@/lib/demo";
import { AuthShell } from "@/components/layout/auth-shell";
import { NewPasswordForm } from "@/components/forms/new-password-form";
import { acceptLink } from "@/server/actions/password-links";
import { readToken } from "@/server/services/user-tokens";

export const metadata: Metadata = { title: "Şifre belirleme", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * Davet ya da şifre sıfırlama bağlantısı: kullanıcı kendi şifresini belirler ve doğrudan girer. Geçersiz bağlantıda
 * hangi hesaba ait olduğu söylenmez.
 */
export default async function InvitePage({ params }: PageProps<"/davet/[token]">) {
  const { token } = await params;
  const t = await getT();
  const link = isDemoMode() ? null : await readToken(appDb, token);
  if (!link) {
    return (
      <AuthShell>
        <h1 className="font-display text-[22px] font-semibold tracking-[-0.01em]">{t("Bağlantı geçerli değil")}</h1>
        <p className="mt-3 text-[14px] leading-relaxed text-white/70">
          {t("Bağlantının süresi dolmuş, daha önce kullanılmış ya da yerine yenisi gönderilmiş olabilir. Davet bağlantısı 14 gün, şifre sıfırlama bağlantısı 2 saat geçerlidir.")}
        </p>
        <p className="mt-3 text-[14px] leading-relaxed text-white/70">{t("Kiracıysanız AVM yönetiminizden yeni davet isteyin. Şifrenizi daha önce belirlediyseniz giriş ekranından girin.")}</p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <a href="/giris" className="flex h-10 items-center rounded-[10px] bg-white px-4 text-[14px] font-semibold text-[#0f1b33] hover:bg-white/90">
            {t("Giriş ekranı")}
          </a>
          <a href="/sifremi-unuttum" className="flex h-10 items-center rounded-[10px] border border-white/20 px-4 text-[14px] font-medium text-white hover:bg-white/10">
            {t("Şifremi unuttum")}
          </a>
        </div>
      </AuthShell>
    );
  }
  const invite = link.kind === "davet";
  return (
    <AuthShell footer={t("Şifreniz yalnız sizde kalır; AVM yönetimi ve BPM göremez.")}>
      <p className="text-[12.5px] font-semibold tracking-[0.06em] text-[#6fd6c7] uppercase">{invite ? t("Davet") : t("Şifre sıfırlama")}</p>
      <h1 className="mt-1.5 font-display text-[22px] font-semibold tracking-[-0.01em]">{invite ? t("Hoş geldiniz, {name}", { name: link.name }) : t("Yeni şifrenizi belirleyin")}</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-white/70">
        {invite
          ? t("Ciro beyanlarınızı bu ekrandan ileteceksiniz. Önce kendi şifrenizi belirleyin; ardından doğrudan giriş yaparsınız.")
          : t("Yeni şifre belirlendiğinde açık oturumlarınız kapanır ve bu cihazda yeniden giriş yapılır.")}
      </p>
      <div className="mt-4 rounded-[10px] border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-[13px]">
        <span className="text-white/55">{t("Giriş e-postanız")}</span>
        <span className="ml-2 font-medium break-all text-white">{link.email}</span>
      </div>
      <NewPasswordForm action={acceptLink} token={token} email={link.email} submitLabel={invite ? t("Şifremi belirle ve gir") : t("Şifreyi kaydet ve gir")} />
    </AuthShell>
  );
}
