/**
 * Demo ortamında gece sıfırlama: her gün 03:00'te (Europe/Istanbul) demo verisini yeniden üretir.
 * Yalnız DEMO_MODE=true iken scripts/baslat.sh arka planda başlatır; ziyaretçilerin denemeleri silinir.
 * Ayrı süreç: web sunucusu çalışmaya devam eder, sıfırlama sırasında oturumlar düşer.
 */
import { spawn } from "node:child_process";

const HOUR = Number(process.env.DEMO_SIFIRLA_SAAT ?? 3);

function msUntilNext() {
  const now = new Date();
  // İstanbul UTC+3 (yaz saati yok).
  const ist = new Date(now.getTime() + 3 * 3600_000);
  const target = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), HOUR, 0, 0) - 3 * 3600_000);
  if (target.getTime() <= now.getTime()) target.setUTCDate(target.getUTCDate() + 1);
  return target.getTime() - now.getTime();
}

function schedule() {
  const wait = msUntilNext();
  console.log(`[gece-sifirla] sonraki demo sıfırlama ${Math.round(wait / 60000)} dk sonra`);
  setTimeout(() => {
    console.log("[gece-sifirla] demo verisi yeniden üretiliyor…");
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/seed/index.ts"], { stdio: "inherit", env: process.env });
    child.on("exit", (code) => {
      console.log(`[gece-sifirla] bitti (çıkış kodu ${code})`);
      schedule();
    });
  }, wait);
}

schedule();
