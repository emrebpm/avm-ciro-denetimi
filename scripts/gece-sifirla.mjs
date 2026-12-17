/**
 * Demo ortamında sıfırlama. Yalnız DEMO_MODE=true iken scripts/baslat.sh arka planda başlatır.
 *
 * 1. Gece: her gün 03:00'te (Europe/Istanbul) demo verisi yeniden üretilir. DEMO_TODAY boşsa demo tarihi de
 *    böylece her gün ilerler.
 * 2. Boşta: ziyaretçiler demoda bir şey değiştirdiyse (vaka, not, AI koşusu, tahakkuk onayı vb.; denetim izinde
 *    oturum açma/kapama dışındaki her kayıt) ve DEMO_BOSTA_SIFIRLA_DK dakikadır (varsayılan 45) kimse demoda
 *    gezinmiyorsa demo yeniden üretilir. Sonraki ziyaretçi demoyu temiz hâliyle görür. DEMO_BOSTA_SIFIRLA_DK=0 kapatır.
 *
 * Ayrı süreç: web sunucusu çalışmaya devam eder, sıfırlama sırasında oturumlar düşer. Seed de demo korumasından
 * (scripts/seed/guard.ts) geçer: demo kaydı olmayan veritabanına dokunmaz.
 */
import { spawn } from "node:child_process";
import postgres from "postgres";
import { idleResetNeeded } from "./demo-bosta.mjs";

const HOUR = Number(process.env.DEMO_SIFIRLA_SAAT ?? 3);
const IDLE_MIN = Number(process.env.DEMO_BOSTA_SIFIRLA_DK ?? 45);
const CHECK_MS = 5 * 60_000;
const DB_URL = process.env.DATABASE_OWNER_URL ?? process.env.DATABASE_URL;

let running = false;

function msUntilNext() {
  const now = new Date();
  // İstanbul UTC+3 (yaz saati yok).
  const ist = new Date(now.getTime() + 3 * 3600_000);
  const target = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), HOUR, 0, 0) - 3 * 3600_000);
  if (target.getTime() <= now.getTime()) target.setUTCDate(target.getUTCDate() + 1);
  return target.getTime() - now.getTime();
}

function reseed(reason) {
  if (running) return Promise.resolve(null);
  running = true;
  console.log(`[demo-sifirla] demo verisi yeniden üretiliyor (${reason})…`);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/seed/index.ts"], { stdio: "inherit", env: process.env });
    child.on("exit", (code) => {
      running = false;
      console.log(`[demo-sifirla] bitti (çıkış kodu ${code})`);
      resolve(code);
    });
  });
}

function scheduleNightly() {
  const wait = msUntilNext();
  console.log(`[demo-sifirla] sonraki gece sıfırlaması ${Math.round(wait / 60000)} dk sonra`);
  setTimeout(async () => {
    await reseed("gece");
    scheduleNightly();
  }, wait);
}

function watchIdle() {
  if (!(IDLE_MIN > 0) || !DB_URL) return;
  const sql = postgres(DB_URL, { max: 1, idle_timeout: 20, onnotice: () => {} });
  const tick = async () => {
    try {
      if (!running) {
        const r = await idleResetNeeded(sql, IDLE_MIN);
        if (r.needed) await reseed(`boşta: ${r.changes} ziyaretçi değişikliği, ${IDLE_MIN} dk hareketsiz`);
      }
    } catch (err) {
      console.error("[demo-sifirla] boşta denetimi yapılamadı:", err instanceof Error ? err.message : err);
    }
    setTimeout(tick, CHECK_MS);
  };
  setTimeout(tick, CHECK_MS);
}

scheduleNightly();
watchIdle();
