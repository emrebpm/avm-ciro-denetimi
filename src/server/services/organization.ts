import "server-only";
import { sql } from "drizzle-orm";
import { malls, organizations, users } from "@/db/schema";
import { appDb } from "@/db/client";
import type { Tx } from "@/db/scoped";
import { norm } from "@/domain/import/sheets";

export type MallInput = {
  code: string;
  name: string;
  city: string;
  district: string;
  region: "istanbul" | "anadolu";
  glaM2: number;
  openingHours?: string;
};

/** Bölge (AYD kıyası): İstanbul'daki AVM'ler "istanbul", diğerleri "anadolu". */
export const regionOf = (city: string): "istanbul" | "anadolu" => (norm(city) === "istanbul" ? "istanbul" : "anadolu");

/**
 * Yeni AVM ekler. AVM satırının RLS kuralı yeni kimliğin kapsamda olmasını ister: kimlik sıradan önceden alınır
 * ve bu işlemin kapsamına (app.mall_ids) eklenir. Kapsam yalnız bu işlem için geçerlidir.
 */
export async function insertMall(tx: Tx, orgId: number, m: MallInput): Promise<number> {
  const [{ id }] = await tx.execute<{ id: number }>(sql`select nextval(pg_get_serial_sequence('malls', 'id'))::int as id`);
  await tx.execute(sql`select set_config('app.mall_ids', concat_ws(',', nullif(nullif(current_setting('app.mall_ids', true), ''), '*'), ${String(id)}::text), true)`);
  await tx.insert(malls).values({ id, orgId, code: m.code, name: m.name, city: m.city, district: m.district, region: m.region, glaM2: m.glaM2, openingHours: m.openingHours ?? "10:00-22:00" });
  return id;
}

const slugify = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "kurulus";

/** Veritabanında hiç kullanıcı yoksa kurulum (ilk yönetici) ekranı açıktır. */
export async function needsSetup(): Promise<boolean> {
  const [r] = await appDb.execute<{ empty: boolean }>(sql`select not exists (select 1 from users) as empty`);
  return Boolean(r?.empty);
}

/**
 * İlk kurulum: kuruluş (AVM yönetim şirketi), ilk AVM ve sistem yöneticisi tek işlemde oluşturulur.
 * `onlyIfEmpty` ile çağrıldığında veritabanında kullanıcı varsa hiçbir şey yazılmaz (kurulum bir kez yapılır).
 */
export async function createOrganization(input: {
  orgName: string;
  mall: MallInput;
  admin: { name: string; email: string; title?: string | null; passwordHash: string };
  onlyIfEmpty: boolean;
  ip?: string | null;
}): Promise<{ orgId: number; mallId: number; userId: number } | null> {
  return appDb.transaction(async (tx) => {
    // Aynı anda iki kurulum isteği gelirse yalnız biri geçer.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('avm_kurulum'))`);
    if (input.onlyIfEmpty) {
      const [r] = await tx.execute<{ n: number }>(sql`select count(*)::int as n from users`);
      if (r.n > 0) return null;
    }
    const base = slugify(input.orgName);
    const [{ taken }] = await tx.execute<{ taken: boolean }>(sql`select exists (select 1 from organizations where slug = ${base}) as taken`);
    const slug = taken ? `${base}-${Date.now().toString(36)}` : base;
    const [org] = await tx.insert(organizations).values({ name: input.orgName, slug }).returning({ id: organizations.id });
    await tx.execute(sql`select set_config('app.org_id', ${String(org.id)}, true), set_config('app.tenant_ids', '*', true), set_config('app.unit_ids', '*', true), set_config('app.mall_ids', '', true)`);
    const mallId = await insertMall(tx, org.id, input.mall);
    const [user] = await tx
      .insert(users)
      .values({ orgId: org.id, email: input.admin.email, name: input.admin.name, title: input.admin.title ?? "Sistem yöneticisi", role: "sistem_yoneticisi", passwordHash: input.admin.passwordHash })
      .returning({ id: users.id });
    await tx.execute(sql`select set_config('app.user_id', ${String(user.id)}, true)`);
    await tx.execute(sql`insert into audit_log (org_id, user_id, user_email, role, ip, action, entity, entity_id, after)
      values (${org.id}, ${user.id}, ${input.admin.email}, 'sistem_yoneticisi', ${input.ip ?? null}, 'kurulum.tamamla', 'organizations', ${String(org.id)},
              ${JSON.stringify({ kurulus: input.orgName, avm: input.mall.name, yonetici: input.admin.email })}::jsonb)`);
    return { orgId: org.id, mallId, userId: user.id };
  });
}
