import { describe, expect, it } from "vitest";
import { appDatabaseUrl, appRolePassword } from "@/db/url";

describe("uygulama veritabanı adresi", () => {
  it("DATABASE_URL verilmişse onu kullanır", () => {
    const env = { DATABASE_URL: "postgres://avm_app:x@db:5432/avm_ciro", DATABASE_OWNER_URL: "postgres://o:p@h/d", AVM_APP_PASSWORD: "y" };
    expect(appDatabaseUrl(env)).toBe(env.DATABASE_URL);
  });

  it("tablo sahibinin adresinden avm_app adresini türetir ve şifreyi kodlar", () => {
    const url = appDatabaseUrl({ DATABASE_OWNER_URL: "postgresql://avm_owner:gizli@dpg-abc-a/avm_ciro", AVM_APP_PASSWORD: "a+b/c=d@e" });
    const parsed = new URL(url!);
    expect(parsed.username).toBe("avm_app");
    expect(decodeURIComponent(parsed.password)).toBe("a+b/c=d@e");
    expect(parsed.host).toBe("dpg-abc-a");
    expect(parsed.pathname).toBe("/avm_ciro");
  });

  it("AVM_APP_PASSWORD yoksa şifreyi tablo sahibinin şifresinden kararlı biçimde türetir", () => {
    const env = { DATABASE_OWNER_URL: "postgresql://postgres:sahip%2Fsifre@postgres.railway.internal:5432/railway" };
    const url = new URL(appDatabaseUrl(env)!);
    expect(url.username).toBe("avm_app");
    expect(url.password).toBe(appRolePassword(env));
    expect(url.password).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.password).not.toContain("sahip");
    expect(appRolePassword({ DATABASE_OWNER_URL: "postgresql://postgres:baska@h/d" })).not.toBe(url.password);
  });

  it("yeterli bilgi yoksa adres üretmez", () => {
    expect(appDatabaseUrl({ DATABASE_OWNER_URL: "postgres://o@h/d" })).toBeUndefined();
    expect(appDatabaseUrl({})).toBeUndefined();
  });

  it("avm_app şifresini AVM_APP_PASSWORD ya da DATABASE_URL'den okur", () => {
    expect(appRolePassword({ AVM_APP_PASSWORD: "s1" })).toBe("s1");
    expect(appRolePassword({ DATABASE_URL: "postgres://avm_app:s%2F2@h/d" })).toBe("s/2");
    expect(appRolePassword({ DATABASE_URL: "postgres://baska:s3@h/d" })).toBeUndefined();
  });
});
