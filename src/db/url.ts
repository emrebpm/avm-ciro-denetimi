/**
 * Uygulama rolünün (avm_app) bağlantı bilgileri.
 *
 * Yerelde ve CI'da DATABASE_URL doğrudan verilir. Yönetilen barındırmada (Railway) yalnız tablo sahibinin
 * adresi hazır gelir; o zaman aynı sunucu ve veritabanına avm_app rolüyle bağlanılır. Rolün şifresi
 * AVM_APP_PASSWORD verilmişse odur, verilmemişse tablo sahibinin şifresinden türetilir: böylece kimsenin
 * elle bir şifre üretip girmesi gerekmez. (Rolün amacı gizlilik değil, satır düzeyi güvenliği zorunlu kılmaktır;
 * uygulama tablo sahibinin adresini zaten bilir.)
 */
import { createHash } from "node:crypto";

type Env = Record<string, string | undefined>;

export const APP_ROLE = "avm_app";

/** avm_app rolünün şifresi: AVM_APP_PASSWORD, DATABASE_URL içindeki şifre ya da tablo sahibinin şifresinden türetilen değer. */
export function appRolePassword(env: Env = process.env): string | undefined {
  if (env.AVM_APP_PASSWORD) return env.AVM_APP_PASSWORD;
  if (env.DATABASE_URL) {
    const url = new URL(env.DATABASE_URL);
    if (decodeURIComponent(url.username) !== APP_ROLE) return undefined;
    return decodeURIComponent(url.password) || undefined;
  }
  if (!env.DATABASE_OWNER_URL) return undefined;
  const ownerPassword = decodeURIComponent(new URL(env.DATABASE_OWNER_URL).password);
  if (!ownerPassword) return undefined;
  return createHash("sha256").update(`${APP_ROLE}:${ownerPassword}`).digest("base64url");
}

export function appDatabaseUrl(env: Env = process.env): string | undefined {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const password = appRolePassword(env);
  if (!env.DATABASE_OWNER_URL || !password) return undefined;
  const url = new URL(env.DATABASE_OWNER_URL);
  url.username = APP_ROLE;
  url.password = password;
  return url.toString();
}
