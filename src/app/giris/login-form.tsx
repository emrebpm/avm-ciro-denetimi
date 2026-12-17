"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowLeft, Bot, ArrowRight, Mail, MonitorPlay } from "lucide-react";
import { login, type LoginState } from "./actions";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type DemoAccount = { email: string; label: string; role: string };
type Step = "secim" | "eposta" | "demo";

const option =
  "group flex h-12 w-full items-center gap-3 rounded-[12px] border border-white/15 bg-white/[0.04] px-4 text-left text-[14.5px] font-medium text-white transition-colors hover:border-white/30 hover:bg-white/[0.09] disabled:opacity-60";
/** Açılış sayfasında demo seçeneği birincil eylemdir: sayfanın birincil düğmesiyle aynı petrol yeşili. */
const optionPrimary =
  "group flex h-12 w-full items-center gap-3 rounded-[12px] border border-[#3cc6b3]/55 bg-[#0e7c73] px-4 text-left text-[14.5px] font-semibold text-white transition-colors hover:bg-[#10897f] disabled:opacity-60";
const field =
  "h-11 w-full rounded-[10px] border border-white/15 bg-white/[0.05] px-3.5 text-[15px] text-white transition-[border-color,box-shadow] placeholder:text-white/35 hover:border-white/25 focus:border-white/60 focus:ring-[3px] focus:ring-white/10 focus:outline-none focus-visible:outline-none";

/**
 * Giriş kartı: önce yöntem seçilir (e-posta ya da demo hesabı), sonra ilgili adım açılır.
 * Hatalı girişte kart doğrudan e-posta adımında kalır ve hata gösterilir.
 *
 * variant "landing": açılış sayfasının giriş penceresindeki kart (login-dialog.tsx). Sayfanın ana başlığı kartın
 * dışında olduğu için başlık h2'dir, demo seçeneği öne çıkar ve sayfadaki "#demo" bağlantıları demo listesini açar.
 */
