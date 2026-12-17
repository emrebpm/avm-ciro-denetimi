/**
 * Duman testi: çalışan uygulamada her demo kullanıcısıyla her sayfayı açar.
 *
 *   npm run build && npm start &   (ya da npm run dev)
 *   npm run test:smoke
 *
 * Her kullanıcı için veritabanına bir oturum yazar (giriş formu ve şifre gerekmez), sonra:
 *  - yetkisi olan sayfaların hatasız açıldığını,
 *  - yetkisi olmayan sayfaların /yetkisiz'e yönlendirdiğini,
 *  - API'nin temel yanıt kodlarını
 * denetler. Oluşturduğu oturumları sonunda siler.
 */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import postgres from "postgres";
import { can, type Permission, type Role } from "../src/lib/auth/rbac";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const API_KEY = process.env.DEMO_API_KEY ?? "avm_demo_bereket_erp_2026_ornek";

const PAGES: [string, Permission | Permission[]][] = [
  ["/panel", "panel.gor"],
  ["/veri-yukleme", "panel.gor"],
  ["/denetim", "denetim.gor"],
  ["/vakalar", "denetim.gor"],
  // Finans vakayı salt okunur görür (tahakkukun dayanağı); düzenleme denetim yetkisiyle.
  ["/vakalar/1", ["denetim.gor", "kira.onayla"]],
  ["/magazalar", "magaza.gor"],
  ["/magazalar/1", "magaza.gor"],
  ["/magazalar/1?ay=2026-06-01", "magaza.gor"],
  ["/beyanlar", "beyan.takip"],
  ["/beyanlar?sekme=duzeltme", "beyan.takip"],
  ["/raporlar", "rapor.gor"],
  ["/raporlar?g=ceyrek&kirilim=magaza", "rapor.gor"],
  ["/raporlar?g=yil&kirilim=kat", "rapor.gor"],
  // 48 saatte ön tarama raporu: analiz bellekte çalışır (yalnız sözleşme ve beyan).
  ["/on-tarama", "rapor.gor"],
  ["/ciro-kirasi", "kira.gor"],
  ["/ciro-kirasi?tur=yil_sonu", "kira.gor"],
  ["/sozlesmeler", "sozlesme.gor"],
  ["/sozlesmeler/1", "sozlesme.gor"],
  ["/veri-kaynaklari", "dis_veri.gor"],
  ["/veri-kaynaklari?sekme=endeks", "dis_veri.gor"],
  ["/entegrasyonlar", "entegrasyon.yonet"],
  ["/yonetim/kurallar", "kural.gor"],
  ["/yonetim/analiz", "kural.gor"],
  ["/yonetim/kullanicilar", "kullanici.yonet"],
  ["/yonetim/denetim-izi", "denetim_izi.gor"],
  ["/yonetim/bildirimler", "panel.gor"],
  ["/kiraci-karnesi", "karne.gor"],
  ["/kiraci-karnesi?grup=mudahale", "karne.gor"],
  ["/kiraci-karnesi/12", "karne.gor"],
  ["/kiraci-karnesi/6/pdf", "karne.gor"],
  ["/asistan", "rapor.gor"],
  ["/asistan?q=Ge%C3%A7en%20y%C4%B1la%20g%C3%B6re%20cirosu%20en%20%C3%A7ok%20d%C3%BC%C5%9Fen%205%20kirac%C4%B1", "rapor.gor"],
  ["/asistan?q=Ayl%C4%B1k%20net%20ciro%20seyri%2C%20ge%C3%A7en%20y%C4%B1lla%20k%C4%B1yasl%C4%B1", "rapor.gor"],
  ["/omnikanal", "omnikanal.gor"],
  ["/omnikanal/24", "omnikanal.gor"],
  ["/istatistik", "denetim.gor"],
  ["/istatistik?test=regresyon", "denetim.gor"],
  ["/istatistik?test=ozet&hepsi=1", "denetim.gor"],
  ["/istatistik/6", "denetim.gor"],
  ["/saha-testleri", "denetim.gor"],
  ["/saha-testleri?tur=gozlem&birim=6", "denetim.gor"],
  ["/saha-testleri/ziyaret/1", "denetim.gor"],
  ["/saha-testleri/gorusme/1", "denetim.gor"],
  ["/saha-testleri/gozlem/1", "denetim.gor"],
  ["/saha-testleri/yeni?tur=gizli-musteri", "saha.yonet"],
  ["/saha-testleri/yeni?tur=gorusme", "saha.yonet"],
  ["/saha-testleri/yeni?tur=gozlem", "saha.yonet"],
  ["/mutabakat", "denetim.gor"],
  ["/mutabakat/6", "denetim.gor"],
  ["/mutabakat/8?dayanak=royalty", "denetim.gor"],
  ["/mutabakat/1", "denetim.gor"],
  ["/denetim-plani", "plan.gor"],
  ["/denetim-plani?yil=2026", "plan.gor"],
  ["/hukuki", "hukuk.gor"],
  ["/hukuki?sozlesme=12", "hukuk.gor"],
  ["/hukuki/2", "hukuk.gor"],
  ["/hukuki/2/ihtarname", "hukuk.gor"],
  ["/saha-kanitlari", "denetim.gor"],
  ["/saha-kanitlari/1", "denetim.gor"],
  ["/saha", "saha.yonet"],
  ["/portal", "portal.gor"],
  ["/portal/beyan", "beyan.gir"],
  ["/portal/excel", "beyan.toplu"],
  ["/portal/belgeler", "belge.yukle"],
  ["/portal/talepler", "portal.gor"],
  ["/portal/raporlar", "portal.gor"],
  ["/portal/entegrasyon", "api_anahtari.yonet"],
  ["/portal/asistan", "portal.gor"],
  ["/portal/asistan?konu=kira", "portal.gor"],
  ["/portal/asistan?soru=Ge%C3%A7%20beyan%20edersem%20ne%20olur", "portal.gor"],
  ["/sihirbaz", "sihirbaz.kullan"],
  ...["ozet", "veri", "analiz", "derin&sozlesme=24", "simulasyon&oran=1&ciro=-5", "soru", "plan", "hukuk", "yazisma", "rapor", "onay"].map((a) => [`/sihirbaz?adim=${a}`, "sihirbaz.kullan"] as [string, Permission]),
  ["/sihirbaz/otomatik", "sihirbaz.kullan"],
  ["/sihirbaz/otomatik?kosu=999999", "sihirbaz.kullan"],
  ["/sihirbaz/rapor", "sihirbaz.kullan"],
  ["/sihirbaz/rapor?sozlesme=24", "sihirbaz.kullan"],
  ["/destek", "destek.kullan"],
  ["/destek?sekme=tum", "destek.kullan"],
  ["/destek/yeni", "destek.kullan"],
  ["/destek/yeni?tur=sistem&sayfa=%2Fpanel", "destek.kullan"],
];

