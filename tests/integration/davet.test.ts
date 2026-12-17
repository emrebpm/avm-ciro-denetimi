/**
 * Kiracı daveti ve şifre bağlantıları (17.12.2026, parti 4, öneri 3): davet durumu, bağlantı belirtecinin tek
 * kullanımlık ve süreli olması, kullanılınca oturumların kapanması; toplu davette hesap açılması.
 * Veritabanı testleri demo verisi yüklü veritabanı ister; her test kendi işleminde çalışır ve geri alınır.
 */
import "dotenv/config";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import type { Tx } from "@/db/scoped";
import { inviteStatus, invitesCsv, INVITABLE } from "@/domain/tenant-invite";
import { inviteMail, resetMail } from "@/domain/notify/invite";
import { issueGroup } from "@/domain/import/sheets";
import { consumeToken, issueToken, readToken, recentResets } from "@/server/services/user-tokens";
import { inviteCandidates, issueInvites } from "@/server/services/tenant-invites";
import { hasTranslation } from "@/lib/i18n";
import { STATUS_LABELS } from "@/domain/tenant-invite";

const base = { orgId: 1, tenantId: 7, invitePending: false, otherActiveUser: false };
const user = (o: Partial<{ orgId: number; tenantId: number | null; active: boolean; lastLoginAt: Date | null; mustChangePassword: boolean }> = {}) => ({
  orgId: 1, tenantId: 7, active: true, lastLoginAt: null, mustChangePassword: true, ...o,
});

describe("davet durumu", () => {
  it("e-posta ve hesap durumuna göre", () => {
    expect(inviteStatus({ ...base, email: null, user: null })).toBe("eposta_yok");
    expect(inviteStatus({ ...base, email: "finans@", user: null })).toBe("eposta_hatali");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: null })).toBe("davet_edilecek");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: null, otherActiveUser: true })).toBe("baska_hesap");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: user() })).toBe("girmedi");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: user(), invitePending: true })).toBe("bekliyor");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: user({ lastLoginAt: new Date(), mustChangePassword: false }) })).toBe("aktif");
    // Geçici şifreyle girmiş ama kendi şifresini belirlememiş kullanıcı yeniden davet edilebilir.
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: user({ lastLoginAt: new Date(), mustChangePassword: true }) })).toBe("girmedi");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: user({ active: false }) })).toBe("pasif");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: user({ tenantId: 8 }) })).toBe("cakisma");
    expect(inviteStatus({ ...base, email: "a@b.com.tr", user: user({ orgId: 2 }) })).toBe("cakisma");
    expect(INVITABLE).not.toContain("cakisma");
    for (const label of Object.values(STATUS_LABELS)) expect(hasTranslation(label), label).toBe(true);
  });

  it("CSV Excel'de Türkçe açılır; tırnak kaçar", () => {
    const csv = invitesCsv([{ tenant: 'Kuşak "Moda" A.Ş.', email: "a@b.com", link: "https://x/davet/abc", expiresAt: "2026-12-31T10:00:00.000Z" }]);
    expect(csv.startsWith("\ufeff")).toBe(true);
    expect(csv).toContain('"Kuşak ""Moda"" A.Ş.";"a@b.com";"https://x/davet/abc";"2026-12-31"');
  });

  it("e-postalar bağlantıyı içerir ve HTML kaçar", () => {
    const m = inviteMail({ name: "<b>X</b>", mallName: "Lalezar", link: "https://avm/davet/t0k", expiresAt: new Date("2026-12-31T10:00:00Z"), email: "a@b.com" });
    expect(m.html).toContain("https://avm/davet/t0k");
    expect(m.html).not.toContain("<b>X</b>");
    expect(m.text).toContain("31 Aralık 2026");
    expect(resetMail({ name: "A", link: "https://avm/davet/r" }).text).toContain("2 saat");
  });
});

describe("yükleme önizlemesi grupları", () => {
  it("tekrar, belirsiz, hata ve uyarı", () => {
    expect(issueGroup({ sheet: "Beyanlar", row: 3, message: "x", kind: "tekrar" })).toBe("tekrar");
    expect(issueGroup({ sheet: "Beyanlar", row: 3, message: "Bu dönem 5. satırda da var" })).toBe("tekrar");
    expect(issueGroup({ sheet: "Sözleşmeler", row: 3, message: "Mağaza kodu birden çok mağazayla eşleşiyor", warning: true })).toBe("belirsiz");
    expect(issueGroup({ sheet: "Beyanlar", row: 3, message: "Tutar sayı değil" })).toBe("hata");
    expect(issueGroup({ sheet: "Beyanlar", row: 3, message: "Tutar geçen yıla göre çok düşük", warning: true })).toBe("uyari");
  });
});

const ownerUrl = process.env.DATABASE_OWNER_URL;
const run = ownerUrl ? describe : describe.skip;
class Rollback extends Error {}

