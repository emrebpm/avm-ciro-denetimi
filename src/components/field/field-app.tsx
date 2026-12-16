"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CHECKLIST, COUNT_FIELDS, EVIDENCE_KIND_LABELS, EVIDENCE_KINDS, type Answer, type EvidenceKind } from "@/domain/field-evidence";
import { cn } from "@/lib/utils";

export type FieldUnit = { unitId: number; code: string; brand: string; mall: string; mallId: number };
export type FieldTask = { key: string; label: string; unitId: number; caseId: number | null; planItemId: number | null; kind: EvidenceKind };

type Photo = { blob: Blob; sha256: string; width: number; height: number; takenAt: string; url?: string };
type Status = "bekliyor" | "gonderiliyor" | "gonderildi" | "hata";
type QueueItem = {
  clientId: string;
  createdAt: string;
  status: Status;
  error?: string;
  evidenceId?: number;
  sentPhotos: string[];
  photos: Photo[];
  record: {
    unitId: number;
    caseId: number | null;
    planItemId: number | null;
    kind: EvidenceKind;
    startedAt: string;
    capturedAt: string;
    lat: number | null;
    lon: number | null;
    accuracy: number | null;
    checklist: Record<string, Answer>;
    counts: Record<string, number | null>;
    note: string;
    photoCount: number;
    device: string;
  };
  label: string;
};

/* ---------------- IndexedDB: çevrimdışı kuyruk ---------------- */

const DB_NAME = "avm-saha";
/** public/saha-sw.js ile aynı ad. */
const SW_CACHE = "saha-v1";
const STORE = "kuyruk";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "clientId" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function dbAll(): Promise<QueueItem[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const r = db.transaction(STORE).objectStore(STORE).getAll();
    r.onsuccess = () => resolve((r.result as QueueItem[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    r.onerror = () => reject(r.error);
  });
}
async function dbPut(item: QueueItem) {
  const db = await openDb();
  const { photos, ...rest } = item;
  const clean = { ...rest, photos: photos.map((p) => ({ blob: p.blob, sha256: p.sha256, width: p.width, height: p.height, takenAt: p.takenAt })) };
  return new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, "readwrite");
    t.objectStore(STORE).put(clean);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}
async function dbDelete(id: string) {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, "readwrite");
    t.objectStore(STORE).delete(id);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/* ---------------- Fotoğraf: küçült, JPEG, SHA-256 ---------------- */

async function preparePhoto(file: File): Promise<Photo> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob: Blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Fotoğraf işlenemedi"))), "image/jpeg", 0.82));
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { blob, sha256, width: w, height: h, takenAt: new Date(file.lastModified || Date.now()).toISOString() };
}

const fmtTime = (iso: string) => new Date(iso).toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });

