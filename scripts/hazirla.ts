/**
 * Yayın öncesi veritabanı hazırlığı: konteyner her açılışta bunu çalıştırır (scripts/baslat.sh).
 * Her yayında güvenle tekrar çalışır, mevcut veriyi silmez.
 *
 *   1. avm_app rolünü oluşturur ya da şifresini günceller (tablo sahibi değil, RLS'yi aşamaz).
 *   2. Veritabanı boşsa: DEMO_MODE=true ise demo verisini yükler (scripts/seed), değilse göçleri ve referans
 *      verisini (kategori, kural kataloğu, ulusal takvim: scripts/referans.ts) uygular; ilk yönetici /kurulum'dan açılır.
 *   3. Veritabanı doluysa: yalnız yeni göçleri uygular. Demo modunda kayıtlı demo sürümü scripts/seed/version.ts'den
 *      farklıysa demo verisi yeniden üretilir; bu yalnız demo_meta kayıtlı (ya da boş) veritabanında olur.
 *      Gerçek veri bulunan veritabanı DEMO_MODE=true verilse bile silinmez (scripts/seed/guard.ts).
 *
 * Kullanım: npm run db:hazirla   (DATABASE_OWNER_URL yeter; avm_app şifresi src/db/url.ts kurallarıyla bulunur)
 */
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { APP_ROLE, appRolePassword } from "../src/db/url";
import { DEMO_DATA_VERSION } from "./seed/version";
import { ensureReferenceData } from "./referans";
import { demoWipeAllowed } from "./seed/guard";
import { checkEvidenceIndexes, describeIndexChecks } from "./dizin-kontrol";

async function ensureAppRole(sql: postgres.Sql, password: string) {
  const [role] = await sql<{ rolsuper: boolean; rolbypassrls: boolean }[]>`
    select rolsuper, rolbypassrls from pg_roles where rolname = ${APP_ROLE}`;
  if (role && (role.rolsuper || role.rolbypassrls)) {
    throw new Error(`${APP_ROLE} rolü süper kullanıcı ya da BYPASSRLS yetkili: satır düzeyi güvenlik devre dışı kalır, kurulum durduruldu.`);
  }
  // Yönetilen veritabanlarında tablo sahibi süper kullanıcı değildir; ALTER ROLE yalnız şifreyi değiştirir.
  const template = role
    ? `ALTER ROLE ${APP_ROLE} WITH LOGIN PASSWORD %L`
    : `CREATE ROLE ${APP_ROLE} WITH LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`;
  const [{ stmt }] = await sql<{ stmt: string }[]>`select format(${template}::text, ${password}::text) as stmt`;
  await sql.unsafe(stmt);
  const grantTemplate = `GRANT CONNECT ON DATABASE %I TO ${APP_ROLE}`;
  const [{ grant }] = await sql<{ grant: string }[]>`select format(${grantTemplate}::text, current_database()) as grant`;
  await sql.unsafe(grant);
  console.log(role ? `• ${APP_ROLE} rolünün şifresi güncellendi.` : `• ${APP_ROLE} rolü oluşturuldu.`);
}

/** Demo veritabanında kayıtlı demo verisi sürümü (tablo yoksa null). */
async function demoVersion(sql: postgres.Sql): Promise<string | null> {
  const [{ has }] = await sql<{ has: boolean }[]>`select to_regclass('public.demo_meta') is not null as has`;
  if (!has) return null;
  const [row] = await sql<{ version: string }[]>`select version from demo_meta order by seeded_at desc limit 1`;
  return row?.version ?? null;
}

async function main() {
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  if (!ownerUrl) throw new Error("DATABASE_OWNER_URL tanımlı değil");
  const password = appRolePassword();
  if (!password) throw new Error(`${APP_ROLE} şifresi bulunamadı: DATABASE_OWNER_URL bir şifre içermeli ya da AVM_APP_PASSWORD tanımlanmalı`);

  const sql = postgres(ownerUrl, { max: 1, onnotice: () => {} });
  let seed = false;
  try {
    await ensureAppRole(sql, password);
    const [{ ready, periodic }] = await sql<{ ready: boolean; periodic: boolean }[]>`
      select to_regclass('public.organizations') is not null as ready, to_regclass('public.declarations') is not null as periodic`;
    // Demo verisi yüklemek şemayı sıfırlar: yalnız boş ya da demo_meta kayıtlı veritabanında (scripts/seed/guard.ts).
    const wantSeed =
      process.env.DEMO_MODE === "true" && (!ready || !periodic || (await demoVersion(sql)) !== DEMO_DATA_VERSION);
    const wipe = wantSeed ? await demoWipeAllowed(sql) : null;
    if (wipe && !wipe.ok) console.error(`• UYARI: demo verisi yüklenmedi. ${wipe.reason}`);
    if (wipe?.ok) {
      console.log(
        !ready
          ? "• Boş veritabanına demo verisi yüklenecek."
          : !periodic
            ? "• Demo veritabanı eski (günlük beyan) şemada: demo verisi dönemsel beyanlarla yeniden üretilecek."
            : `• Demo verisi sürümü değişti (${DEMO_DATA_VERSION}): demo verisi yeniden üretilecek (${wipe.reason}).`,
      );
      seed = true;
    } else {
      await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });
      console.log(ready ? "• Veritabanı hazır, yeni göçler uygulandı." : "• Boş veritabanına şema kuruldu (demo verisi yüklenmedi).");
      // Göç 0020 tekrar varken tekillik dizinini atlayabilir; dizin yoksa tekrar sayısı yazılır, tekrar kalmadıysa kurulur.
      for (const line of describeIndexChecks(await checkEvidenceIndexes(sql))) console.log(line);
      // Gerçek müşteri ortamı: kategori, kural kataloğu ve ulusal takvim (eksikse). İlk yönetici /kurulum ekranından açılır.
      if (process.env.DEMO_MODE !== "true") await ensureReferenceData(sql);
    }
  } finally {
    await sql.end();
  }

  if (seed) {
    console.log("• Demo verisi yükleniyor…");
    // npm ve tsx sarmalayıcısı olmadan tek süreç: küçük (512 MB) sunucularda bellek payı kalsın.
    const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/seed/index.ts"], { stdio: "inherit", env: process.env });
    if (run.status !== 0) throw new Error("Demo verisi yüklenemedi");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
