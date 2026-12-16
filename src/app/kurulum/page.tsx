import { redirect } from "next/navigation";
import { needsSetup } from "@/server/services/organization";
import { BPM } from "@/lib/brand";
import { SetupForm } from "./setup-form";

export const metadata = { title: "Kurulum" };

/**
 * İlk kurulum: boş (demo olmayan) veritabanında kuruluş, ilk AVM ve sistem yöneticisi açılır.
 * Ekran yalnız hiç kullanıcı yokken ve KURULUM_ANAHTARI tanımlıyken çalışır; anahtarı ortamı kuran kişi iletir.
 */
export default async function SetupPage() {
  if (process.env.DEMO_MODE === "true" || !(await needsSetup())) redirect("/giris");
  const enabled = Boolean(process.env.KURULUM_ANAHTARI);
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-12 items-center gap-3 bg-nav px-5 text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/bpm-logo-white.png" alt="BPM" width={56} height={24} className="h-6 w-auto" />
        <span aria-hidden className="h-4 w-px bg-white/25" />
        <span className="text-[14px] font-semibold">AVM Ciro Denetimi</span>
      </header>
      <main className="mx-auto max-w-[640px] px-4 py-8">
        <h1 className="text-[22px] font-semibold text-ink">Platform kurulumu</h1>
        <p className="mt-1.5 text-[14px] text-ink-2">
          Şirketinizi, ilk AVM&apos;nizi ve sistem yöneticisi hesabınızı oluşturun. Kurulum bir kez yapılır; sonraki kullanıcıları yönetici hesabından eklersiniz.
        </p>
        {enabled ? (
          <SetupForm />
        ) : (
          <p className="mt-6 rounded-[6px] border border-[#d4a72c66] bg-warn-bg px-4 py-3 text-[13.5px] text-ink-2">
            Bu ortamda kurulum anahtarı tanımlanmamış. Kurulum için {BPM.support} adresine yazın.
          </p>
        )}
      </main>
    </div>
  );
}
