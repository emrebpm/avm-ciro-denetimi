import "server-only";
import { sql } from "drizzle-orm";
import { appDb, type Database } from "./client";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Veritabanı oturumuna aktarılan yetki kapsamı. RLS politikaları bu değerleri okur. */
export type DataScope = {
  orgId: number;
  userId: number | null;
  mallIds: number[];
  tenantIds: number[] | "*";
  unitIds: number[] | "*";
};

const list = (v: number[] | "*") => (v === "*" ? "*" : v.join(","));

/**
 * Sorguları kullanıcının yetki kapsamıyla çalıştırır.
 * Her çağrı ayrı bir işlem açar ve `set_config(..., true)` ile ayarları yalnız o işleme yazar;
 * havuzdaki bağlantı başka bir isteğe geçtiğinde kapsam taşınmaz.
 */
export async function withScope<T>(scope: DataScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (scope.mallIds.length === 0) throw new Error("Yetki kapsamında AVM yok");
  return appDb.transaction(async (tx) => {
    await tx.execute(sql`select
      set_config('app.org_id', ${String(scope.orgId)}, true),
      set_config('app.user_id', ${String(scope.userId ?? "")}, true),
      set_config('app.mall_ids', ${list(scope.mallIds)}, true),
      set_config('app.tenant_ids', ${list(scope.tenantIds)}, true),
      set_config('app.unit_ids', ${list(scope.unitIds)}, true)`);
    return fn(tx);
  });
}
