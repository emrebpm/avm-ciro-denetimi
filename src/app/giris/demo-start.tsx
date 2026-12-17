"use client";

import { useActionState, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { login, type LoginState } from "./actions";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type DemoAccount = { email: string; label: string; role: string };

/** Sayfadaki iki seçici (üst ve alt blok) aynı rolü gösterir: biri değişince öteki de değişir. */
const ROLE_EVENT = "avm:demo-rolu";

/**
 * Açılış sayfasındaki "Demo rolü + Canlı demoyu açın" satırı: seçilen demo hesabıyla tek tıkla girer.
 * Giriş kartındaki demo listesiyle aynı sunucu eylemini (login) kullanır; şifre yalnız demo ortamında gelir.
 * kaynak: e-postadaki bağlantının kaynak kodu (?k=); demo girişi sayımına ve görüşme talebine eklenir.
 */
export function DemoStart({
  accounts,
  password,
  donus,
  defaultIndex = 0,
  id,
  kaynak,
}: {
  accounts: DemoAccount[];
  password: string;
  donus?: string;
  defaultIndex?: number;
  id: string;
  kaynak?: string;
}) {
  const t = useT();
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [email, setEmail] = useState(accounts[Math.min(defaultIndex, accounts.length - 1)]?.email ?? "");
  const selected = accounts.find((a) => a.email === email);
  useEffect(() => {
    if (kaynak) sessionStorage.setItem("avm_demo_kaynak", kaynak);
    const sync = (e: Event) => setEmail((e as CustomEvent<string>).detail);
    window.addEventListener(ROLE_EVENT, sync);
    return () => window.removeEventListener(ROLE_EVENT, sync);
  }, [kaynak]);
  return (
    <form action={action} className="mx-auto w-full max-w-[680px]">
      <input type="hidden" name="password" value={password} />
      {donus ? <input type="hidden" name="donus" value={donus} /> : null}
      {kaynak ? <input type="hidden" name="kaynak" value={kaynak} /> : null}
      <div className="flex flex-col justify-center gap-3 sm:flex-row">
        <div className="relative sm:w-[330px]">
          <label htmlFor={id} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-[13px] text-white/45">
            {t("Demo rolü")}
          </label>
          <select
            id={id}
            name="email"
            value={email}
            onChange={(e) => window.dispatchEvent(new CustomEvent(ROLE_EVENT, { detail: e.target.value }))}
            title={selected?.role}
            className="h-12 w-full cursor-pointer appearance-none truncate rounded-[8px] border border-white/10 bg-white/[0.035] pr-10 pl-[104px] text-left text-[15px] text-[#e3e8ef] transition-colors [color-scheme:dark] hover:border-white/20 focus:border-[#3cc6b3]/70 focus:ring-[3px] focus:ring-[#3cc6b3]/15 focus:outline-none"
          >
            {accounts.map((a) => (
              <option key={a.email} value={a.email} className="bg-[#0c1323] text-white">
                {a.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-4 size-4 -translate-y-1/2 text-white/45" aria-hidden />
        </div>
        <button
          type="submit"
          disabled={pending}
          className={cn(
            "inline-flex h-12 items-center justify-center rounded-[8px] bg-[#0e7c73] px-6 text-[16px] font-semibold whitespace-nowrap text-white transition-colors hover:bg-[#10897f] disabled:opacity-70",
            "shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_0_0_1px_rgba(60,198,179,0.55),0_6px_24px_-6px_rgba(18,150,138,0.55)]",
          )}
        >
          {pending ? t("Demo açılıyor…") : t("Canlı demoyu açın")}
        </button>
      </div>
      {state.error ? (
        <p role="alert" className="mx-auto mt-4 max-w-[480px] rounded-[8px] border border-[#ff6b5e]/35 bg-[#ff6b5e]/10 px-3.5 py-2.5 text-[13px] text-[#ffb4ac]">
          {t(state.error)}
        </p>
      ) : null}
    </form>
  );
}
