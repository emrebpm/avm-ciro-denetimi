/**
 * Uygulama rolünün (avm_app) bağlantı bilgileri.
 *
 * Yerelde ve CI'da DATABASE_URL doğrudan verilir. Yönetilen barındırmada (Render) yalnız tablo sahibinin
 * adresi hazır gelir; o zaman aynı sunucu ve veritabanına avm_app rolü ve AVM_APP_PASSWORD ile bağlanılır.
 */
type Env = Record<string, string | undefined>;

export const APP_ROLE = "avm_app";

export function appDatabaseUrl(env: Env = process.env): string | undefined {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  if (!env.DATABASE_OWNER_URL || !env.AVM_APP_PASSWORD) return undefined;
  const url = new URL(env.DATABASE_OWNER_URL);
  url.username = APP_ROLE;
  url.password = env.AVM_APP_PASSWORD;
  return url.toString();
}

/** avm_app rolünün şifresi: AVM_APP_PASSWORD ya da DATABASE_URL içindeki şifre. */
export function appRolePassword(env: Env = process.env): string | undefined {
  if (env.AVM_APP_PASSWORD) return env.AVM_APP_PASSWORD;
  if (!env.DATABASE_URL) return undefined;
  const url = new URL(env.DATABASE_URL);
  if (decodeURIComponent(url.username) !== APP_ROLE) return undefined;
  return decodeURIComponent(url.password) || undefined;
}