// Sayfa içinde yakalanan hata kartı ve Next'in hata işaretleri
const ERROR_MARKERS = ["şu anda açılamadı", "Application error", "Internal Server Error"];
const FORBIDDEN_MARKER = "NEXT_REDIRECT;replace;/yetkisiz";

type Result = { ok: boolean; line: string };

async function check(path: string, cookie: string, allowed: boolean): Promise<Result> {
  const t0 = Date.now();
  const res = await fetch(BASE + path, { headers: { cookie: `avm_oturum=${cookie}` }, redirect: "manual" });
  const body = res.status === 200 ? await res.text() : "";
  const ms = Date.now() - t0;
  const loc = res.headers.get("location") ?? "";
  const forbidden = body.includes(FORBIDDEN_MARKER) || loc.includes("/yetkisiz");
  const error = ERROR_MARKERS.find((m) => body.includes(m));
  if (allowed) {
    const ok = res.status === 200 && !forbidden && !error;
    return { ok, line: `${ok ? "✓" : "✗"} ${res.status} ${String(ms).padStart(4)} ms ${path}${error ? ` (${error})` : ""}${forbidden ? " (beklenmeyen yetkisiz)" : ""}` };
  }
  return { ok: forbidden, line: `${forbidden ? "✓" : "✗"} ${res.status} ${String(ms).padStart(4)} ms ${path} → ${forbidden ? "yetkisiz" : "AÇILDI (yetki sızıntısı)"}` };
}