export function LoginPanel({
  donus,
  demoAccounts,
  demoPassword,
  support,
  variant = "plain",
  selfReset = false,
}: {
  donus?: string;
  demoAccounts: DemoAccount[];
  demoPassword?: string;
  support: string;
  variant?: "plain" | "landing";
  /** E-postayla şifre sıfırlama açık (demo değil, e-posta servisi tanımlı): "Şifremi unuttum" sıfırlama ekranına gider. */
  selfReset?: boolean;
}) {
  const t = useT();
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [step, setStep] = useState<Step>("secim");
  // Hata yalnız gönderimin yapıldığı adımda gösterilir (e-posta hatası demo listesine taşınmaz).
  const [origin, setOrigin] = useState<Step | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const current = step;
  const [showPass, setShowPass] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const shownError = state.error && origin === "eposta" ? state : null;
  const emailInvalid = shownError?.field === "email" || shownError?.field === "both";
  const passInvalid = shownError?.field === "password" || shownError?.field === "both";
  const invalidCls = "border-[#ff6b5e]/70 hover:border-[#ff6b5e]/80";
  const landing = variant === "landing";
  const hasDemo = demoAccounts.length > 0;
  // E-posta adımı açılınca imleç e-posta alanına gelir.
  useEffect(() => {
    if (step === "eposta") emailRef.current?.focus();
  }, [step]);
  // Sayfadaki "Canlı demoyu açın" bağlantıları (#demo) kartı demo listesine çevirir; e-postadaki
  // adres #demo ile açılırsa da liste açık gelir.
  useEffect(() => {
    if (!hasDemo) return;
    const sync = () => {
      if (window.location.hash === "#demo") setStep("demo");
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [hasDemo]);

  const loginAs = (email: string) => {
    setOrigin("demo");
    if (emailRef.current) emailRef.current.value = email;
    if (passRef.current && demoPassword) passRef.current.value = demoPassword;
    formRef.current?.requestSubmit();
  };
  const back = () => {
    setStep("secim");
    if (window.location.hash === "#demo") history.replaceState(null, "", window.location.pathname + window.location.search);
  };

  const Heading = landing ? "h2" : "h1";
  const title =
    current === "secim"
      ? landing
        ? t("Platforma giriş")
        : t("AVM Ciro Denetimi'ne giriş yapın")
      : current === "eposta"
        ? t("E-posta ile giriş")
        : t("Demo hesabı seçin");
  const intro =
    current === "secim"
      ? landing
        ? hasDemo
          ? t("Demo hesaplarıyla tüm ekranları kurgusal veriyle gezin; kayıt gerekmez. Müşteriyseniz kurumsal e-postanızla girin.")
          : t("AVM yönetimi ve kiracılar aynı adresten, kendi yetkileriyle girer.")
        : t("Z raporu, POS ve banka verisini yükleyin; AI tüm denetim testlerini çalıştırıp bulguları ve raporu hazırlasın. AVM yönetimi ve kiracılar aynı adresten, kendi yetkileriyle girer.")
      : current === "eposta"
        ? t("Size tanımlanan kurumsal e-posta adresi ve şifrenizle girin.")
        : t("Bir rol seçin, o rolün ekranlarıyla açılır. Şifre: {sifre}", { sifre: demoPassword ?? "" });

  const demoButton = hasDemo ? (
    <button type="button" className={landing ? optionPrimary : option} onClick={() => setStep("demo")}>
      <MonitorPlay className={cn("size-[18px]", landing ? "text-white" : "text-white/75")} strokeWidth={1.75} aria-hidden />
      <span className="flex-1">{landing ? t("Canlı demoyu açın") : t("Demo hesabıyla dene")}</span>
      <ArrowRight className={cn("size-4 transition-transform group-hover:translate-x-0.5", landing ? "text-white/70" : "text-white/40")} aria-hidden />
    </button>
  ) : null;
  const emailButton = (
    <button type="button" className={option} onClick={() => setStep("eposta")}>
      <Mail className="size-[18px] text-white/75" strokeWidth={1.75} aria-hidden />
      <span className="flex-1">{t("E-posta ile devam et")}</span>
      <ArrowRight className="size-4 text-white/40 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );

  return (
    <div
      className={cn(
        "w-full max-w-[420px] rounded-[22px] border border-white/10 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl",
        landing ? "bg-[#0c1323] p-6 sm:p-7" : "bg-[#0f1b33]/[0.92] p-7 sm:p-8",
      )}
    >
      {current !== "secim" ? (
        <button type="button" onClick={back} className="-mt-1 mb-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-white/60 hover:text-white">
          <ArrowLeft className="size-4" aria-hidden /> {t("Geri")}
        </button>
      ) : null}

      {current === "secim" && !landing ? (
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-[4px] border border-white/15 bg-white/[0.06] px-2 py-1 text-[12px] font-semibold text-white/90">
          <Bot className="size-3.5" aria-hidden /> {t("AI destekli ciro denetimi")}
        </p>
      ) : null}
      <Heading className={cn("font-display leading-[1.15] font-semibold tracking-[-0.025em]", landing ? "text-[22px]" : "text-[26px]")}>{title}</Heading>
      <p className="mt-2 text-[14px] leading-relaxed text-white/65">{intro}</p>

      {/* Form her adımda sayfada kalır; demo seçimi de aynı formu gönderir. */}
      <form ref={formRef} action={action} onSubmit={() => current === "eposta" && setOrigin("eposta")} noValidate className={cn("mt-6 space-y-4", current !== "eposta" && "hidden")}>
        {donus ? <input type="hidden" name="donus" value={donus} /> : null}
        <div className="space-y-1.5">
          <label htmlFor="email" className="block text-[13px] font-medium text-white/80">
            {t("E-posta adresi")}
          </label>
          <input
            ref={emailRef}
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            placeholder="ad.soyad@sirket.com.tr"
            defaultValue={state.email}
            required
            aria-invalid={emailInvalid || undefined}
            aria-describedby={emailInvalid ? "giris-hata" : undefined}
            className={cn(field, emailInvalid && invalidCls)}
          />
        </div>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor="password" className="block text-[13px] font-medium text-white/80">
              {t("Şifre")}
            </label>
            {selfReset ? (
              <a href="/sifremi-unuttum" className="text-[12.5px] text-white/55 hover:text-white">
                {t("Şifremi unuttum")}
              </a>
            ) : (
              <button type="button" onClick={() => setShowReset((v) => !v)} aria-expanded={showReset} aria-controls="sifre-yardim" className="text-[12.5px] text-white/55 hover:text-white">
                {t("Şifremi unuttum")}
              </button>
            )}
          </div>
          <div className="relative">
            <input
              ref={passRef}
              id="password"
              name="password"
              type={showPass ? "text" : "password"}
              autoComplete="current-password"
              placeholder={t("Şifreniz")}
              required
              aria-invalid={passInvalid || undefined}
              aria-describedby={passInvalid ? "giris-hata" : undefined}
              className={cn(field, "pr-20", passInvalid && invalidCls)}
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              aria-pressed={showPass}
              className="absolute inset-y-0 right-2 my-auto h-7 rounded-[6px] px-2 text-[12px] font-medium text-white/60 hover:bg-white/10 hover:text-white"
            >
              {showPass ? t("Gizle") : t("Göster")}
            </button>
          </div>
          {showReset ? (
            <div id="sifre-yardim" className="rounded-[10px] border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-white/70">
              {t(
                "Şifrenizi kurumunuzun sistem yöneticisi Yönetim → Kullanıcılar ekranından geçici şifreyle sıfırlar; geçici şifreyle girdiğinizde kendi şifrenizi belirlersiniz. Kiracıysanız AVM yönetiminizden yeni davet bağlantısı isteyin. Yöneticinize ulaşamıyorsanız",
              )}{" "}
              <a href={`mailto:${support}?subject=${encodeURIComponent("AVM Ciro Denetimi şifre sıfırlama")}`} className="text-white underline decoration-white/30 underline-offset-[3px]">
                {t("BPM destek")}
              </a>
              .
            </div>
          ) : null}
        </div>
        {shownError ? (
          <p id="giris-hata" role="alert" className="rounded-[10px] border border-[#ff6b5e]/35 bg-[#ff6b5e]/10 px-3.5 py-2.5 text-[13px] text-[#ffb4ac]">
            {t(shownError.error ?? "")}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className="flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#fff] text-[14.5px] font-semibold text-[#0f1b33] transition-colors hover:bg-[#fff]/90 disabled:opacity-60">
          {pending ? t("Giriş yapılıyor…") : t("Giriş yap")}
          {pending ? null : <ArrowRight className="size-4" aria-hidden />}
        </button>
      </form>

      {current === "secim" ? (
        <div className={cn("space-y-2.5", landing ? "mt-6" : "mt-7")}>
          {landing ? (
            <>
              {demoButton}
              {emailButton}
            </>
          ) : (
            <>
              {emailButton}
              {demoButton}
            </>
          )}
          <p className="pt-3 text-center text-[13px] text-white/55">
            {t("Hesabınız yok mu?")}{" "}
            <a href={`mailto:${support}?subject=${encodeURIComponent("AVM Ciro Denetimi erişim talebi")}`} className="font-medium text-white underline decoration-white/30 underline-offset-[3px] hover:decoration-white">
              {t("Erişim isteyin")}
            </a>
          </p>
        </div>
      ) : null}

      {current === "demo" && state.error && origin === "demo" ? (
        <p role="alert" className="mt-5 rounded-[10px] border border-[#ff6b5e]/35 bg-[#ff6b5e]/10 px-3.5 py-2.5 text-[13px] text-[#ffb4ac]">
          {t(state.error)}
        </p>
      ) : null}
      {current === "demo" ? (
        <div className="mt-6 max-h-[340px] divide-y divide-white/[0.08] overflow-y-auto rounded-[12px] [color-scheme:dark] [scrollbar-width:thin] border border-white/12">
          {demoAccounts.map((a) => (
            <button
              key={a.email}
              type="button"
              onClick={() => loginAs(a.email)}
              disabled={pending}
              className="group flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.06] disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium text-white">{a.label}</span>
                <span className="block truncate text-[12.5px] text-white/50">{a.role}</span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-white/30 transition-colors group-hover:text-white" aria-hidden />
            </button>
          ))}
        </div>
      ) : null}

      <p className={cn("border-t border-white/[0.08] pt-4 text-[11.5px] leading-relaxed text-white/45", landing ? "mt-6" : "mt-7")}>
        {t("Kişisel verileriniz 6698 sayılı KVKK kapsamında kira sözleşmesinin ifası amacıyla işlenir. Ayrıntılar:")}{" "}
        <a href="/aydinlatma" className="text-white/70 underline underline-offset-2 hover:text-white">
          {t("KVKK Aydınlatma Metni")}
        </a>
        .
      </p>
    </div>
  );
}
