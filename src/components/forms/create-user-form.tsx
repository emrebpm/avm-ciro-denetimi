"use client";

import { useKeepForm } from "./use-keep-form";
import { useEffect, useState } from "react";
import { AlertOctagon } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { createUser, setUserUnits, type AdminState } from "@/server/actions/admin";

type UnitOpt = { id: number; tenant_id: number; label: string };

/** Kiracının mağazalarını işaret kutularıyla seçtirir (mağaza kullanıcısı yalnız bunları görür). */
function UnitPicker({ units, selected }: { units: UnitOpt[]; selected?: number[] }) {
  if (!units.length) return <p className="text-[12.5px] text-warn">Bu kiracının yetkili AVM&apos;lerinizde sözleşmeli mağazası yok.</p>;
  return (
    <fieldset className="max-h-44 space-y-1 overflow-y-auto rounded-[var(--radius-control)] border border-line bg-surface-2 p-2">
      <legend className="sr-only">Mağazalar</legend>
      {units.map((u) => (
        <label key={u.id} className="flex items-center gap-2 text-[12.5px]">
          <input type="checkbox" name="unitIds" value={u.id} defaultChecked={selected ? selected.includes(u.id) : units.length === 1} className="size-3.5 accent-brand-600" />
          {u.label}
        </label>
      ))}
    </fieldset>
  );
}

/** Mevcut mağaza kullanıcısının mağaza atamasını değiştirme kutusu. */
export function UserUnitsForm({ id, units, selected }: { id: number; units: UnitOpt[]; selected: number[] }) {
  const { state, onSubmit, pending, ref } = useKeepForm<AdminState>(setUserUnits, {});
  return (
    <details className="mt-1 text-[12.5px]">
      <summary className="disclosure font-medium text-brand-600 hover:underline">{selected.length ? `${selected.length} mağaza · değiştir` : "Mağaza atanmamış · ata"}</summary>
      <form ref={ref} onSubmit={onSubmit} className="mt-2 w-72 space-y-2">
        <input type="hidden" name="id" value={id} />
        <UnitPicker units={units} selected={selected} />
        <div className="flex items-center gap-2">
          <button disabled={pending} className={buttonClass("secondary", "sm")}>
            Kaydet
          </button>
          {state.error ? <span role="alert" className="text-critical">{state.error}</span> : state.ok ? <span className="text-good">{state.message}</span> : null}
        </div>
      </form>
    </details>
  );
}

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

export function CreateUserForm({ tenants, malls, units }: { tenants: { id: number; name: string }[]; malls: { id: number; name: string }[]; units: UnitOpt[] }) {
  // Sunucu hatasında (ör. e-posta zaten kayıtlı) girilen alanlar silinmez.
  const { state, onSubmit, pending, ref } = useKeepForm<AdminState>(createUser, {});
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state, ref]);
  const [role, setRole] = useState("denetci");
  const [tenantId, setTenantId] = useState<number | null>(tenants[0]?.id ?? null);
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
      <form ref={ref} onSubmit={onSubmit} className="space-y-3">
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
          <>
            <label className="block">
              <span className="mb-1.5 block font-medium text-ink-2">Kiracı</span>
              <select name="tenantId" value={tenantId ?? ""} onChange={(e) => setTenantId(Number(e.target.value))} className={control}>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {role === "kiraci_magaza" ? (
              <div>
                <span className="mb-1.5 block font-medium text-ink-2">Mağazalar</span>
                <UnitPicker key={tenantId ?? 0} units={units.filter((u) => u.tenant_id === tenantId)} />
                <p className="mt-1 text-[12px] text-ink-3">Mağaza kullanıcısı yalnız işaretlenen mağazaların beyan ve belgelerini görür.</p>
              </div>
            ) : null}
          </>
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
