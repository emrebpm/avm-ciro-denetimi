/**
 * Demo koruması: demo hesapları bütün ziyaretçilerde ortak olduğundan DEMO_MODE=true iken şifre, kullanıcı, kural,
 * API anahtarı iptali ve kiracı telefonu değiştirilemez. Eylemler veritabanına hiç dokunmadan dönmeli.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeUser = { id: 7, orgId: 1, role: "sistem_yoneticisi", email: "admin@avm.example.com", name: "Demo", tenantId: null, mallIds: [1], scope: {}, sessionId: "s" };

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(async () => fakeUser),
  requirePermission: vi.fn(async () => fakeUser),
  getCurrentUser: vi.fn(async () => fakeUser),
  idleMinutes: vi.fn(() => 15),
}));
const dbTouched = vi.fn();
vi.mock("@/db/scoped", () => ({ withScope: vi.fn(async () => dbTouched()) }));
vi.mock("@/db/client", () => ({
  appDb: new Proxy({}, { get: () => () => { dbTouched(); throw new Error("veritabanına dokunulmamalı"); } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()), cookies: vi.fn(async () => ({ get: () => undefined })) }));

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.append(k, v);
  return f;
};

describe("demo koruması", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
    dbTouched.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("şifre değiştirme kapalı", async () => {
    const { changePassword } = await import("@/server/actions/account");
    const r = await changePassword({}, form({ current: "x", next: "YeniSifre2027", again: "YeniSifre2027" }));
    expect(r.error).toMatch(/Demo ortamında kapalı/);
    expect(dbTouched).not.toHaveBeenCalled();
  });

  it("kullanıcı açma, mağaza atama, şifre sıfırlama, pasifleştirme ve kural değişikliği kapalı", async () => {
    const a = await import("@/server/actions/admin");
    for (const r of [
      await a.createUser({}, form({ email: "yeni@example.com", name: "Yeni", role: "denetci" })),
      await a.setUserUnits({}, form({ id: "3", unitIds: "5" })),
      await a.resetUserPassword({}, form({ id: "3" })),
      await a.updateRule({}, form({ code: "R01", reason: "deneme amaçlı" })),
    ]) {
      expect(r.error).toMatch(/Demo ortamında kapalı/);
    }
    await a.setUserActive(form({ id: "3", active: "0" }));
    expect(dbTouched).not.toHaveBeenCalled();
  });

  it("API anahtarı iptali ve kiracı telefonu kaydı kapalı", async () => {
    const { revokeApiKey } = await import("@/server/actions/api-keys");
    await revokeApiKey(form({ id: "1" }));
    const session = await import("@/lib/auth/session");
    vi.mocked(session.requireUser).mockResolvedValueOnce({ ...fakeUser, role: "kiraci_magaza", tenantId: 4 } as never);
    const { updateNotifyPrefs } = await import("@/server/actions/notify");
    // Kullanıcının mevcut tercihi withScope'tan okunur; demo kontrolü kiracı dalında kayıttan önce döner.
    const scoped = await import("@/db/scoped");
    vi.mocked(scoped.withScope).mockResolvedValueOnce([{ weeklyDigest: true, phone: null, channel: "yok", consent: null }] as never);
    const r = await updateNotifyPrefs({}, form({ kanal: "whatsapp", telefon: "05321234567", onay: "on" }));
    expect(r.error).toMatch(/telefon numarası kaydedilmez/);
    expect(dbTouched).not.toHaveBeenCalled();
  });

  it("demo dışında koruma devreye girmez", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    const { isDemoMode } = await import("@/lib/demo");
    expect(isDemoMode()).toBe(false);
  });
});
