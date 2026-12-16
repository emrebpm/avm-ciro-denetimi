/**
 * Bildirim zamanlayıcısı: web sunucusunun yanında arka planda çalışır (scripts/baslat.sh başlatır).
 *   Her pazartesi 08:30 (İstanbul): haftalık özet e-postası
 *   Her gün 10:00 (İstanbul): kiracıya beyan hatırlatması (WhatsApp / SMS)
 * İşi uygulamanın kendisi yapar: POST http://127.0.0.1:$PORT/api/zamanli/<iş>, ZAMANLAYICI_ANAHTARI ile.
 * Aynı gün ya da hafta iki kez çalışsa da kimseye yinelenmez (bildirim kaydındaki dedupe anahtarı).
 * BILDIRIM_ZAMANLAYICI=false ile kapatılır.
 */
const PORT = process.env.PORT || "3000";
const KEY = process.env.ZAMANLAYICI_ANAHTARI;

const JOBS = [
  { is: "haftalik-ozet", weekday: 1, hour: 8, minute: 30 },
  { is: "hatirlatma", weekday: null, hour: 10, minute: 0 },
];

/** Sonraki çalışma anı (İstanbul UTC+3, yaz saati yok). */
function nextRun(job, now = new Date()) {
  const ist = new Date(now.getTime() + 3 * 3600_000);
  for (let add = 0; add <= 7; add++) {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + add, job.hour, job.minute) - 3 * 3600_000);
    const weekday = new Date(d.getTime() + 3 * 3600_000).getUTCDay();
    if (d > now && (job.weekday == null || weekday === job.weekday)) return d;
  }
  throw new Error("zaman hesaplanamadı");
}

async function run(job) {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/api/zamanli/${job.is}`, { method: "POST", headers: { authorization: `Bearer ${KEY}` } });
    console.log(`[zamanlayici] ${job.is}: ${res.status} ${await res.text()}`);
  } catch (e) {
    console.error(`[zamanlayici] ${job.is} çalışmadı:`, e);
  }
}

function schedule(job) {
  const at = nextRun(job);
  const wait = Math.min(at.getTime() - Date.now(), 2 ** 31 - 1);
  console.log(`[zamanlayici] ${job.is} sonraki çalışma ${at.toISOString()}`);
  setTimeout(async () => {
    if (Date.now() >= at.getTime() - 1000) await run(job);
    schedule(job);
  }, wait);
}

if (!KEY) console.log("[zamanlayici] ZAMANLAYICI_ANAHTARI yok; zamanlayıcı kapalı.");
else for (const job of JOBS) schedule(job);
