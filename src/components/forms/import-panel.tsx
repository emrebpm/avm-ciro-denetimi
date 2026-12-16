"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertOctagon,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import type { ImportReport } from "@/server/services/import";

const SHEET_ORDER = ["avm", "birim", "kiraci", "sozlesme", "beyan"] as const;
const SHEET_NAMES: Record<(typeof SHEET_ORDER)[number], string> = {
  avm: "AVM'ler",
  birim: "Mağazalar",
  kiraci: "Kiracılar",
  sozlesme: "Sözleşmeler",
  beyan: "Beyanlar",
};
const fmt = (n: number) => n.toLocaleString("tr-TR");

/**
 * Veri aktarımı: dosya seçilince önce kontrol edilir (veritabanında aynı işlem çalışıp geri alınır),
 * sonuç gösterilir; kullanıcı onaylarsa aynı dosya kaydedilir.
 */
export function ImportPanel() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"kontrol" | "aktar" | null>(null);
  const [, startTransition] = useTransition();

  async function send(f: File, kip: "kontrol" | "aktar") {
    setBusy(kip);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", f);
      fd.set("kip", kip);
      const res = await fetch("/api/veri-aktarimi", {
        method: "POST",
        body: fd,
      });
      const body = (await res
        .json()
        .catch(() => ({
          error: "Sunucu yanıtı okunamadı",
        }))) as ImportReport & { error?: string };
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

  const done = report?.mode === "aktar";
  const errors = report?.issues.filter((i) => !i.warning) ?? [];
  const warnings = report?.issues.filter((i) => i.warning) ?? [];

  return (
    <div className="space-y-4">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface-2 px-6 py-7 text-center hover:border-brand-500">
        {file ? (
          <FileSpreadsheet className="size-6 text-good" aria-hidden />
        ) : (
          <Upload className="size-6 text-ink-3" aria-hidden />
        )}
        <span className="text-sm font-medium">
          {file ? file.name : "Doldurduğunuz şablonu seçin (.xlsx)"}
        </span>
        <span className="text-[12px] text-ink-3">
          Seçince kontrol edilir; kayıt yalnız onayınızla yapılır · en fazla 15
          MB
        </span>
        <input
          ref={input}
          type="file"
          accept=".xlsx"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setReport(null);
            if (f) void send(f, "kontrol");
          }}
        />
      </label>

      {busy ? (
        <p
          role="status"
          className="flex items-center gap-2 text-[13px] text-ink-2"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />{" "}
          {busy === "kontrol"
            ? "Dosya kontrol ediliyor…"
            : "Kayıtlar içe aktarılıyor…"}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-[13px] text-critical"
        >
          <AlertOctagon className="mt-0.5 size-4 shrink-0" aria-hidden />{" "}
          {error}
        </p>
      ) : null}

      {report ? (
        <div className="space-y-3">
          {done ? (
            <p
              role="status"
              className="flex items-start gap-1.5 rounded-[6px] border border-[#4ac26b66] bg-good-bg px-3 py-2 text-[13px]"
            >
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-good"
                aria-hidden
              />
              <span>
                {report.changes
                  ? `${fmt(report.changes)} kayıt içe aktarıldı.`
                  : "Değişiklik yok; kayıtlar zaten güncel."}
                {report.analysis && "runId" in report.analysis
                  ? ` Analiz yenilendi (${fmt(report.analysis.findings)} bulgu).`
                  : null}
                {report.analysis && "error" in report.analysis
                  ? ` ${report.analysis.error}`
                  : null}
                {errors.length
                  ? ` ${fmt(errors.length)} hatalı satır atlandı; düzeltip dosyayı yeniden yükleyebilirsiniz.`
                  : null}
              </span>
            </p>
          ) : null}
          <TableWrap className="rounded-[var(--radius-control)] border border-line">
            <Table>
              <THead>
                <tr>
                  <TH>Sayfa</TH>
                  <TH numeric>Satır</TH>
                  <TH numeric>{done ? "Eklendi" : "Eklenecek"}</TH>
                  <TH numeric>{done ? "Güncellendi" : "Güncellenecek"}</TH>
                  <TH numeric>Değişmeyen</TH>
                  <TH numeric>Hatalı</TH>
                </tr>
              </THead>
              <tbody>
                {SHEET_ORDER.map((id) => {
                  const s = report.sheets.find((x) => x.id === id);
                  const c = report.counts[id];
                  return (
                    <TR key={id} className={!s ? "text-ink-3" : undefined}>
                      <TD className={!s ? "text-ink-3" : "font-medium"}>
                        {SHEET_NAMES[id]}
                      </TD>
                      <TD numeric className={!s ? "text-ink-3" : undefined}>
                        {s ? fmt(s.rows) : "sayfa yok"}
                      </TD>
                      <TD numeric>
                        {c.eklenen ? (
                          <span className="font-semibold text-good">
                            {fmt(c.eklenen)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TD>
                      <TD numeric>
                        {c.guncellenen ? (
                          <span className="font-semibold">
                            {fmt(c.guncellenen)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TD>
                      <TD numeric className="text-ink-3">
                        {c.degismeyen ? fmt(c.degismeyen) : "—"}
                      </TD>
                      <TD numeric>
                        {c.hatali ? (
                          <span className="font-semibold text-critical">
                            {fmt(c.hatali)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
          </TableWrap>

          {errors.length || warnings.length ? (
            <div className="rounded-[var(--radius-control)] border border-line">
              <p className="border-b border-line bg-surface-2 px-3 py-1.5 text-[12.5px] font-semibold">
                {errors.length ? `${fmt(errors.length)} hata` : ""}
                {errors.length && warnings.length ? " · " : ""}
                {warnings.length ? `${fmt(warnings.length)} uyarı` : ""}
                {errors.length && !done ? (
                  <span className="font-normal text-ink-3">
                    {" "}
                    · hatalı satırlar aktarılmaz
                  </span>
                ) : null}
              </p>
              <ul className="max-h-72 divide-y divide-line overflow-y-auto text-[12.5px]">
                {[...errors, ...warnings].slice(0, 300).map((i, k) => (
                  <li key={k} className="flex gap-3 px-3 py-1.5">
                    <span className="w-36 shrink-0 text-ink-3">
                      {i.sheet} · satır {i.row}
                    </span>
                    <span className={i.warning ? "text-warn" : "text-ink"}>
                      {i.message}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {!done ? (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!!busy || !report.changes || !file}
                onClick={() => file && void send(file, "aktar")}
                className={buttonClass("primary", "md")}
              >
                {busy === "aktar" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : null}
                {report.changes
                  ? `${fmt(report.changes)} kaydı içe aktar`
                  : "Aktarılacak değişiklik yok"}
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
                Başka dosya seç
              </button>
              {report.counts.beyan.eklenen || report.counts.sozlesme.eklenen ? (
                <Badge tone="neutral">
                  Aktarımdan sonra analiz kendiliğinden yenilenir
                </Badge>
              ) : null}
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
              Yeni dosya yükle
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
