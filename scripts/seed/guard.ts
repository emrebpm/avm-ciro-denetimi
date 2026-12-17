/**
 * Demo verisini yüklemek veritabanını sıfırlar (DROP SCHEMA public CASCADE). Bu koruma, yanlışlıkla
 * DEMO_MODE=true verilmiş gerçek bir müşteri veritabanının silinmesini engeller.
 *
 * Sıfırlamaya yalnız şu durumlarda izin verilir (hepsinde DEMO_MODE=true olmalı):
 *   - şema hiç kurulmamış (organizations tablosu yok),
 *   - veritabanı daha önce demo verisiyle kurulmuş (demo_meta tablosu var),
 *   - şema kurulu ama hiç kuruluş ve kullanıcı yok (ilk yönetici açılmamış boş veritabanı),
 *   - DEMO_SIFIRLAMA_ONAYI ortam değişkeni veritabanının adına eşit (bilinçli, açık onay).
 */
import type postgres from "postgres";

export type WipeDecision = { ok: true; reason: string } | { ok: false; reason: string };

export async function demoWipeAllowed(sql: postgres.Sql): Promise<WipeDecision> {
  if (process.env.DEMO_MODE !== "true") return { ok: false, reason: "DEMO_MODE=true değil" };
  const [db] = await sql<{ name: string; orgs: boolean; meta: boolean; users: boolean }[]>`
    select current_database() as name,
           to_regclass('public.organizations') is not null as orgs,
           to_regclass('public.demo_meta') is not null as meta,
           to_regclass('public.users') is not null as users`;
  if (process.env.DEMO_SIFIRLAMA_ONAYI && process.env.DEMO_SIFIRLAMA_ONAYI === db.name) {
    return { ok: true, reason: `DEMO_SIFIRLAMA_ONAYI=${db.name} ile açık onay` };
  }
  if (!db.orgs) return { ok: true, reason: "şema kurulmamış" };
  if (db.meta) return { ok: true, reason: "demo veritabanı (demo_meta var)" };
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from organizations`;
  const [{ u }] = db.users ? await sql<{ u: number }[]>`select count(*)::int as u from users` : [{ u: 0 }];
  if (n === 0 && u === 0) return { ok: true, reason: "boş veritabanı (kuruluş ve kullanıcı yok)" };
  return {
    ok: false,
    reason:
      `"${db.name}" veritabanında ${n} kuruluş ve ${u} kullanıcı var, demo kaydı (demo_meta) yok: gerçek veri olabilir, silinmedi. ` +
      `Bu bir demo veritabanıysa ve gerçekten sıfırlanacaksa DEMO_SIFIRLAMA_ONAYI=${db.name} verin; değilse DEMO_MODE=false yapın.`,
  };
}