run("davet ve sıfırlama bağlantıları (veritabanı)", () => {
  let client: postgres.Sql;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  beforeAll(() => {
    client = postgres(ownerUrl!, { max: 1, onnotice: () => {} });
    db = drizzle(client, { schema, casing: "snake_case" });
  });
  afterAll(async () => {
    await client?.end();
  });
  const inTx = async (fn: (tx: Tx) => Promise<void>) => {
    try {
      await db.transaction(async (tx) => {
        await fn(tx as unknown as Tx);
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  };
  const q = async <T,>(tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)) as unknown as T[];

  it("bağlantı tek kullanımlık; kullanılınca oturumlar kapanır ve şifre belirleme işareti kalkar", async () => {
    await inTx(async (tx) => {
      const [u] = await q<{ id: number; org_id: number }>(tx, sql`select id, org_id from users where email = 'magaza@modakuzey.example.com'`);
      await tx.execute(sql`update users set must_change_password = true where id = ${u.id}`);
      await tx.execute(sql`insert into sessions (id, user_id, expires_at) values ('test-oturum-davet', ${u.id}, now() + interval '1 hour')`);
      const old = await issueToken(tx, { orgId: u.org_id, userId: u.id, kind: "davet", createdBy: null });
      const fresh = await issueToken(tx, { orgId: u.org_id, userId: u.id, kind: "davet", createdBy: null });
      // Yeni bağlantı eskisini geçersiz kılar.
      expect(await readToken(tx, old.token)).toBeNull();
      const t = await readToken(tx, fresh.token);
      expect(t?.userId).toBe(u.id);
      expect(t?.kind).toBe("davet");
      expect(fresh.expiresAt.getTime() - Date.now()).toBeGreaterThan(13 * 24 * 3600_000);
      expect(await readToken(tx, "kisa")).toBeNull();

      expect(await consumeToken(tx, t!, "$2b$10$abcdefghijklmnopqrstuuW4K2bZ5q3cR9b1Yb7mJk7Ztq1Y9XoGK")).toBe(true);
      expect(await consumeToken(tx, t!, "x")).toBe(false);
      expect(await readToken(tx, fresh.token)).toBeNull();
      const [after] = await q<{ must: boolean; n: number }>(tx, sql`select must_change_password as must, (select count(*)::int from sessions where user_id = ${u.id}) as n from users where id = ${u.id}`);
      expect(after.must).toBe(false);
      expect(after.n).toBe(0);
    });
  });

  it("süresi dolan bağlantı açılmaz; sıfırlama sayısı saatlik sayılır", async () => {
    await inTx(async (tx) => {
      const [u] = await q<{ id: number; org_id: number }>(tx, sql`select id, org_id from users where email = 'merkez@modakuzey.example.com'`);
      const past = new Date(Date.now() - 3 * 3600_000);
      const old = await issueToken(tx, { orgId: u.org_id, userId: u.id, kind: "sifirlama", createdBy: null, now: past });
      expect(await readToken(tx, old.token)).toBeNull();
      expect(await recentResets(tx, u.id)).toBe(0);
      await issueToken(tx, { orgId: u.org_id, userId: u.id, kind: "sifirlama", createdBy: null });
      await issueToken(tx, { orgId: u.org_id, userId: u.id, kind: "sifirlama", createdBy: null });
      expect(await recentResets(tx, u.id)).toBe(2);
    });
  });

  it("toplu davet: hesabı olmayan kiracıya kiracı merkez hesabı ve bağlantı; sonra 'davet bekliyor'", async () => {
    await inTx(async (tx) => {
      const malls = (await q<{ id: number }>(tx, sql`select id from malls order by id`)).map((m) => m.id);
      const [org] = await q<{ id: number }>(tx, sql`select id from organizations order by id limit 1`);
      const [admin] = await q<{ id: number }>(tx, sql`select id from users where email = 'admin@avm.example.com'`);
      const list = await inviteCandidates(tx, { orgId: org.id, mallIds: malls });
      expect(list.length).toBeGreaterThan(10);
      const target = list.find((c) => c.status === "davet_edilecek");
      expect(target).toBeTruthy();
      // Hesabı olan kiracının (Bereket, API kullanıcısı) e-postası farklı: davet edilebilir ama işaretli gelmez.
      const issued = await issueInvites(tx, { orgId: org.id, adminId: admin.id, candidates: [target!] });
      expect(issued).toHaveLength(1);
      expect(issued[0].created).toBe(true);
      const [nu] = await q<{ role: string; tenant_id: number; must: boolean; mall_ids: number[] }>(tx, sql`select role::text, tenant_id, must_change_password as must, mall_ids from users where email = ${target!.email}`);
      expect(nu.role).toBe("kiraci_merkez");
      expect(nu.tenant_id).toBe(target!.tenantId);
      expect(nu.must).toBe(true);
      expect(nu.mall_ids).toEqual(target!.mallIds);
      expect((await readToken(tx, issued[0].token))?.email).toBe(target!.email);
      const again = await inviteCandidates(tx, { orgId: org.id, mallIds: malls, tenantIds: [target!.tenantId] });
      expect(again[0].status).toBe("bekliyor");
      // Yeniden davet yeni hesap açmaz, eski bağlantıyı geçersiz kılar.
      const second = await issueInvites(tx, { orgId: org.id, adminId: admin.id, candidates: again });
      expect(second[0].created).toBe(false);
      expect(await readToken(tx, issued[0].token)).toBeNull();
      // AVM'si kısıtlı yöneticinin listesi yalnız kendi AVM'lerindeki kiracıları içerir.
      const one = await inviteCandidates(tx, { orgId: org.id, mallIds: [malls[0]] });
      expect(one.every((c) => c.mallIds.every((m) => m === malls[0]))).toBe(true);
    });
  });
});