async function api(): Promise<Result[]> {
  const post = (path: string, body: unknown, key: string | null = API_KEY) =>
    fetch(BASE + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const cases: [string, Promise<Response>, number][] = [
    ["sağlık", fetch(BASE + "/api/v1/saglik"), 200],
    ["anahtarsız", post("/api/v1/beyan/donem", {}, null), 401],
    ["geçersiz anahtar", post("/api/v1/beyan/donem", {}, "avm_yok"), 401],
    ["bozuk JSON", post("/api/v1/beyan/donem", "{"), 400],
    ["olmayan ay", post("/api/v1/beyan/donem", { birimKodu: "B-01", donem: "2026-13", brut: 1, net: 1, kdv: 0, fisAdedi: 1 }), 422],
    ["olmayan ay (tam tarih)", post("/api/v1/beyan/donem", { birimKodu: "B-01", donem: "2025-13-01", brut: 1, net: 1, kdv: 0, fisAdedi: 1 }), 422],
    ["sıfırıncı ay", post("/api/v1/beyan/donem", { birimKodu: "B-01", donem: "2025-00-01", brut: 1, net: 1, kdv: 0, fisAdedi: 1 }), 422],
    ["çeyrek başı olmayan 3 aylık", post("/api/v1/beyan/donem", { birimKodu: "B-01", donemTuru: "uc_aylik", donem: "2026-08", brut: 1, net: 1, kdv: 0, fisAdedi: 1 }), 422],
    ["bitmemiş dönem", post("/api/v1/beyan/donem", { birimKodu: "B-01", donem: "2099-01", brut: 1, net: 1, kdv: 0, fisAdedi: 1 }), 422],
    ["büyük gövde", post("/api/v1/beyan/donem", JSON.stringify({ x: "a".repeat(100_000) })), 413],
    ["başka kiracının birimi", post("/api/v1/beyan/donem", { birimKodu: "L-112", donem: "2026-11", brut: 1, net: 1, kdv: 0, fisAdedi: 1 }), 404],
    ["davet bağlantısı: oturumsuz açılır, geçersiz bağlantı sayfası", fetch(BASE + "/davet/gecersiz-baglanti-0123456789abcdefghijklmn", { redirect: "manual" }), 200],
    ["şifremi unuttum: oturumsuz açılır", fetch(BASE + "/sifremi-unuttum", { redirect: "manual" }), 200],
    ["şifre belirleme: oturumsuz girişe yönlenir", fetch(BASE + "/sifre-belirle", { redirect: "manual" }), 307],
    ["bekleyen işler: oturumsuz girişe yönlenir", fetch(BASE + "/api/bekleyen-isler", { redirect: "manual" }), 307],
    ["Z/POS toplu aktarım: oturumsuz girişe yönlenir", fetch(BASE + "/api/veri-aktarimi/kanit", { method: "POST", redirect: "manual" }), 307],
    ["banka ekstresi toplu yükleme: oturumsuz girişe yönlenir", fetch(BASE + "/api/veri-aktarimi/banka", { method: "POST", redirect: "manual" }), 307],
    ["Z/POS şablonu: oturumsuz girişe yönlenir", fetch(BASE + "/api/veri-aktarimi/kanit/sablon", { redirect: "manual" }), 307],
    ["zamanlanmış iş: anahtarsız", fetch(BASE + "/api/zamanli/haftalik-ozet", { method: "POST" }), 401],
    ["zamanlanmış iş: yanlış anahtar", fetch(BASE + "/api/zamanli/hatirlatma", { method: "POST", headers: { authorization: "Bearer yanlis" } }), 401],
  ];
  const out: Result[] = [];
  for (const [name, p, expected] of cases) {
    const res = await p;
    out.push({ ok: res.status === expected, line: `${res.status === expected ? "✓" : "✗"} ${res.status} (beklenen ${expected}) API: ${name}` });
  }
  return out;
}

async function main() {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("DATABASE_OWNER_URL tanımlı değil");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const users = await sql<{ id: number; email: string; role: Role }[]>`select id, email, role::text as role from users where is_active order by id`;
  if (!users.length) throw new Error("Kullanıcı yok: önce npm run db:setup çalıştırın");
  const tokens: string[] = [];
  let failed = 0;
  try {
    for (const u of users) {
      const token = randomBytes(32).toString("base64url");
      tokens.push(createHash("sha256").update(token).digest("hex"));
      await sql`insert into sessions (id, user_id, expires_at) values (${tokens.at(-1)!}, ${u.id}, now() + interval '1 hour')`;
      const results: Result[] = [];
      for (const [path, perm] of PAGES) results.push(await check(path, token, (Array.isArray(perm) ? perm : [perm]).some((p) => can(u.role, p))));
      // Destek talebi ayrıntısı: kullanıcının açtığı ilk talep, denetim ekibinde ilk talep.
      const [own] = can(u.role, "destek.yonet")
        ? await sql<{ id: number }[]>`select id from support_tickets order by id limit 1`
        : await sql<{ id: number }[]>`select id from support_tickets where requester_id = ${u.id} order by id limit 1`;
      if (own) results.push(await check(`/destek/${own.id}`, token, true));
      // Üst çubuktaki "Bekleyen işler": her rolde 200 ve liste dönmeli.
      const inbox = await fetch(BASE + "/api/bekleyen-isler", { headers: { cookie: `avm_oturum=${token}` } });
      const inboxBody = inbox.status === 200 ? ((await inbox.json()) as { items?: unknown }) : null;
      const inboxOk = Array.isArray(inboxBody?.items);
      results.push({ ok: inboxOk, line: `${inboxOk ? "✓" : "✗"} ${inbox.status} /api/bekleyen-isler` });
      const bad = results.filter((r) => !r.ok);
      failed += bad.length;
      console.log(`${bad.length ? "✗" : "✓"} ${u.email} (${u.role}): ${results.length - bad.length}/${results.length}`);
      for (const r of bad) console.log("    " + r.line);
    }
    const apiResults = await api();
    for (const r of apiResults) console.log(r.line);
    failed += apiResults.filter((r) => !r.ok).length;
  } finally {
    if (tokens.length) await sql`delete from sessions where id = any(${tokens})`;
    await sql.end();
  }
  if (failed) {
    console.error(`\n${failed} denetim başarısız.`);
    process.exit(1);
  }
  console.log("\nTüm denetimler geçti.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
