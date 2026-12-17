"use client";

import { useRef, useState } from "react";
import { AlertOctagon, CheckCircle2, FileText, Loader2, Upload } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/form";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { formatTL } from "@/lib/format";
import { checkBankUpload } from "@/lib/upload-limits";
import { useT } from "@/lib/i18n/client";
import type { BankImportReport } from "@/server/services/bank-import";
import { useTwoStepUpload } from "./evidence-import-panel";

const fmt = (n: number) => n.toLocaleString("tr-TR");
const trDate = (iso: string) => iso.split("-").reverse().join(".");
const HOW: Record<string, string> = { secim: "seçildi", terminal: "POS terminalinden", vkn: "VKN'den", dosya_adi: "dosya adından" };

export type BankUnitOption = { id: number; label: string };

/**
 * Banka ekstresi toplu yükleme: birden çok MT940/CSV dosyası seçilir, her birinin mağazası dosyadan bulunur
 * (ya da tek mağaza seçilir). Önce kontrol edilir, onayla kaydedilir.
 */
export function BankImportPanel({ units }: { units: BankUnitOption[] }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [unitId, setUnitId] = useState("");
  const [bank, setBank] = useState("");
  const { report, setReport, error, setError, busy, send } = useTwoStepUpload<BankImportReport>("/api/veri-aktarimi/banka");
  const submit = (list: File[], kip: "kontrol" | "aktar", unit = unitId) => {
    if (!list.length) return;
    // Sunucu ve proxy sınırıyla aynı kural (K09): sınırı aşan grup gönderilmeden açıklanır.
    const limit = checkBankUpload(list);
    if (!limit.ok) {
      setReport(null);
      setError(limit.error);
      return;
    }
    const fd = new FormData();
    for (const f of list) fd.append("files", f);
    if (unit) fd.set("unitId", unit);
    if (bank.trim()) fd.set("bank", bank.trim());
    void send(fd, kip);
  };
  const done = report?.mode === "aktar";
  const ready = report?.files.filter((f) => f.ok && !f.duplicate).length ?? 0;
  const failed = report?.files.filter((f) => !f.ok).length ?? 0;
  const dupes = report?.files.filter((f) => f.ok && f.duplicate).length ?? 0;
  // Çok dosyalı yüklemede hatalı ve daha önce yüklenmiş dosyalar tek tıkla süzülür.
  const [show, setShow] = useState<"tum" | "yeni" | "tekrar" | "hata">("tum");
  const fileGroup = (f: BankImportReport["files"][number]) => (!f.ok ? "hata" : f.duplicate ? "tekrar" : "yeni");
  const groups = [
    { key: "yeni" as const, label: done ? "Kaydedilen" : "Kaydedilecek", n: ready },
    { key: "tekrar" as const, label: "Daha önce yüklenmiş", n: dupes },
    { key: "hata" as const, label: "Hatalı", n: failed },
  ].filter((g) => g.n > 0);
  // Yeni dosya seçilince eski süzgeç boş listeye düşmesin.
  const active = show !== "tum" && groups.some((g) => g.key === show) ? show : "tum";
  const shown = report?.files.filter((f) => active === "tum" || fileGroup(f) === active) ?? [];

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mağaza" htmlFor="bulk-bank-unit" hint="Boş bırakılırsa her dosyanın mağazası POS terminalinden, VKN'den ya da dosya adındaki birim kodundan bulunur">
          <Select
            id="bulk-bank-unit"
            value={unitId}
            onChange={(e) => {
              setUnitId(e.target.value);
              setReport(null);
              if (files.length && !done) submit(files, "kontrol", e.target.value);
            }}
          >
            <option value="">{t("Dosyadan bul")}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Banka" htmlFor="bulk-bank-name">
          <Input id="bulk-bank-name" value={bank} onChange={(e) => setBank(e.target.value)} placeholder={t("Banka adı (isteğe bağlı)")} />
        </Field>
      </div>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface-2 px-6 py-5 text-center hover:border-brand-500">
        {files.length ? <FileText className="size-6 text-good" aria-hidden /> : <Upload className="size-6 text-ink-3" aria-hidden />}
        <span className="text-sm font-medium">{files.length ? (files.length === 1 ? files[0].name : t("{n} dosya seçildi", { n: files.length })) : t("Ekstre dosyalarını seçin (MT940 .sta ya da CSV)")}</span>
        <span className="text-[12px] text-ink-3">{t("Birden çok dosya seçebilirsiniz · dosya başına en çok 5 MB, toplam 20 MB · seçince kontrol edilir")}</span>
        <input
          ref={input}
          type="file"
          multiple
          accept=".csv,.txt,.sta,.940,.mt940"
          className="sr-only"
          onChange={(e) => {
            const list = [...(e.target.files ?? [])];
            setFiles(list);
            setReport(null);
            submit(list, "kontrol");
          }}
        />
      </label>
      {busy ? (
        <p role="status" className="flex items-center gap-2 text-[13px] text-ink-2">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {busy === "kontrol" ? t("Dosyalar kontrol ediliyor…") : t("Ekstreler kaydediliyor…")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-start gap-1.5 text-[13px] text-critical">
          <AlertOctagon className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </p>
      ) : null}
      {report ? (
        <div className="space-y-3">
          {done ? (
            <p role="status" className="flex items-start gap-1.5 rounded-[6px] border border-good/40 bg-good-bg px-3 py-2 text-[13px]">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
              <span>
                {report.saved ? t("{n} ekstre kaydedildi; POS ve nakit mutabakatı Ciro yeniden hesaplama ekranında.", { n: report.saved }) : t("Yeni ekstre yok; seçilen dosyalar daha önce yüklenmiş.")}
              </span>
            </p>
          ) : null}
          {groups.length > 1 ? (
            <div role="group" aria-label={t("Dosyaları süz")} className="flex flex-wrap gap-1.5">
              {[{ key: "tum" as const, label: "Tümü", n: report.files.length }, ...groups].map((g) => (
                <button
                  key={g.key}
                  type="button"
                  aria-pressed={active === g.key}
                  onClick={() => setShow(g.key)}
                  className={
                    active === g.key
                      ? "inline-flex h-7 items-center gap-1.5 rounded-full border border-brand-500 bg-brand-50 px-2.5 text-[12.5px] font-medium text-brand-700"
                      : "inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[12.5px] font-medium text-ink-2 hover:border-line-strong hover:bg-hover-soft"
                  }
                >
                  {t(g.label)} <span className={g.key === "hata" ? "num text-critical" : "num text-ink-3"}>{fmt(g.n)}</span>
                </button>
              ))}
            </div>
          ) : null}
          <TableWrap className="rounded-[var(--radius-control)] border border-line">
            <Table>
              <THead>
                <tr>
                  <TH className="w-[30%]">{t("Dosya")}</TH>
                  <TH className="w-[26%]">{t("Mağaza")}</TH>
                  <TH numeric>{t("Hareket")}</TH>
                  <TH>{t("Dönem")}</TH>
                  <TH>{t("Durum")}</TH>
                </tr>
              </THead>
              <tbody>
                {shown.map((f, i) => (
                  <TR key={`${f.fileName}-${i}`}>
                    <TD className="max-w-0 truncate" title={f.fileName}>
                      {f.fileName}
                    </TD>
                    {!f.ok ? (
                      <TD colSpan={4} className="text-[12.5px] text-critical">
                        {f.error}
                      </TD>
                    ) : (
                      <>
                        <TD>
                          {f.unitCode ? <span className="code font-medium">{f.unitCode}</span> : "—"}
                          {f.brand ? <span className="text-ink-2"> · {f.brand}</span> : null}
                          {f.how ? <span className="block text-[11.5px] text-ink-3">{t(HOW[f.how])}</span> : null}
                        </TD>
                        <TD numeric>
                          {f.duplicate ? "—" : fmt(f.lines ?? 0)}
                          {!f.duplicate && f.net != null ? <span className="block text-[11.5px] text-ink-3">{t("Net {tutar}", { tutar: formatTL(f.net, 2) })}</span> : null}
                          {!f.duplicate && f.skipped ? (
                            <span className="block text-[11.5px] text-serious" title={(f.errors ?? []).join("\n")}>
                              {t("{n} satır okunamadı", { n: f.skipped })}
                            </span>
                          ) : null}
                        </TD>
                        <TD className="whitespace-nowrap">{f.from && f.to ? `${trDate(f.from)} – ${trDate(f.to)}` : "—"}</TD>
                        <TD>
                          {f.duplicate ? (
                            <Badge tone="neutral">{t("Daha önce yüklenmiş")}</Badge>
                          ) : (
                            <Badge tone="good">
                              {done ? t("Kaydedildi") : t("Kaydedilecek")} · {f.format}
                            </Badge>
                          )}
                        </TD>
                      </>
                    )}
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          {!done ? (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={!!busy || !ready} onClick={() => submit(files, "aktar")} className={buttonClass("primary", "md")}>
                {busy === "aktar" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                {ready ? t("{n} ekstreyi kaydet", { n: ready }) : t("Kaydedilecek ekstre yok")}
              </button>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => {
                  if (input.current) {
                    input.current.value = "";
                    input.current.click();
                  }
                }}
                className={buttonClass("secondary", "md")}
              >
                {t("Başka dosya seç")}
              </button>
              {failed ? <span className="text-[12.5px] text-ink-3">{t("Hatalı dosyalar kaydedilmez; mağazayı seçip yeniden deneyebilirsiniz.")}</span> : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setFiles([]);
                setReport(null);
                if (input.current) input.current.value = "";
              }}
              className={buttonClass("secondary", "md")}
            >
              {t("Yeni dosya yükle")}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
