/**
 * Demo satış izleri: e-posta kaynak kodu temizliği, IP özeti, /satis anahtarı ve demo içi görüşme talebi formu.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeUser = { id: 7, orgId: 1, role: "avm_yonetimi", email: "yonetim@avm.example.com", name: "Demo", tenantId: null, mallIds: [1], scope: {}, sessionId: "s" };
const executed: string[] = [];
let recentCount = 0;

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(async () => fakeUser),
  clientInfo: vi.fn(async () => ({ ip: "203.0.113.9", userAgent: "test" })),
}));
vi.mock("@/db/client", () => ({
  appDb: {
    execute: vi.fn(async (q: { queryChunks?: unknown[] }) => {
      const text = JSON.stringify(q?.queryChunks ?? q);
      executed.push(text);
      return text.includes("count(*)") ? [{ n: recentCount }] : [];
    }),
  },
}));

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.append(k, v);
  return f;
};

describe("kaynak kodu ve IP özeti", () => {
  it("yalnız küçük harf, rakam ve tire kabul edilir", async () => {
    const { cleanSource } = await import("@/server/demo-sales");
    expect(cleanSource("Akis-2026")).toBe("akis-2026");
    expect(cleanSource(" lal ")).toBe("lal");
    expect(cleanSource("<script>")).toBe("");
    expect(cleanSource("a".repeat(33))).toBe("");
    expect(cleanSource(null)).toBe("");
  });

  it("IP özeti tekrar edilebilir, IP'nin kendisini içermez", async () => {
    const { ipDigest } = await import("@/server/demo-sales");
    const d = ipDigest("203.0.113.9");
    expect(d).toMatch(/^[0-9a-f]{16}$/);
    expect(ipDigest("203.0.113.9")).toBe(d);
    expect(ipDigest("203.0.113.10")).not.toBe(d);
    expect(ipDigest(null)).toBeNull();
  });
});

describe("/satis anahtarı", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("anahtar yoksa ya da kısaysa ekran kapalı", async () => {
    const k = await import("@/app/satis/key");
    vi.stubEnv("SATIS_ANAHTARI", "");
    expect(k.salesEnabled()).toBe(false);
    expect(k.salesKeyOk("")).toBe(false);
    vi.stubEnv("SATIS_ANAHTARI", "kisa-anahtar");
    expect(k.salesEnabled()).toBe(false);
  });

  it("doğru anahtar ve çerez kabul edilir, yanlışı reddedilir", async () => {
    const k = await import("@/app/satis/key");
    vi.stubEnv("SATIS_ANAHTARI", "deneme-satis-anahtari-2026");
    expect(k.salesKeyOk("deneme-satis-anahtari-2026")).toBe(true);
    expect(k.salesKeyOk("deneme-satis-anahtari-2027")).toBe(false);
    const token = k.salesToken()!;
    expect(token).not.toContain("deneme");
    expect(k.salesCookieOk(token)).toBe(true);
    expect(k.salesCookieOk(token.replace(/.$/, (c) => (c === "0" ? "1" : "0")))).toBe(false);
    expect(k.salesCookieOk(undefined)).toBe(false);
  });
});

describe("görüşme talebi formu", () => {
  beforeEach(() => {
    executed.length = 0;
    recentCount = 0;
  });
  afterEach(() => vi.unstubAllEnvs());

  const valid = { ad: "Ayşe Kaya", kurum: "Örnek AVM", iletisim: "0532 000 00 00", notlar: "", kaynak: "Akis-2026" };

  it("pilot ortamında çalışmaz, veritabanına dokunmaz", async () => {
    vi.stubEnv("DEMO_MODE", "false");
    const { requestMeeting } = await import("@/server/actions/demo-lead");
    const r = await requestMeeting({}, form(valid));
    expect(r.ok).toBeUndefined();
    expect(executed).toHaveLength(0);
  });

  it("iletişim bilgisi telefon ya da e-posta olmalı", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    const { requestMeeting } = await import("@/server/actions/demo-lead");
    const r = await requestMeeting({}, form({ ...valid, iletisim: "yarın ararım" }));
    expect(r.field).toBe("iletisim");
    expect(executed).toHaveLength(0);
  });

  it("geçerli talep kaydedilir; saatlik sınır aşılınca reddedilir", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    const { requestMeeting } = await import("@/server/actions/demo-lead");
    const ok = await requestMeeting({}, form(valid));
    expect(ok.ok).toBe(true);
    const insert = executed.find((q) => q.includes("insert into satis.demo_talepleri"));
    expect(insert).toBeDefined();
    expect(insert).not.toContain("203.0.113.9");

    executed.length = 0;
    recentCount = 5;
    const limited = await requestMeeting({}, form(valid));
    expect(limited.error).toMatch(/çok sayıda talep/);
    expect(executed.some((q) => q.includes("insert into"))).toBe(false);
  });
});
