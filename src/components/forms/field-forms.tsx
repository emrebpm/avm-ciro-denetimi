"use client";

import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { createInterview, createMysteryVisit, createObservation } from "@/server/actions/audit-tests";
import { PAYMENT_METHODS, RECEIPT_GIVEN, RECEIPT_TYPES, STOCK_TRACKING } from "@/domain/field/mystery-shopper";
import { INTERVIEW_SECTIONS, QUESTIONS } from "@/domain/field/interview";
import { AMOUNT_HINT } from "@/lib/number";

export type UnitChoice = { unit_id: number; label: string; mall: string };

/** Mobilde rahat dokunulan kontroller: tek sütun, 40 px yükseklik. */
const touch = "h-10 text-[15px] md:h-8 md:text-[14px]";

function UnitSelect({ units, value }: { units: UnitChoice[]; value?: number | null }) {
  const malls = [...new Set(units.map((u) => u.mall))];
  return (
    <Field label="Mağaza" htmlFor="unitId">
      <Select id="unitId" name="unitId" required defaultValue={value ?? ""} className={touch}>
        <option value="" disabled>
          Mağaza seçin
        </option>
        {malls.map((m) => (
          <optgroup key={m} label={m}>
            {units
              .filter((u) => u.mall === m)
              .map((u) => (
                <option key={u.unit_id} value={u.unit_id}>
                  {u.label}
                </option>
              ))}
          </optgroup>
        ))}
      </Select>
    </Field>
  );
}

