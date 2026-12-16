"use client";

import { useActionState } from "react";
import { AlertOctagon, Loader2 } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { buttonClass } from "@/components/ui/button";
import { completeSetup, type SetupState } from "./actions";

export function SetupForm() {
  const [state, action, pending] = useActionState<SetupState, FormData>(completeSetup, {});
  const err = (k: string) => state.fieldErrors?.[k];
  const val = (k: string) => state.values?.[k];
  return (
    <form action={action} className="mt-6 space-y-4">
      <Card>
        <CardHeader title="Kurulum anahtarı" description="Ortamı kuran kişi size iletir" />
        <CardBody>
          <Field label="Anahtar" htmlFor="anahtar" error={err("anahtar")}>
            <Input id="anahtar" name="anahtar" type="password" autoComplete="off" required />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Şirket ve ilk AVM" description="Diğer AVM'leri sonra Excel ile ekleyebilirsiniz" />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <Field label="AVM yönetim şirketi" htmlFor="kurulus" error={err("kurulus")} className="sm:col-span-2">
            <Input id="kurulus" name="kurulus" defaultValue={val("kurulus")} placeholder="Ör. Örnek Gayrimenkul Yönetim A.Ş." required />
          </Field>
          <Field label="AVM adı" htmlFor="avmAdi" error={err("avmAdi")}>
            <Input id="avmAdi" name="avmAdi" defaultValue={val("avmAdi")} required />
          </Field>
          <Field label="AVM kodu" htmlFor="avmKodu" error={err("avmKodu")} hint="Excel dosyalarında kullanılır (ör. ANK)">
            <Input id="avmKodu" name="avmKodu" defaultValue={val("avmKodu")} maxLength={10} required className="uppercase" />
          </Field>
          <Field label="İl" htmlFor="il" error={err("il")}>
            <Input id="il" name="il" defaultValue={val("il")} required />
          </Field>
          <Field label="İlçe" htmlFor="ilce" error={err("ilce")}>
            <Input id="ilce" name="ilce" defaultValue={val("ilce")} required />
          </Field>
          <Field label="Kiralanabilir alan (m²)" htmlFor="alan" error={err("alan")}>
            <Input id="alan" name="alan" inputMode="numeric" defaultValue={val("alan")} required />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Sistem yöneticisi" description="Kullanıcıları, kuralları ve veri aktarımını yönetir" />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <Field label="Ad soyad" htmlFor="ad" error={err("ad")}>
            <Input id="ad" name="ad" defaultValue={val("ad")} autoComplete="name" required />
          </Field>
          <Field label="Unvan" htmlFor="unvan" error={err("unvan")}>
            <Input id="unvan" name="unvan" defaultValue={val("unvan")} placeholder="Ör. Finans müdürü" />
          </Field>
          <Field label="Kurumsal e-posta" htmlFor="eposta" error={err("eposta")} className="sm:col-span-2">
            <Input id="eposta" name="eposta" type="email" defaultValue={val("eposta")} autoComplete="email" required />
          </Field>
          <Field label="Şifre" htmlFor="sifre" error={err("sifre")} hint="En az 10 karakter, harf ve rakam">
            <Input id="sifre" name="sifre" type="password" autoComplete="new-password" required />
          </Field>
          <Field label="Şifre (tekrar)" htmlFor="sifre2" error={err("sifre2")}>
            <Input id="sifre2" name="sifre2" type="password" autoComplete="new-password" required />
          </Field>
        </CardBody>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={buttonClass("primary", "md")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Kurulumu tamamla
        </button>
        {state.error ? (
          <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
            <AlertOctagon className="size-4" aria-hidden /> {state.error}
          </p>
        ) : null}
      </div>
    </form>
  );
}
