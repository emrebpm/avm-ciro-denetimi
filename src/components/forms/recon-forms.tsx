"use client";

import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { addAuditDocument, createReconAccruals, saveLeaseAuditSettings, uploadBankStatement, uploadReceipts } from "@/server/actions/audit-tests";
import { DOC_KINDS, MANUAL_DOC_KINDS, type DocKind, type DocKindSpec } from "@/domain/reconciliation/documents";
import { AMOUNT_HINT } from "@/lib/number";

const groups = [...new Set(MANUAL_DOC_KINDS.map((k) => DOC_KINDS[k].group))];

export function AddDocumentForm({ unitId, leaseId, defaultMonth }: { unitId: number; leaseId: number; defaultMonth: string }) {
  const [kind, setKind] = useState<DocKind>("muhasebe_600");
  const spec: DocKindSpec = DOC_KINDS[kind];
  return (
    <ActionForm action={addAuditDocument} submitLabel="Belgeyi ekle">
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="leaseId" value={leaseId} />
      <Field label="Belge" htmlFor="kind" hint={spec.description}>
        <Select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as DocKind)}>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {MANUAL_DOC_KINDS.filter((k) => DOC_KINDS[k].group === g).map((k) => (
                <option key={k} value={k}>
                  {DOC_KINDS[k].label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Dönem (ay)" htmlFor="month">
          <Input id="month" name="month" type="month" required defaultValue={defaultMonth.slice(0, 7)} />
        </Field>
        {spec.rateLabel ? (
          <Field label={spec.rateLabel} htmlFor="rate" hint={spec.rateHint}>
            <Input id="rate" name="rate" inputMode="decimal" placeholder="0,06" />
          </Field>
        ) : null}
      </div>
      <Field label={kind === "sgk_personel" ? "Çalışan sayısı" : spec.amountLabel} htmlFor="amount" hint={kind === "sgk_personel" ? undefined : AMOUNT_HINT}>
        <Input id="amount" name="amount" inputMode="decimal" required />
      </Field>
      {spec.counterpartyLabel || kind === "paket_servis" || kind === "yemek_karti" || kind === "baska_unvan_fatura" ? (
        <Field label={spec.counterpartyLabel ?? "Karşı taraf"} htmlFor="counterparty">
          <Input id="counterparty" name="counterparty" />
        </Field>
      ) : null}
      <Field label="Belge no" htmlFor="documentNo" hint="Fatura numarası ya da e-fatura ETTN (isteğe bağlı). Aynı numara yeniden eklenirse öncekinin yerine geçer, farklı numaralı faturalar toplanır. Boş bırakılırsa belge o ayın toplamı sayılır.">
        <Input id="documentNo" name="documentNo" maxLength={80} autoComplete="off" />
      </Field>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" name="vatIncluded" defaultChecked={spec.vatIncluded} key={`v-${kind}`} /> Tutar KDV dahil
        </label>
        {kind === "paket_servis" || kind === "yemek_karti" ? (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="outsideOkc" /> ÖKC (Z raporu) dışında
          </label>
        ) : null}
      </div>
      <Field label="Not" htmlFor="note">
        <Textarea id="note" name="note" rows={2} />
      </Field>
      <Field label="Belge dosyası" htmlFor="file" hint="PDF, JPG veya PNG; en çok 5 MB (isteğe bağlı)">
        <input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" className="block w-full text-[13px]" />
      </Field>
    </ActionForm>
  );
}

export function BankUploadForm({ unitId, leaseId }: { unitId: number; leaseId: number }) {
  return (
    <ActionForm action={uploadBankStatement} submitLabel="Ekstreyi yükle" variant="secondary">
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="leaseId" value={leaseId} />
      <Field label="Banka" htmlFor="bank">
        <Input id="bank" name="bank" placeholder="Banka adı (isteğe bağlı)" />
      </Field>
      <Field label="Ekstre dosyası" htmlFor="bankFile" hint="MT940 (.sta) veya CSV: tarih, açıklama, tutar sütunları. POS blokaj çözümü, nakit yatırma ve komisyon satırları otomatik ayrılır.">
        <input id="bankFile" name="file" type="file" required accept=".csv,.txt,.sta,.940,.mt940" className="block w-full text-[13px]" />
      </Field>
    </ActionForm>
  );
}

export function ReceiptUploadForm({ unitId, leaseId }: { unitId: number; leaseId: number }) {
  return (
    <ActionForm action={uploadReceipts} submitLabel="Fiş dökümünü yükle" variant="secondary">
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="leaseId" value={leaseId} />
      <Field label="Fiş dökümü (CSV)" htmlFor="receiptFile" hint="Sütunlar: fiş no, tarih, saat, tutar, iptal (evet/hayır), iptal saati. Satıştan hemen sonra yapılan yüksek tutarlı iptaller aranır.">
        <input id="receiptFile" name="file" type="file" required accept=".csv,.txt" className="block w-full text-[13px]" />
      </Field>
    </ActionForm>
  );
}

export function LeaseAuditForm({
  unitId,
  leaseId,
  leaseStart,
  value,
}: {
  unitId: number;
  leaseId: number;
  leaseStart: string;
  value: { recordsAccess: boolean; isFranchise: boolean; franchisor: string | null; royaltyRate: number | null; adFundRate: number | null };
}) {
  const [franchise, setFranchise] = useState(value.isFranchise);
  const pct = (x: number | null) => (x == null ? "" : String(Math.round(x * 10000) / 100).replace(".", ","));
  return (
    <ActionForm action={saveLeaseAuditSettings} submitLabel="Kaydet" variant="secondary" resetOnSuccess={false}>
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="leaseId" value={leaseId} />
      <input type="hidden" name="leaseStart" value={leaseStart} />
      <label className="flex items-start gap-2 text-[13px]">
        <input type="checkbox" name="recordsAccess" defaultChecked={value.recordsAccess} className="mt-0.5" />
        <span>
          Sözleşmede kayıtlara erişim (denetim) maddesi var
          <span className="block text-[12px] text-ink-3">Muhasebe kaydı, KDV beyannamesi, banka ekstresi ve franchise raporu istenebilir.</span>
        </span>
      </label>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" name="isFranchise" checked={franchise} onChange={(e) => setFranchise(e.target.checked)} /> Franchise işletme
      </label>
      {franchise ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Franchise veren" htmlFor="franchisor" className="col-span-2">
            <Input id="franchisor" name="franchisor" defaultValue={value.franchisor ?? ""} />
          </Field>
          <Field label="Royalty (%)" htmlFor="royaltyRate">
            <Input id="royaltyRate" name="royaltyRate" inputMode="decimal" defaultValue={pct(value.royaltyRate)} placeholder="6" />
          </Field>
          <Field label="Reklam fonu (%)" htmlFor="adFundRate">
            <Input id="adFundRate" name="adFundRate" inputMode="decimal" defaultValue={pct(value.adFundRate)} placeholder="2" />
          </Field>
        </div>
      ) : null}
    </ActionForm>
  );
}

export function AccrualForm({ unitId, leaseId, basis, label }: { unitId: number; leaseId: number; basis: string; label: string }) {
  return (
    <ActionForm action={createReconAccruals} submitLabel={label} resetOnSuccess={false}>
      <input type="hidden" name="unitId" value={unitId} />
      <input type="hidden" name="leaseId" value={leaseId} />
      <input type="hidden" name="basis" value={basis} />
    </ActionForm>
  );
}
