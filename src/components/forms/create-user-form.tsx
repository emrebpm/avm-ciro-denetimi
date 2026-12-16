"use client";

import { useActionState, useState } from "react";
import { AlertOctagon } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { createUser, type AdminState } from "@/server/actions/admin";

const ROLES: [string, string][] = [
  ["avm_yonetimi", "AVM yönetimi"],
  ["finans", "Finans / kiralama"],
  ["denetci", "Denetçi"],
  ["analist", "Analist"],
  ["sistem_yoneticisi", "Sistem yöneticisi"],
  ["kiraci_merkez", "Kiracı merkez kullanıcısı"],
  ["kiraci_magaza", "Kiracı mağaza kullanıcısı"],
  ["dis_denetci", "Dış denetçi (salt okunur)"],
];

export function CreateUserForm({ tenants, malls }: { tenants: { id: number; name: string }[]; malls: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState<AdminState, FormData>(createUser, {});
  const [role, setRole] = useState("denetci");
  const tenantRole = role.startsWith("kiraci") || role === "dis_denetci";
  const control = "h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";
  return (
    <div className="space-y-3 text-[13px]">
      {state.ok ? (
        <div className="rounded-[var(--radius-control)] border border-[#cfe7da] bg-good-bg p-3">
          <p className="font-medium text-[#0b4a2f]">{state.message}</p>
          <p className="mt-1">
            Geçici şifre: <code className="rounded bg-white px-1.5 py-0.5 font-mono">{state.password}</code>
          </p>
        </div>
      ) : null}
      <form action={action} className="space-y-3">
        <label className="block">
          <span className="mb-1.5 block font-medium text-ink-2">Ad soyad</span>
          <input name="name" required className={control} />
        </label>
        <label className="block">
          <span className="mb-1.5 block font-medium text-ink-2">E-posta</span>
          <input name="email" type="email" required className={control} />
        </label>
        <label className="block">
          <span className="mb-1.5 block font-medium text-ink-2">Unvan</span>
          <input name="title" className={control} />
        </label>
        <label className="block">
          <span className="mb-1.5 block font-medium text-ink-2">Rol</span>
          <select name="role" value={role} onChange={(e) => setRole(e.target.value)} className={control}>
            {ROLES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {tenantRole ? (
          <label className="block">
            <span className="mb-1.5 block font-medium text-ink-2">Kiracı</span>
            <select name="tenantId" className={control}>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="block">
            <span className="mb-1.5 block font-medium text-ink-2">AVM kapsamı</span>
            <select name="mallId" className={control} defaultValue="tum">
              <option value="tum">Tüm AVM&apos;ler</option>
              {malls.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex items-center gap-3">
          <button disabled={pending} className={buttonClass("primary", "md")}>
            Kullanıcı oluştur
          </button>
          {state.error ? (
            <p role="alert" className="flex items-center gap-1.5 text-critical">
              <AlertOctagon className="size-4" aria-hidden /> {state.error}
            </p>
          ) : null}
        </div>
      </form>
    </div>
  );
}
