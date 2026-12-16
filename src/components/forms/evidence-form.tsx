"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { AlertOctagon, AlertTriangle, Camera, CheckCircle2, ImageUp, Loader2, ScanText } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { PortalState } from "@/server/actions/portal";
import { readZReportPhoto, type ZPhotoState } from "@/server/actions/ocr";

type Device = { id: number; kind: string; serial_no: string; terminal_id: string | null; unit_code: string; bank: string | null; model: string | null };

type Photo = { status: "idle" | "reading" | "done" | "error"; preview?: string; res?: ZPhotoState; error?: string };

/** Telefon fotoğrafını okumaya uygun boyuta indirir (uzun kenar en çok 1600 px, JPEG). */
async function toJpeg(file: File, max = 1600): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/jpeg", 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Z raporu / POS gün sonu girişi: kâğıt rapordaki değerler, fotoğraftan okuma ve isteğe bağlı taranmış dosya. */
export function EvidenceForm({
  action,
  devices,
  defaultDate,
  maxDate,
}: {
  action: (s: PortalState, f: FormData) => Promise<PortalState>;
  devices: Device[];
  defaultDate: string;
  maxDate?: string;
}) {
  const t = useT();
  const [kind, setKind] = useState<"z_raporu" | "pos_gun_sonu">("z_raporu");
  const [photo, setPhoto] = useState<Photo>({ status: "idle" });
  const [filled, setFilled] = useState<Set<string>>(new Set());
  // Kayıt başarılı olunca form sıfırlanır; fotoğraf durumu da temizlenir.
  const [state, formAction, pending] = useActionState(async (prev: PortalState, fd: FormData) => {
    const r = await action(prev, fd);
    if (r.ok) {
      setPhoto({ status: "idle" });
      setFilled(new Set());
    }
    return r;
  }, {});
  const formRef = useRef<HTMLFormElement>(null);
  // Hata dönerse yazılan değerler korunur (React'in otomatik sıfırlaması yerine yalnız başarıda sıfırlanır).
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);
  const fe = state.fieldErrors ?? {};
  const list = devices.filter((d) => (kind === "z_raporu" ? d.kind === "okc" : d.kind === "banka_pos"));

  const control = (name: string, err?: string) =>
    cn(
      "h-9 w-full rounded-[var(--radius-control)] border bg-surface px-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand-100",
      err ? "border-critical" : "border-line-strong focus:border-brand-500",
      filled.has(name) && !err && "border-brand-500 bg-brand-50",
    );
  const touched = (name: string) => () =>
    setFilled((s) => {
      if (!s.has(name)) return s;
      const n = new Set(s);
      n.delete(name);
      return n;
    });
  const f = (name: string, label: string, type = "text") => (
    <label className="block text-[13px]">
      <span className="mb-1.5 block font-medium text-ink-2">{t(label)}</span>
      <input name={name} type={type} inputMode={type === "text" ? "decimal" : undefined} className={control(name, fe[name])} onInput={touched(name)} />
      {fe[name] ? <span className="mt-1 block text-[12px] text-critical">{t(fe[name])}</span> : null}
    </label>
  );

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const form = formRef.current;
    if (!file || !form) return;
    if (photo.preview) URL.revokeObjectURL(photo.preview);
    let blob: Blob;
    try {
      blob = await toJpeg(file);
    } catch {
      setPhoto({ status: "error", error: "Fotoğraf açılamadı. JPG ya da PNG deneyin." });
      return;
    }
    const preview = URL.createObjectURL(blob);
    setPhoto({ status: "reading", preview });
    const fd = new FormData();
    fd.set("photo", new File([blob], "z-raporu.jpg", { type: "image/jpeg" }));
    const sel = form.elements.namedItem("cihazSeriNo");
    if (sel instanceof HTMLSelectElement) fd.set("cihazSeriNo", sel.value);
    let res: ZPhotoState;
    try {
      res = await readZReportPhoto(fd);
    } catch {
      setPhoto({ status: "error", preview, error: "Fotoğraf okunamadı. Bağlantınızı kontrol edip yeniden deneyin." });
      return;
    }
    if (!res.ok || !res.result) {
      setPhoto({ status: "error", preview, res, error: res.error ?? "Fotoğraf okunamadı." });
      return;
    }
    const done = new Set<string>();
    for (const [name, value] of Object.entries(res.result.values)) {
      const el = form.elements.namedItem(name);
      if (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === value)) continue;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
        el.value = value;
        done.add(name);
      }
    }
    // Okunan fotoğraf belge dosyası olarak eklenir (kullanıcı başka dosya seçebilir).
    const fileInput = form.elements.namedItem("file");
    if (fileInput instanceof HTMLInputElement && !fileInput.files?.length) {
      try {
        const dt = new DataTransfer();
        dt.items.add(new File([blob], `z-raporu-${res.result.values.isGunu ?? "foto"}.jpg`, { type: "image/jpeg" }));
        fileInput.files = dt.files;
      } catch {
        /* eski tarayıcı: dosya elle seçilir */
      }
    }
    setFilled(done);
    setPhoto({ status: "done", preview, res });
  }

  const warnings = photo.res?.result?.warnings ?? [];
  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => formAction(fd));
      }}
      className="space-y-4"
      key={kind}
    >
      <input type="hidden" name="kind" value={kind} />
      <div className="inline-flex rounded-[var(--radius-control)] border border-line-strong p-0.5" role="radiogroup" aria-label={t("Belge türü")}>
        {(["z_raporu", "pos_gun_sonu"] as const).map((k) => (
          <button
            type="button"
            key={k}
            role="radio"
            aria-checked={kind === k}
            onClick={() => {
              setKind(k);
              setPhoto({ status: "idle" });
              setFilled(new Set());
            }}
            className={cn("rounded-[6px] px-3 py-1 text-[13px] font-medium", kind === k ? "bg-brand-600 text-white" : "text-ink-2 hover:bg-surface-2")}
          >
            {k === "z_raporu" ? t("ÖKC Z raporu") : t("Banka POS gün sonu")}
          </button>
        ))}
      </div>

      {kind === "z_raporu" ? (
        <div className="flex gap-3 rounded-[var(--radius-control)] border border-dashed border-line-strong bg-surface-2 p-3">
          {photo.preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- yerel önizleme (blob:)
            <img src={photo.preview} alt={t("Z raporu fotoğrafı")} className="h-24 w-[4.5rem] shrink-0 rounded-[3px] border border-line object-cover" />
          ) : (
            <span className="grid h-24 w-[4.5rem] shrink-0 place-items-center rounded-[3px] border border-line bg-surface text-ink-3" aria-hidden>
              <ScanText className="size-6" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-ink">{t("Fotoğraftan doldur")}</p>
            <p className="text-[12px] text-ink-3">{t("Z raporunun fotoğrafını çekin; değerler forma yazılır, kaydetmeden önce kontrol edersiniz.")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <label className={cn(buttonClass("primary", "sm"), "cursor-pointer", photo.status === "reading" && "pointer-events-none opacity-50")}>
                <Camera aria-hidden /> {t("Fotoğraf çek")}
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={onPhoto} disabled={photo.status === "reading"} />
              </label>
              <label className={cn(buttonClass("secondary", "sm"), "cursor-pointer", photo.status === "reading" && "pointer-events-none opacity-50")}>
                <ImageUp aria-hidden /> {t("Dosyadan seç")}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={onPhoto} disabled={photo.status === "reading"} />
              </label>
            </div>
            <div aria-live="polite" className="mt-2 space-y-1 text-[12.5px]">
              {photo.status === "reading" ? (
                <p className="flex items-center gap-1.5 text-ink-2">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden /> {t("Fotoğraf okunuyor…")}
                </p>
              ) : photo.status === "error" ? (
                <p className="flex items-start gap-1.5 text-critical">
                  <AlertOctagon className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t(photo.error ?? "Fotoğraf okunamadı.")}
                </p>
              ) : photo.status === "done" ? (
                <>
                  <p className="flex items-start gap-1.5 text-good">
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    {t("{n} alan dolduruldu. Kaydetmeden önce rapordaki değerlerle karşılaştırın.", { n: filled.size })}
                  </p>
                  {warnings.map((w, i) => (
                    <p key={i} className="flex items-start gap-1.5 text-warn">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {t(w.text, w.vars)}
                    </p>
                  ))}
                  {photo.res?.result?.note ? <p className="text-ink-3">{photo.res.result.note}</p> : null}
                </>
              ) : null}
              {photo.res?.mode === "demo" && photo.status !== "idle" ? (
                <p className="text-ink-3">{t("Demo: yapay zekâ anahtarı tanımlı olmadığı için fotoğraf gerçekten okunmadı; değerler seçili yazarkasanın son raporundan türetilen örneklerdir.")}</p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">{kind === "z_raporu" ? t("Yazarkasa (ÖKC)") : t("POS terminali")}</span>
          <select name={kind === "z_raporu" ? "cihazSeriNo" : "terminalId"} className={control("cihazSeriNo")} onChange={touched("cihazSeriNo")}>
            {list.map((d) => (
              <option key={d.id} value={kind === "z_raporu" ? d.serial_no : (d.terminal_id ?? d.serial_no)}>
                {d.unit_code} · {kind === "z_raporu" ? `${d.serial_no}${d.model ? ` (${d.model})` : ""}` : `${d.terminal_id} (${d.bank})`}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[13px]">
          <span className="mb-1.5 block font-medium text-ink-2">{t("İş günü")}</span>
          <input name="isGunu" type="date" defaultValue={defaultDate} max={maxDate ?? defaultDate} className={control("isGunu", fe.isGunu)} onInput={touched("isGunu")} />
        </label>
      </div>
      {kind === "z_raporu" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {f("zNo", "Z no", "number")}
            {f("kumulatifToplam", "Kümülatif toplam")}
            {f("fisAdedi", "Fiş adedi", "number")}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {f("kdvHaricToplam", "KDV hariç toplam")}
            {f("kdvToplam", "KDV toplam")}
            {f("iadeToplam", "İade toplam")}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {f("nakitToplam", "Nakit")}
            {f("kartToplam", "Kart")}
            {f("digerToplam", "Diğer")}
          </div>
        </>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {f("kartToplam", "Kart toplamı (KDV dahil)")}
          {f("islemAdedi", "İşlem adedi", "number")}
          {f("iadeToplam", "İade toplamı")}
        </div>
      )}
      <label className="block text-[13px]">
        <span className="mb-1.5 block font-medium text-ink-2">{kind === "z_raporu" ? t("Z raporunun fotoğrafı ya da PDF'i (zorunlu)") : t("Taranmış rapor (isteğe bağlı)")}</span>
        <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" required={kind === "z_raporu"} aria-invalid={state.fieldErrors?.file ? true : undefined} className="max-w-full" />
        {state.fieldErrors?.file ? <span className="mt-1 block text-[12px] text-critical">{t(state.fieldErrors.file)}</span> : null}
        <span className="mt-1 block text-[12px] text-ink-3">
          {kind === "z_raporu" && photo.status === "done"
            ? t("Okunan fotoğraf eklendi; kayıtla birlikte değiştirilemez biçimde saklanır.")
            : t("PDF, JPG veya PNG, en çok 5 MB. Dosya değiştirilemez biçimde saklanır; değerleri yukarıya rapordan aktarın.")}
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={buttonClass("primary", "md")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {t("Kaydet")}
        </button>
        {state.error ? (
          <p role="alert" className="flex items-center gap-1.5 text-[13px] text-critical">
            <AlertOctagon className="size-4" aria-hidden /> {t(state.error)}
          </p>
        ) : state.ok ? (
          <p role="status" className="flex items-center gap-1.5 text-[13px] text-good">
            <CheckCircle2 className="size-4" aria-hidden /> {state.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