/** Türkçe sayı: nokta binlik ayırıcı, virgül ondalık ("4.250,50" → 4250.5). */
function parseTrNumber(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

type Geo = { lat: number; lon: number; accuracy: number } | null;

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

const emptyChecklist = () => Object.fromEntries(CHECKLIST.map((c) => [c.key, "gozlenmedi" as Answer]));

export function FieldApp({ units, tasks, userName }: { units: FieldUnit[]; tasks: FieldTask[]; userName: string }) {
  const [tab, setTab] = useState<"yeni" | "kuyruk">("yeni");
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Form
  const [taskKey, setTaskKey] = useState("");
  const [unitId, setUnitId] = useState<number | "">("");
  const [kind, setKind] = useState<EvidenceKind>("gozlem");
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString());
  const [geo, setGeo] = useState<Geo>(null);
  const [geoState, setGeoState] = useState<"aliniyor" | "alindi" | "yok">("aliniyor");
  const [checklist, setChecklist] = useState<Record<string, Answer>>(emptyChecklist);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  // Fiş sayısı giren kişiyi aşıyorsa (dönüşüm > %100) kayıt bir kez daha onay ister: büyük olasılıkla sayım hatası.
  const [countsConfirmed, setCountsConfirmed] = useState(false);
  const visitorsN = parseTrNumber(counts.visitors);
  const receiptsN = parseTrNumber(counts.receipts);
  const countWarn = visitorsN != null && receiptsN != null && visitorsN > 0 && receiptsN > visitorsN;
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const list = await dbAll();
    setQueue(list);
  }, []);

  /** Konumu ister; sonuç geri çağrıda yazılır (yükleniyor durumunu çağıran ayarlar). */
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return void Promise.resolve().then(() => setGeoState("yok"));
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGeo({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy });
        setGeoState("alindi");
      },
      () => setGeoState("yok"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }, []);

  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    const waiting = (await dbAll()).filter((i) => i.status !== "gonderildi");
    if (!waiting.length) return;
    setSyncing(true);
    setNotice(null);
    try {
      for (const item of waiting) {
        await dbPut({ ...item, status: "gonderiliyor", error: undefined });
        try {
          const res = await fetch("/api/saha/kanit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ clientId: item.clientId, ...item.record, sentAt: new Date().toISOString() }),
          });
          if (res.status === 401) throw new Error("Oturum süresi doldu: yeniden giriş yapın, kayıt kuyrukta bekliyor");
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error ?? `Sunucu hatası (${res.status})`);
          const sent = [...item.sentPhotos];
          for (const p of item.photos) {
            if (sent.includes(p.sha256)) continue;
            const r = await fetch(`/api/saha/kanit/${item.clientId}/foto`, {
              method: "POST",
              headers: { "Content-Type": "image/jpeg", "x-sha256": p.sha256, "x-taken-at": p.takenAt, "x-width": String(p.width), "x-height": String(p.height) },
              body: p.blob,
            });
            if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Fotoğraf gönderilemedi (${r.status})`);
            sent.push(p.sha256);
            await dbPut({ ...item, status: "gonderiliyor", evidenceId: body.id, sentPhotos: sent });
          }
          // Gönderilen kaydın fotoğrafları cihazdan silinir; özetleri kalır.
          await dbPut({ ...item, status: "gonderildi", evidenceId: body.id, sentPhotos: sent, photos: [] });
        } catch (e) {
          await dbPut({ ...item, status: "hata", error: e instanceof Error ? e.message : "Gönderilemedi" });
          if (e instanceof Error && e.message.startsWith("Oturum")) break;
        }
      }
    } finally {
      setSyncing(false);
      await refresh();
    }
  }, [refresh]);

  useEffect(() => {
    const on = () => void sync();
    window.addEventListener("online", on);
    dbAll()
      .then(setQueue)
      .catch(() => {});
    locate();
    if ("serviceWorker" in navigator && "caches" in window) {
      // Service worker ilk açılışta yüklenen dosyaları göremez: sayfayı ve şu an yüklü uygulama dosyalarını önbelleğe biz koyarız.
      navigator.serviceWorker
        .register("/saha-sw.js", { scope: "/saha" })
        .then(() => caches.open(SW_CACHE))
        .then((c) => {
          const files = performance
            .getEntriesByType("resource")
            .map((e) => new URL(e.name))
            .filter((u) => u.origin === location.origin && u.pathname.startsWith("/_next/static/"))
            .map((u) => u.pathname + u.search);
          return Promise.all([c.add("/saha"), ...[...new Set(files)].map((f) => c.add(f).catch(() => {}))]);
        })
        .catch(() => {});
    }
    // Açılışta kuyrukta bekleyen kayıt varsa gönder (ilk çizimden sonra).
    const t = navigator.onLine ? window.setTimeout(on, 300) : undefined;
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("online", on);
    };
  }, [sync, locate]);

  const byMall = useMemo(() => {
    const m = new Map<string, FieldUnit[]>();
    for (const u of units) m.set(u.mall, [...(m.get(u.mall) ?? []), u]);
    return [...m.entries()];
  }, [units]);

  const pickTask = (key: string) => {
    setTaskKey(key);
    const t = tasks.find((x) => x.key === key);
    if (t) {
      setUnitId(t.unitId);
      setKind(t.kind);
    }
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const list: Photo[] = [];
      for (const f of [...files].slice(0, 12 - photos.length)) {
        const p = await preparePhoto(f);
        list.push({ ...p, url: URL.createObjectURL(p.blob) });
      }
      setPhotos((x) => [...x, ...list]);
    } catch {
      setNotice("Fotoğraf işlenemedi");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const reset = () => {
    photos.forEach((p) => p.url && URL.revokeObjectURL(p.url));
    setTaskKey("");
    setChecklist(emptyChecklist());
    setCounts({});
    setCountsConfirmed(false);
    setNote("");
    setPhotos([]);
    setStartedAt(new Date().toISOString());
    setGeoState("aliniyor");
    locate();
  };

  const save = async () => {
    if (!unitId) return setNotice("Mağaza seçin");
    if (countWarn && !countsConfirmed) {
      setCountsConfirmed(true);
      return setNotice("Fiş sayısı mağazaya giren kişiden fazla. Sayımı kontrol edin; doğruysa Kaydet'e yeniden basın.");
    }
    const u = units.find((x) => x.unitId === unitId)!;
    const t = tasks.find((x) => x.key === taskKey);
    const item: QueueItem = {
      clientId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      status: "bekliyor",
      sentPhotos: [],
      photos,
      label: `${u.brand} · ${u.code} · ${EVIDENCE_KIND_LABELS[kind]}`,
      record: {
        unitId: Number(unitId),
        caseId: t?.caseId ?? null,
        planItemId: t?.planItemId ?? null,
        kind,
        startedAt,
        capturedAt: new Date().toISOString(),
        lat: geo?.lat ?? null,
        lon: geo?.lon ?? null,
        accuracy: geo?.accuracy ?? null,
        checklist,
        counts: Object.fromEntries(COUNT_FIELDS.map((f) => [f.key, parseTrNumber(counts[f.key])])),
        note,
        photoCount: photos.length,
        device: navigator.userAgent.slice(0, 200),
      },
    };
    await dbPut(item);
    reset();
    await refresh();
    setNotice(navigator.onLine ? "Kaydedildi, gönderiliyor…" : "Çevrimdışı kaydedildi; bağlantı gelince gönderilecek.");
    setTab("kuyruk");
    if (navigator.onLine) void sync();
  };

  const pending = queue.filter((q) => q.status !== "gonderildi").length;

  return (
    <div className="mx-auto max-w-[640px] pb-24">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
        <div>
          <h1 className="text-[16px] font-semibold">Saha formu</h1>
          <p className="text-[12px] text-ink-3">{userName}</p>
        </div>
        <div className="flex items-center gap-3 text-[12px]">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden style={{ color: online ? "var(--color-good)" : "var(--color-warn)" }}>
              {online ? "●" : "▲"}
            </span>
            {online ? "Çevrimiçi" : "Çevrimdışı"}
          </span>
          <a href="/denetim-plani" className="text-brand-500">
            Uygulama
          </a>
        </div>
      </header>

      <nav className="flex border-b border-line bg-surface text-[14px]">
        {(["yeni", "kuyruk"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cn("flex-1 py-2.5", tab === k ? "border-b-2 border-ink font-semibold" : "text-ink-3")}>
            {k === "yeni" ? "Yeni kayıt" : `Kuyruk${pending ? ` (${pending})` : ""}`}
          </button>
        ))}
      </nav>

      {notice ? <p className="mx-4 mt-3 rounded-[6px] border border-line bg-surface-2 px-3 py-2 text-[13px]">{notice}</p> : null}

      {tab === "yeni" ? (
        <div className="space-y-4 px-4 pt-4 text-[14px]">
          {tasks.length ? (
            <label className="block">
              <span className="mb-1 block text-[13px] font-medium">Görev</span>
              <select value={taskKey} onChange={(e) => pickTask(e.target.value)} className="h-11 w-full rounded-[6px] border border-line bg-surface px-3">
                <option value="">Görevsiz kayıt</option>
                {tasks.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium">Mağaza</span>
            <select value={unitId} onChange={(e) => setUnitId(e.target.value ? Number(e.target.value) : "")} className="h-11 w-full rounded-[6px] border border-line bg-surface px-3" required>
              <option value="">Seçin</option>
              {byMall.map(([mall, list]) => (
                <optgroup key={mall} label={mall}>
                  {list.map((u) => (
                    <option key={u.unitId} value={u.unitId}>
                      {u.code} · {u.brand}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium">Tür</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as EvidenceKind)} className="h-11 w-full rounded-[6px] border border-line bg-surface px-3">
              {EVIDENCE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {EVIDENCE_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>

          <div className="rounded-[6px] border border-line px-3 py-2 text-[13px]">
            <div className="flex items-center justify-between gap-3">
              <span>
                Başlangıç{" "}
                <span className="num" suppressHydrationWarning>
                  {fmtTime(startedAt)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setGeoState("aliniyor");
                  locate();
                }}
                className="text-brand-500"
              >
                Konumu yenile
              </button>
            </div>
            <p className="text-[12px] text-ink-3">
              {geoState === "alindi" && geo
                ? `Konum ${geo.lat.toFixed(5)}, ${geo.lon.toFixed(5)} (±${Math.round(geo.accuracy)} m)`
                : geoState === "aliniyor"
                  ? "Konum alınıyor…"
                  : "Konum alınamadı: tarayıcı izni gerekli. Kayıt konumsuz da gönderilebilir."}
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="mb-1 text-[13px] font-medium">Kontrol listesi</legend>
            {CHECKLIST.map((c) => (
              <div key={c.key} className="rounded-[6px] border border-line px-3 py-2">
                <p className="mb-2 text-[13px]">{c.label}</p>
                <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={c.label}>
                  {(["evet", "hayir", "gozlenmedi"] as Answer[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      role="radio"
                      aria-checked={checklist[c.key] === a}
                      onClick={() => setChecklist((x) => ({ ...x, [c.key]: a }))}
                      className={cn(
                        "h-10 rounded-[6px] border text-[13px]",
                        checklist[c.key] === a ? (a === "hayir" ? "border-critical bg-critical-bg font-semibold text-critical" : a === "evet" ? "border-good bg-good-bg font-semibold text-good" : "border-ink-3 font-semibold") : "border-line text-ink-3",
                      )}
                    >
                      {a === "evet" ? "Evet" : a === "hayir" ? "Hayır" : "Gözlenmedi"}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>

          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-1 text-[13px] font-medium">Sayımlar</legend>
            {COUNT_FIELDS.map((f) => (
              <label key={f.key} className="block text-[12px] text-ink-3">
                {f.label} ({f.unit})
                <input
                  inputMode="decimal"
                  value={counts[f.key] ?? ""}
                  onChange={(e) => {
                    setCountsConfirmed(false);
                    setCounts((x) => ({ ...x, [f.key]: e.target.value.replace(/[^\d.,]/g, "") }));
                  }}
                  className="num mt-1 h-11 w-full rounded-[6px] border border-line bg-surface px-3 text-[14px] text-ink"
                />
              </label>
            ))}
            {countWarn ? (
              <p role="alert" className="col-span-2 rounded-[6px] border border-warn/40 bg-warn-bg px-3 py-2 text-[12.5px] text-ink">
                Fiş sayısı ({receiptsN}) giren kişiden ({visitorsN}) fazla: dönüşüm %{Math.round((receiptsN! / visitorsN!) * 100)}. Bir kişiye birden çok fiş kesilmediyse sayımı düzeltin.
              </p>
            ) : null}
          </fieldset>

          <label className="block">
            <span className="mb-1 block text-[13px] font-medium">Not</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="w-full rounded-[6px] border border-line bg-surface px-3 py-2" placeholder="Ne gördünüz? Saat, kasa, kişi…" />
          </label>

          <div>
            <span className="mb-1 block text-[13px] font-medium">Fotoğraflar ({photos.length}/12)</span>
            <div className="grid grid-cols-3 gap-2">
              {photos.map((p, i) => (
                <figure key={p.sha256 + i} className="relative overflow-hidden rounded-[6px] border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={`Fotoğraf ${i + 1}`} className="aspect-square w-full object-cover" />
                  <figcaption className="num truncate px-1 py-0.5 text-[10px] text-ink-3">{p.sha256.slice(0, 12)}</figcaption>
                  <button type="button" onClick={() => setPhotos((x) => x.filter((_, j) => j !== i))} className="absolute top-1 right-1 rounded bg-surface/90 px-1.5 text-[12px]" aria-label="Fotoğrafı çıkar">
                    ✕
                  </button>
                </figure>
              ))}
              {photos.length < 12 ? (
                <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="flex aspect-square items-center justify-center rounded-[6px] border border-dashed border-line text-[13px] text-ink-3">
                  {busy ? "İşleniyor…" : "+ Fotoğraf"}
                </button>
              ) : null}
            </div>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
          </div>

          <div className="fixed inset-x-0 bottom-0 border-t border-line bg-surface px-4 py-3">
            <div className="mx-auto flex max-w-[640px] gap-3">
              <button type="button" onClick={reset} className="h-11 rounded-[6px] border border-line px-4 text-[14px]">
                Temizle
              </button>
              <button type="button" onClick={() => void save()} disabled={!unitId || busy} className="h-11 flex-1 rounded-[6px] bg-action text-[14px] font-semibold text-white disabled:opacity-50">
                Kaydet{online ? " ve gönder" : " (çevrimdışı)"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="px-4 pt-4">
          <div className="mb-3 flex items-center justify-between gap-3 text-[13px]">
            <span className="text-ink-3">{queue.length ? `${pending} bekleyen, ${queue.length - pending} gönderilmiş` : "Kuyruk boş"}</span>
            <button type="button" onClick={() => void sync()} disabled={!online || syncing} className="h-9 rounded-[6px] border border-line px-3 disabled:opacity-50">
              {syncing ? "Gönderiliyor…" : "Şimdi gönder"}
            </button>
          </div>
          <ul className="divide-y divide-line rounded-[6px] border border-line text-[13px]">
            {queue.map((q) => (
              <li key={q.clientId} className="px-3 py-2.5">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-medium">{q.label}</span>
                    <span className="block text-[12px] text-ink-3">
                      {fmtTime(q.record.capturedAt)} · {q.record.photoCount} fotoğraf{q.record.lat != null ? " · konumlu" : " · konumsuz"}
                    </span>
                  </span>
                  <span className="shrink-0 text-[12px]">
                    <span aria-hidden style={{ color: q.status === "gonderildi" ? "var(--color-good)" : q.status === "hata" ? "var(--color-critical)" : "var(--color-warn)" }}>
                      {q.status === "gonderildi" ? "● " : q.status === "hata" ? "■ " : "▲ "}
                    </span>
                    {q.status === "gonderildi" ? `Gönderildi #${q.evidenceId}` : q.status === "hata" ? "Hata" : q.status === "gonderiliyor" ? "Gönderiliyor" : "Bekliyor"}
                  </span>
                </div>
                {q.error ? (
                  <p className="mt-1 text-[12px] text-critical">
                    {q.error}
                    {q.error.startsWith("Oturum") ? (
                      <>
                        {" "}
                        <a href="/giris?donus=/saha" className="underline">
                          Giriş yap
                        </a>
                      </>
                    ) : null}
                  </p>
                ) : null}
                {q.status === "gonderildi" ? (
                  <button type="button" onClick={() => void dbDelete(q.clientId).then(refresh)} className="mt-1 text-[12px] text-ink-3 underline">
                    Listeden kaldır
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-ink-3">
            Kayıtlar bu cihazda saklanır ve bağlantı gelince kendiliğinden gönderilir. Gönderilen kaydın fotoğrafları cihazdan silinir; sunucu her fotoğrafın SHA-256 özetini yeniden hesaplayıp karşılaştırır.
          </p>
        </div>
      )}
    </div>
  );
}
