import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { appDatabaseUrl } from "./url";

export type Database = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { appSql?: postgres.Sql };

function createAppSql() {
  const url = appDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL (ya da DATABASE_OWNER_URL + AVM_APP_PASSWORD) tanımlı değil (.env.example dosyasına bakın)");
  return postgres(url, {
    max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
    idle_timeout: 30,
    connection: { TimeZone: "Europe/Istanbul", application_name: "avm-ciro-web" },
    types: {
      // numeric değerleri JS number olarak al (tutarlar 18,2 hassasiyetinde ve 2^53 altında)
      numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
  });
}

/** Uygulama bağlantısı (avm_app rolü). Doğrudan kullanılmaz; kapsamlı erişim için `withScope` kullanılır. */
export const appSql = globalForDb.appSql ?? createAppSql();
if (process.env.NODE_ENV !== "production") globalForDb.appSql = appSql;

export const appDb: Database = drizzle(appSql, { schema, casing: "snake_case" });