function Options({ map, placeholder }: { map: Record<string, string>; placeholder?: string }) {
  return (
    <>
      {placeholder ? (
        <option value="" disabled>
          {placeholder}
        </option>
      ) : null}
      {Object.entries(map).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-[var(--radius-card)] border border-line p-3 md:p-4">
      <legend className="px-1 text-[13px] font-semibold text-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

const grid = "grid gap-3 md:grid-cols-2";

/* ------------------------------------------------------------------ */

export function MysteryVisitForm({ units, unitId, today, now }: { units: UnitChoice[]; unitId?: number | null; today: string; now: string }) {
  const [payment, setPayment] = useState("kart");
  const [given, setGiven] = useState("verildi");
  return (
    <ActionForm action={createMysteryVisit} submitLabel="Ziyareti kaydet" resetOnSuccess={false}>
      <Section title="Ziyaret">
        <UnitSelect units={units} value={unitId} />
        <div className={grid}>
          <Field label="Tarih" htmlFor="visitDate">
            <Input id="visitDate" name="visitDate" type="date" required max={today} defaultValue={today} className={touch} />
          </Field>
          <Field label="Saat" htmlFor="visitTime">
            <Input id="visitTime" name="visitTime" type="time" required defaultValue={now} className={touch} />
          </Field>
        </div>
      </Section>

      <Section title="Alışveriş ve belge">
        <div className={grid}>
          <Field label="Ödenen tutar (KDV dahil, TL)" htmlFor="purchaseAmount" hint={AMOUNT_HINT}>
            <Input id="purchaseAmount" name="purchaseAmount" inputMode="decimal" required className={touch} />
          </Field>
          <Field label="Ödeme şekli" htmlFor="paymentMethod">
            <Select id="paymentMethod" name="paymentMethod" value={payment} onChange={(e) => setPayment(e.target.value)} className={touch}>
              <Options map={PAYMENT_METHODS} />
            </Select>
          </Field>
          <Field label="Fiş / fatura verildi mi?" htmlFor="receiptGiven">
            <Select id="receiptGiven" name="receiptGiven" value={given} onChange={(e) => setGiven(e.target.value)} className={touch}>
              <Options map={RECEIPT_GIVEN} />
            </Select>
          </Field>
          <Field label="Belge türü" htmlFor="receiptType">
            <Select id="receiptType" name="receiptType" defaultValue={given === "verilmedi" ? "yok" : "okc_fisi"} key={given} className={touch}>
              <Options map={RECEIPT_TYPES} />
            </Select>
          </Field>
        </div>
        {given !== "verilmedi" ? (
          <div className={grid}>
            <Field label="Belgedeki tutar (TL)" htmlFor="receiptAmount" hint="Ödenen tutardan düşükse kesin bulgu">
              <Input id="receiptAmount" name="receiptAmount" inputMode="decimal" className={touch} />
            </Field>
            <Field label="Belgedeki unvan kiracıyla aynı mı?" htmlFor="receiptTitleMatches">
              <Select id="receiptTitleMatches" name="receiptTitleMatches" defaultValue="evet" className={touch}>
                <option value="evet">Evet</option>
                <option value="hayir">Hayır, başka unvan</option>
                <option value="bilinmiyor">Okunamadı</option>
              </Select>
            </Field>
            <Field label="Belgedeki unvan (farklıysa)" htmlFor="receiptTitle" className="md:col-span-2">
              <Input id="receiptTitle" name="receiptTitle" className={touch} />
            </Field>
          </div>
        ) : null}
        {payment === "kart" ? (
          <div className={grid}>
            <Field label="POS slibindeki vergi numarası" htmlFor="posSlipTaxNo" hint="Kiracınınkiyle eşleşmezse kesin bulgu">
              <Input id="posSlipTaxNo" name="posSlipTaxNo" inputMode="numeric" maxLength={11} className={touch} />
            </Field>
            <Field label="POS slibindeki işyeri adı" htmlFor="posSlipTitle">
              <Input id="posSlipTitle" name="posSlipTitle" className={touch} />
            </Field>
          </div>
        ) : null}
      </Section>

      <Section title="Mağaza gözlemi">
        <div className={grid}>
          <Field label="Kullanılan kasa (ÖKC) sayısı" htmlFor="registersObserved">
            <Input id="registersObserved" name="registersObserved" type="number" min={0} max={50} className={touch} />
          </Field>
          <Field label="Kullanılan POS cihazı sayısı" htmlFor="posObserved">
            <Input id="posObserved" name="posObserved" type="number" min={0} max={50} className={touch} />
          </Field>
          <Field label="Stok takibi" htmlFor="stockTracking">
            <Select id="stockTracking" name="stockTracking" defaultValue="bilinmiyor" className={touch}>
              <Options map={STOCK_TRACKING} />
            </Select>
          </Field>
          <Field label="Personel / mağazadaki müşteri" htmlFor="staffCount">
            <div className="flex gap-2">
              <Input id="staffCount" name="staffCount" type="number" min={0} placeholder="Personel" aria-label="Personel sayısı" className={touch} />
              <Input name="customersInStore" type="number" min={0} placeholder="Müşteri" aria-label="Mağazadaki müşteri sayısı" className={touch} />
            </div>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" name="unregisteredDevice" className="size-5 md:size-4" /> Kayıtsız görünen yazarkasa, POS veya bilgisayarlı kasa görüldü
        </label>
        <Field label="Notlar" htmlFor="notes">
          <Textarea id="notes" name="notes" rows={3} placeholder="Gözlenenler: kasada ne oldu, fiş nasıl istendi, POS kimin adına …" />
        </Field>
        <Field label="Fotoğraf (fiş, POS slibi, kasa)" htmlFor="photos" hint="JPG, PNG veya PDF; en çok 5 MB. Telefonda kamera açılır.">
          <input id="photos" name="photos" type="file" accept="image/jpeg,image/png,application/pdf" capture="environment" multiple className="block w-full text-[13px]" />
        </Field>
      </Section>
    </ActionForm>
  );
}

/* ------------------------------------------------------------------ */

export function InterviewForm({ units, unitId, today }: { units: UnitChoice[]; unitId?: number | null; today: string }) {
  return (
    <ActionForm action={createInterview} submitLabel="Görüşmeyi kaydet" resetOnSuccess={false}>
      <Section title="Görüşme">
        <UnitSelect units={units} value={unitId} />
        <div className={grid}>
          <Field label="Tarih" htmlFor="interviewDate">
            <Input id="interviewDate" name="interviewDate" type="date" required max={today} defaultValue={today} className={touch} />
          </Field>
          <Field label="Görüşülen kişi" htmlFor="interviewee">
            <Input id="interviewee" name="interviewee" required minLength={3} className={touch} />
          </Field>
          <Field label="Görevi" htmlFor="intervieweeTitle">
            <Input id="intervieweeTitle" name="intervieweeTitle" placeholder="Mağaza müdürü, muhasebe sorumlusu …" className={touch} />
          </Field>
        </div>
      </Section>
      {INTERVIEW_SECTIONS.map((sec) => (
        <Section key={sec} title={sec}>
          {QUESTIONS.filter((q) => q.section === sec).map((q) => (
            <div key={q.code} className="space-y-1.5 border-b border-line pb-3 last:border-b-0 last:pb-0">
              <label htmlFor={`q_${q.code}`} className="block text-[13px] font-semibold text-ink">
                <span className="mr-1.5 font-mono text-[12px] text-ink-3">{q.code}</span>
                {q.text}
              </label>
              {q.hint ? <p className="text-[12px] text-ink-3">{q.hint}</p> : null}
              {q.type === "secim" ? (
                <Select id={`q_${q.code}`} name={`q_${q.code}`} defaultValue="" className={touch}>
                  <option value="">Yanıtlanmadı</option>
                  <Options map={q.options ?? {}} />
                </Select>
              ) : q.type === "sayi" ? (
                <Input id={`q_${q.code}`} name={`q_${q.code}`} inputMode="numeric" className={`${touch} md:max-w-[160px]`} />
              ) : (
                <Textarea id={`q_${q.code}`} name={`q_${q.code}`} rows={2} />
              )}
              {q.type !== "metin" ? <Input name={`n_${q.code}`} placeholder="Not (isteğe bağlı)" aria-label={`${q.code} notu`} className={touch} /> : null}
            </div>
          ))}
        </Section>
      ))}
    </ActionForm>
  );
}

/* ------------------------------------------------------------------ */

export function ObservationForm({ units, unitId, today }: { units: UnitChoice[]; unitId?: number | null; today: string }) {
  const [fullDay, setFullDay] = useState(true);
  return (
    <ActionForm action={createObservation} submitLabel="Gözlemi kaydet ve hesapla" resetOnSuccess={false}>
      <Section title="Gözlem">
        <UnitSelect units={units} value={unitId} />
        <div className={grid}>
          <Field label="Gözlem günü" htmlFor="observationDate" hint="Son 60 gün; kampanya ve özel gün dışında seçilmesi önerilir">
            <Input id="observationDate" name="observationDate" type="date" required max={today} defaultValue={today} className={touch} />
          </Field>
          <div className="space-y-1.5">
            <p className="text-[13px] font-semibold text-ink">Kapsam</p>
            <label className="flex h-10 items-center gap-2 text-[14px] md:h-8">
              <input type="checkbox" name="fullDay" checked={fullDay} onChange={(e) => setFullDay(e.target.checked)} className="size-5 md:size-4" /> Açılıştan kapanışa tam gün
            </label>
          </div>
          <Field label="Başlangıç" htmlFor="startTime">
            <Input id="startTime" name="startTime" type="time" required defaultValue="10:00" className={touch} />
          </Field>
          <Field label="Bitiş" htmlFor="endTime" hint={fullDay ? undefined : "Kısmi gözlem açık saatlere oranlanarak tam güne ölçeklenir; belirsizlik artar"}>
            <Input id="endTime" name="endTime" type="time" required defaultValue="22:00" className={touch} />
          </Field>
        </div>
      </Section>
      <Section title="Sayılan satış">
        <div className={grid}>
          <Field label="Toplam satış (KDV dahil, TL)" htmlFor="observedGross" hint={AMOUNT_HINT}>
            <Input id="observedGross" name="observedGross" inputMode="decimal" required className={touch} />
          </Field>
          <Field label="KDV oranı (%)" htmlFor="vatRate" hint="Mağazanın ağırlıklı KDV oranı; yeme-içme 10, giyim 10, elektronik 20">
            <Input id="vatRate" name="vatRate" inputMode="decimal" defaultValue="20" className={touch} />
          </Field>
          <Field label="Fiş sayısı" htmlFor="receiptCount">
            <Input id="receiptCount" name="receiptCount" type="number" min={0} className={touch} />
          </Field>
          <Field label="Müşteri sayısı" htmlFor="customerCount">
            <Input id="customerCount" name="customerCount" type="number" min={0} className={touch} />
          </Field>
        </div>
        <Field label="Not" htmlFor="note">
          <Textarea id="note" name="note" rows={3} placeholder="Gözlem ekibi, vardiyalar, olağandışı durumlar …" />
        </Field>
      </Section>
    </ActionForm>
  );
}
