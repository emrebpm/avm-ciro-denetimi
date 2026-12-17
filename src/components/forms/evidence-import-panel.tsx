"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertOctagon, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { useT } from "@/lib/i18n/client";
import type { ImportIssue } from "@/domain/import/sheets";
import type { EvidenceReport } from "@/server/services/evidence-import";

const fmt = (n: number) => n.toLocaleString("tr-TR");
const trDate = (iso: string) => iso.split("-").reverse().join(".");

/** Seçilen dosyayı sunucuya gönderir; `kontrol` sonucu gösterir, kullanıcı onaylayınca `aktar` ile kaydeder. */
export function useTwoStepUpload<R>(endpoint: string) {
  const router = useRouter();
  const [report, setReport] = useState<R | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"kontrol" | "aktar" | null>(null);
  const [, startTransition] = useTransition();
  async function send(fd: FormData, kip: "kontrol" | "aktar") {
    setBusy(kip);
    setError(null);
    try {
      fd.set("kip", kip);
      const res = await fetch(endpoint, { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({ error: "Sunucu yanıtı okunamadı" }))) as R & { error?: string };
      if (!res.ok || body.error) {
        setReport(null);
        setError(body.error ?? `İşlem tamamlanamadı (${res.status})`);
        return;
      }
      setReport(body);
      if (kip === "aktar") startTransition(() => router.refresh());
    } catch {
      setError("Bağlantı hatası: dosya gönderilemedi. Yeniden deneyin.");
    } finally {
      setBusy(null);
    }
  }
  return { report, setReport, error, setError, busy, send };
}

export function IssueList({ issues, done }: { issues: ImportIssue[]; done: boolean }) {
  const t = useT();
  const errors = issues.filter((i) => !i.warning);
  const warnings = issues.filter((i) => i.warning);
  if (!issues.length) return null;
  return (
    <div className="rounded-[var(--radius-control)] border border-line">
      <p className="border-b border-line bg-surface-2 px-3 py-1.5 text-[12.5px] font-semibold">
        {errors.length ? t("{n} hata", { n: fmt(errors.length) }) : ""}
        {errors.length && warnings.length ? " · " : ""}
        {warnings.length ? t("{n} uyarı", { n: fmt(warnings.length) }) : ""}
        {errors.length && !done ? <span className="font-normal text-ink-3"> · {t("hatalı satırlar aktarılmaz")}</span> : null}
      </p>
      <ul className="max-h-60 divide-y divide-line overflow-y-auto text-[12.5px]">
        {[...errors, ...warnings].slice(0, 300).map((i, k) => (
          <li key={k} className="flex gap-3 px-3 py-1.5">
            <span className="w-36 shrink-0 text-ink-3">
              {t(i.sheet)} · {t("satır")} {i.row}
            </span>
            <span className={i.warning ? "text-warn" : "text-ink"}>{i.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Z raporu ve POS gün sonu toplu aktarımı (.xlsx ya da .csv): seçince kontrol, onayla kaydet. */
export function EvidenceImportPanel() {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const { report, setReport, error, busy, send } = useTwoStepUpload<EvidenceReport>("/api/veri-aktarimi/kanit");
  const submit = (f: File, kip: "kontrol" | "aktar") => {
    const fd = new FormData();
    fd.set("file", f);
    void send(fd, kip);
  };
  const done = report?.mode === "aktar";
  const rows = report ? ([["z", "Z raporları"], ["pos", "POS gün sonu"]] as const) : [];
  const errors = report?.issues.filter((i) => !i.warning).length ?? 0;

  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface-2 px-6 py-5 text-center hover:border-brand-500">
        {file ? <FileSpreadsheet className="size-6 text-good" aria-hidden /> : <Upload className="size-6 text-ink-3" aria-hidden />}
        <span className="text-sm font-medium">{file ? file.name : t("Z raporu / POS dosyasını seçin (.xlsx ya da .csv)")}</span>
        <span className="text-[12px] text-ink-3">{t("Seçince kontrol edilir; kayıt yalnız onayınızla yapılır · en fazla 5.000 satır")}</span>
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv,.txt"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setReport(null);
            if (f) submit(f, "kontrol");
          }}
        />
      </label>
      {busy ? (
        <p role="status" className="flex items-center gap-2 text-[13px] text-ink-2">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {busy === "kontrol" ? t("Dosya kontrol ediliyor…") : t("Kayıtlar içe aktarılıyor…")}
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
                {report.changes ? t("{n} kayıt içe aktarıldı.", { n: fmt(report.changes) }) : t("Yeni kayıt yok; dosyadaki Z raporları ve gün sonları zaten alınmış.")}{" "}
                {report.changes ? t("AI denetimini çalıştırdığınızda analiz bu kayıtlarla yenilenir.") : null}
              </span>
            </p>
          ) : null}
          <TableWrap className="rounded-[var(--radius-control)] border border-line">
            <Table>
              <THead>
                <tr>
                  <TH>{t("Sayfa")}</TH>
                  <TH numeric>{t("Satır")}</TH>
                  <TH numeric>{done ? t("Eklendi") : t("Eklenecek")}</TH>
                  <TH numeric>{t("Zaten kayıtlı")}</TH>
                  <TH numeric>{t("Hatalı")}</TH>
                </tr>
              </THead>
              <tbody>
                {rows.map(([id, name]) => {
                  const s = report.sheets.find((x) => x.id === id);
                  const c = report.counts[id];
                  return (
                    <TR key={id}>
                      <TD className={s ? "font-medium" : "text-ink-3"}>{t(name)}</TD>
                      <TD numeric className={s ? undefined : "text-ink-3"}>
                        {s ? fmt(s.rows) : t("sayfa yok")}
                      </TD>
                      <TD numeric>{c.eklenen ? <span className="font-semibold text-good">{fmt(c.eklenen)}</span> : "—"}</TD>
                      <TD numeric className="text-ink-3">
                        {c.mevcut ? fmt(c.mevcut) : "—"}
                      </TD>
                      <TD numeric>{c.hatali ? <span className="font-semibold text-critical">{fmt(c.hatali)}</span> : "—"}</TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>
          {report.range ? (
            <p className="text-[12.5px] text-ink-2">
              {t("{n} mağaza", { n: fmt(report.units) })} · {trDate(report.range.from)} – {trDate(report.range.to)}
            </p>
          ) : null}
          <IssueList issues={report.issues} done={done} />
          {!done ? (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" disabled={!!busy || !report.changes || !file} onClick={() => file && submit(file, "aktar")} className={buttonClass("primary", "md")}>
                {busy === "aktar" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                {report.changes ? t("{n} kaydı içe aktar", { n: fmt(report.changes) }) : t("Aktarılacak kayıt yok")}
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
              {errors ? <span className="text-[12.5px] text-ink-3">{t("Hatalı satırları düzeltip dosyayı yeniden yükleyebilirsiniz.")}</span> : null}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setFile(null);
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
