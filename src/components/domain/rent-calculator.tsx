"use client";

import { useState } from "react";
import { breakpoint, calculateRent } from "@/domain/rent";
import type { RentTier } from "@/db/schema";
import { formatTL } from "@/lib/format";
import { AMOUNT_HINT, parseAmount } from "@/lib/number";

/** Kira hesaplayıcı: girilen aylık ciro için asgari kira, ciro kirası ve ödenecek kira. */
export function RentCalculator({ minRent, tiers, initial }: { minRent: number; tiers: RentTier[]; initial: number }) {
  const [v, setV] = useState(String(Math.round(initial)));
  const parsed = parseAmount(v);
  const error = v.trim() === "" ? "Aylık ciroyu girin" : parsed == null ? `Tutar okunamadı. ${AMOUNT_HINT}` : parsed < 0 ? "Ciro negatif olamaz" : null;
  const turnover = error ? 0 : parsed!;
  const r = calculateRent(turnover, minRent, tiers);
  const bp = breakpoint(minRent, tiers);
  return (
    <div className="space-y-3 text-[13px]">
      <label className="block">
        <span className="mb-1.5 block font-medium text-ink-2">Aylık ciro (KDV hariç, TL)</span>
        <input
          inputMode="decimal"
          value={v}
          onChange={(e) => setV(e.target.value)}
          aria-invalid={!!error}
          aria-describedby="hesap-hata"
          className={`h-9 w-full rounded-[var(--radius-control)] border bg-surface px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-100 ${error ? "border-critical" : "border-line-strong focus:border-brand-500"}`}
        />
        <span id="hesap-hata" className={`mt-1 block text-[12px] ${error ? "text-critical" : "text-ink-3"}`}>{error ?? AMOUNT_HINT}</span>
      </label>
      {error ? null : (
      <>
      <dl className="space-y-1.5">
        <div className="flex justify-between"><dt className="text-ink-3">Asgari kira</dt><dd className="num">{formatTL(r.minRent)}</dd></div>
        <div className="flex justify-between"><dt className="text-ink-3">Ciro kirası (kademeli)</dt><dd className="num">{formatTL(r.turnoverRent)}</dd></div>
        <div className="flex justify-between border-t border-line pt-1.5"><dt className="font-medium">Ödenecek kira</dt><dd className="num font-semibold">{formatTL(r.payableRent)}</dd></div>
        <div className="flex justify-between"><dt className="text-ink-3">Asgari kiranın üstü</dt><dd className="num">{formatTL(r.additionalRent)}</dd></div>
        <div className="flex justify-between"><dt className="text-ink-3">Ciro kirası eşiği</dt><dd className="num">{formatTL(bp)}</dd></div>
      </dl>
      <p className="text-[12px] text-ink-3">
        {turnover >= bp ? "Ciro eşiğin üzerinde: her 1 TL eksik beyan kira gelirini düşürür." : `Eşiğe ${formatTL(bp - turnover)} kaldı; altında eksik beyan kirayı etkilemez.`}
      </p>
      </>
      )}
    </div>
  );
}
