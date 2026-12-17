"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowLeft, Bot, ArrowRight, Mail, MonitorPlay } from "lucide-react";
import { login, type LoginState } from "./actions";
import { cn } from "@/lib/utils";

type DemoAccount = { email: string; label: string; role: string };
type Step = "secim" | "eposta" | "demo";


const option =
  "group flex h-12 w-full items-center gap-3 rounded-[12px] border border-white/15 bg-white/[0.04] px-4 text-left text-[14.5px] font-medium text-white transition-colors hover:border-white/30 hover:bg-white/[0.09] disabled:opacity-60";
const field =
  "h-11 w-full rounded-[10px] border border-white/15 bg-white/[0.05] px-3.5 text-[15px] text-white transition-[border-color,box-shadow] placeholder:text-white/35 hover:border-white/25 focus:border-white/60 focus:ring-[3px] focus:ring-white/10 focus:outline-none focus-visible:outline-none";

/**
 * Giriş kartı: önce yöntem seçilir (e-posta ya da demo hesabı), sonra ilgili adım açılır.
 * Hatalı girişte kart doğrudan e-posta adımında kalır ve hata gösterilir.
 */
export function LoginPanel({ donus, demoAccounts, demoPassword, support }: { donus?: string; demoAccounts: DemoAccount[]; demoPassword?: string; support: string }) {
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
  // E-posta adımı açılınca imleç e-posta alanına gelir.
  useEffect(() => {
    if (step === "eposta") emailRef.current?.focus();
  }, [step]);

  const loginAs = (email: string) => {
    setOrigin("demo");
    if (emailRef.current) emailRef.current.value = email;
    if (passRef.current && demoPassword) passRef.current.value = demoPassword;
    formRef.current?.requestSubmit();
  };

  return (
    <div className="w-full max-w-[420px] rounded-[22px] border border-white/10 bg-[#14151d]/[0.93] p-7 shadow-[0_40px_100px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:p-8">
      {current !== "secim" ? (
        <button type="button" onClick={() => setStep("secim")} className="-mt-1 mb-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-white/60 hover:text-white">
          <ArrowLeft className="size-4" aria-hidden /> Geri
        </button>
      ) : null}

      {current === "secim" ? (
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-[4px] border border-white/15 bg-white/[0.06] px-2 py-1 text-[12px] font-semibold text-white/90">
          <Bot className="size-3.5" aria-hidden /> AI destekli ciro denetimi
        </p>
      ) : null}
      <h1 className="font-display text-[26px] leading-[1.15] font-semibold tracking-[-0.025em]">
        {current === "secim" ? "AVM Ciro Denetimi'ne giriş yapın" : current === "eposta" ? "E-posta ile giriş" : "Demo hesabı seçin"}
      </h1>
      <p className="mt-2 text-[14px] leading-relaxed text-white/65">
        {current === "secim"
          ? "Z raporu, POS ve banka verisini yükleyin; AI tüm denetim testlerini çalıştırıp bulguları ve raporu hazırlasın. AVM yönetimi ve kiracılar aynı adresten, kendi yetkileriyle girer."
          : current === "eposta"
            ? "Size tanımlanan kurumsal e-posta adresi ve şifrenizle girin."
            : `Bir rol seçin, o rolün ekranlarıyla açılır. Şifre: ${demoPassword}`}
      </p>

      {/* Form her adımda sayfada kalır; demo seçimi de aynı formu gönderir. */}
      <form ref={formRef} action={action} onSubmit={() => current === "eposta" && setOrigin("eposta")} noValidate className={cn("mt-6 space-y-4", current !== "eposta" && "hidden")}>
        {donus ? <input type="hidden" name="donus" value={donus} /> : null}
        <div className="space-y-1.5">
          <label htmlFor="email" className="block text-[13px] font-medium text-white/80">
            E-posta adresi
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
              Şifre
            </label>
            <button type="button" onClick={() => setShowReset((v) => !v)} aria-expanded={showReset} aria-controls="sifre-yardim" className="text-[12.5px] text-white/55 hover:text-white">
              Şifremi unuttum
            </button>
          </div>
          <div className="relative">
            <input
              ref={passRef}
              id="password"
              name="password"
              type={showPass ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Şifreniz"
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
              {showPass ? "Gizle" : "Göster"}
            </button>
          </div>
          {showReset ? (
            <div id="sifre-yardim" className="rounded-[10px] border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-white/70">
              Şifrenizi kurumunuzun sistem yöneticisi <span className="text-white/90">Yönetim → Kullanıcılar</span> ekranından geçici şifreyle sıfırlar; girişten sonra
              Hesabım sayfasında yenisini belirlersiniz. Kiracıysanız AVM yönetiminize yazın. Yöneticinize ulaşamıyorsanız{" "}
              <a href={`mailto:${support}?subject=${encodeURIComponent("AVM Ciro Denetimi şifre sıfırlama")}`} className="text-white underline decoration-white/30 underline-offset-[3px]">
                BPM destek
              </a>
              .
            </div>
          ) : null}
        </div>
        {shownError ? (
          <p id="giris-hata" role="alert" className="rounded-[10px] border border-[#ff6b5e]/35 bg-[#ff6b5e]/10 px-3.5 py-2.5 text-[13px] text-[#ffb4ac]">
            {state.error}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className="flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-white text-[14.5px] font-semibold text-[#0e1113] transition-colors hover:bg-white/90 disabled:opacity-60">
          {pending ? "Giriş yapılıyor…" : "Giriş yap"}
          {pending ? null : <ArrowRight className="size-4" aria-hidden />}
        </button>
      </form>

      {current === "secim" ? (
        <div className="mt-7 space-y-2.5">
          <button type="button" className={option} onClick={() => setStep("eposta")}>
            <Mail className="size-[18px] text-white/75" strokeWidth={1.75} aria-hidden />
            <span className="flex-1">E-posta ile devam et</span>
            <ArrowRight className="size-4 text-white/40 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </button>
          {demoAccounts.length ? (
            <button type="button" className={option} onClick={() => setStep("demo")}>
              <MonitorPlay className="size-[18px] text-white/75" strokeWidth={1.75} aria-hidden />
              <span className="flex-1">Demo hesabıyla dene</span>
              <ArrowRight className="size-4 text-white/40 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </button>
          ) : null}
          <p className="pt-3 text-center text-[13px] text-white/55">
            Hesabınız yok mu?{" "}
            <a href={`mailto:${support}?subject=${encodeURIComponent("AVM Ciro Denetimi erişim talebi")}`} className="font-medium text-white underline decoration-white/30 underline-offset-[3px] hover:decoration-white">
              Erişim isteyin
            </a>
          </p>
        </div>
      ) : null}

      {current === "demo" && state.error && origin === "demo" ? (
        <p role="alert" className="mt-5 rounded-[10px] border border-[#ff6b5e]/35 bg-[#ff6b5e]/10 px-3.5 py-2.5 text-[13px] text-[#ffb4ac]">
          {state.error}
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

      <p className="mt-7 border-t border-white/[0.08] pt-4 text-[11.5px] leading-relaxed text-white/45">
        Kişisel verileriniz 6698 sayılı KVKK kapsamında kira sözleşmesinin ifası amacıyla işlenir. Ayrıntılar:{" "}
        <a href="/aydinlatma" className="text-white/70 underline underline-offset-2 hover:text-white">
          KVKK Aydınlatma Metni
        </a>
        .
      </p>
    </div>
  );
}
