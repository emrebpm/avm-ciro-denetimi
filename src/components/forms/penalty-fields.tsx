"use client";

import { useState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { calculateRent } from "@/domain/rent";
import { describePenalty, latePenalty, PENALTY_BASIS_LABELS, PENALTY_BASES, PENALTY_METHOD_LABELS, PENALTY_METHODS, type PenaltyBasis, type PenaltyMethod, type PenaltyTerms } from "@/domain/penalty";
import { formatTL } from "@/lib/format";
import { parseAmount } from "@/lib/number";
import type { RentTier } from "@/db/schema";

const num = (v: number | null) => (v == null ? "" : String(v).replace(".", ","));

/**
 * Geç beyan cezası alanları: yönteme göre matrah/oran veya tutar gösterilir, örnek gecikmeyle canlı hesap yapılır.
 * Örnek, sözleşmenin güncel asgari kirası ve son 12 ayın ortalama cirosuyla hesaplanır.
 */
export function PenaltyFields({ leaseId, initial, text, minRent, tiers, avgMonthly }: { leaseId: number; initial: PenaltyTerms; text: string | null; minRent: number; tiers: RentTier[]; avgMonthly: number | null }) {
  const [method, setMethod] = useState<PenaltyMethod>(initial.method);
  const [basis, setBasis] = useState<PenaltyBasis>(initial.basis);
  const [rate, setRate] = useState(initial.rate == null ? "" : num(Math.round(initial.rate * 1e6) / 1e4));
  const [amount, setAmount] = useState(num(initial.amount));
  const [grace, setGrace] = useState(String(initial.graceDays));
  const [cap, setCap] = useState(num(initial.cap));
  const [days, setDays] = useState("5");

  const usesRate = method === "oran" || method === "gunluk_oran";
  const usesAmount = method === "sabit" || method === "gunluk_sabit";
  const terms: PenaltyTerms = {
    method,
    basis,
    rate: usesRate ? (parseAmount(rate) ?? 0) / 100 : null,
    amount: usesAmount ? parseAmount(amount) : null,
    graceDays: Math.max(0, Math.floor(Number(grace) || 0)),
    cap: cap.trim() ? parseAmount(cap) : null,
  };
  const turnover = avgMonthly ?? 0;
  const rent = calculateRent(turnover, minRent, tiers);
  const ex = latePenalty(terms, { daysLate: Number(days) || 0, minRent, turnoverRent: rent.turnoverRent, payableRent: rent.payableRent, netTurnover: turnover });

  return (
    <div className="space-y-3">
      <input type="hidden" name="leaseId" value={leaseId} />
      <Field label="Ceza yöntemi" htmlFor="pm">
        <Select id="pm" name="method" value={method} onChange={(e) => setMethod(e.target.value as PenaltyMethod)}>
          {PENALTY_METHODS.map((m) => (
            <option key={m} value={m}>
              {PENALTY_METHOD_LABELS[m]}
            </option>
          ))}
        </Select>
      </Field>
      {usesRate ? (
        <div className="grid grid-cols-[1fr_128px] gap-2">
          <Field label="Matrah" htmlFor="pb">
            <Select id="pb" name="basis" value={basis} onChange={(e) => setBasis(e.target.value as PenaltyBasis)}>
              {PENALTY_BASES.map((b) => (
                <option key={b} value={b}>
                  {PENALTY_BASIS_LABELS[b]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={method === "gunluk_oran" ? "Günlük oran (%)" : "Oran (%)"} htmlFor="pr">
            <Input id="pr" name="rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="5" required />
          </Field>
        </div>
      ) : (
        <input type="hidden" name="basis" value={basis} />
      )}
      {usesAmount ? (
        <Field label={method === "gunluk_sabit" ? "Gün başına tutar (TL)" : "Tutar (TL)"} htmlFor="pa">
          <Input id="pa" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="2.500" required />
        </Field>
      ) : null}
      {method !== "yok" ? (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Hoşgörü (gün)" htmlFor="pg" hint="Bu süre içinde ceza yok">
            <Input id="pg" name="graceDays" type="number" min={0} max={90} value={grace} onChange={(e) => setGrace(e.target.value)} />
          </Field>
          <Field label="Üst sınır (TL)" htmlFor="pc" hint="Dönem başına; boş: sınırsız">
            <Input id="pc" name="cap" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} placeholder="—" />
          </Field>
        </div>
      ) : null}
      <Field label="Sözleşme maddesi (metin)" htmlFor="pt" hint="Sözleşmedeki ifade; hesapta kullanılmaz">
        <Textarea id="pt" name="text" defaultValue={text ?? ""} rows={2} maxLength={500} />
      </Field>
      {method !== "yok" ? (
        <div className="rounded-[var(--radius-control)] border border-line bg-surface-2 px-3 py-2 text-[12.5px]">
          <p className="text-ink-2">{describePenalty(terms)}.</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-ink-3">
            Örnek:
            <input aria-label="Örnek gecikme (gün)" type="number" min={0} max={365} value={days} onChange={(e) => setDays(e.target.value)} className="h-6 w-14 rounded-[3px] border border-line-strong bg-surface px-1 text-right text-[12.5px] text-ink" />
            gün gecikmede
            <strong className="num text-ink">{ex.amount == null ? "—" : formatTL(ex.amount, 2)}</strong>
            {ex.base != null ? <span>(matrah {formatTL(ex.base)}{avgMonthly ? ", son 12 ay ortalama ciroyla" : ""})</span> : null}
            {ex.amount === 0 && ex.daysLate > 0 ? <span>(hoşgörü süresinde)</span> : null}
            {ex.capped ? <span>(üst sınır)</span> : null}
          </p>
        </div>
      ) : null}
    </div>
  );
}
