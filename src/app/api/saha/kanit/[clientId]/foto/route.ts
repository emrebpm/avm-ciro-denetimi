import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { one } from "@/server/queries/common";

const MAX_BYTES = 4 * 1024 * 1024;
const MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saha kaydının fotoğrafı (ham gövde). İstemcinin gönderdiği SHA-256 sunucuda yeniden hesaplanıp karşılaştırılır. */
export async function POST(req: Request, ctx: { params: Promise<{ clientId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Oturum gerekli" }, { status: 401 });
  if (!can(user.role, "saha.yonet")) return Response.json({ error: "Yetki yok" }, { status: 403 });
  const { clientId } = await ctx.params;
  if (!UUID.test(clientId)) return Response.json({ error: "Geçersiz kayıt kimliği" }, { status: 400 });
  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!MIME.has(mime)) return Response.json({ error: "Desteklenmeyen dosya türü" }, { status: 415 });
  const buf = Buffer.from(await req.arrayBuffer());
  if (!buf.length || buf.length > MAX_BYTES) return Response.json({ error: "Dosya boş ya da çok büyük" }, { status: 413 });
  const sha = createHash("sha256").update(buf).digest("hex");
  const claimed = (req.headers.get("x-sha256") ?? "").toLowerCase();
  if (claimed && claimed !== sha) return Response.json({ error: "Özet uyuşmuyor: dosya yolda değişmiş" }, { status: 422 });
  const takenRaw = req.headers.get("x-taken-at");
  const taken = takenRaw && !Number.isNaN(Date.parse(takenRaw)) ? new Date(takenRaw) : new Date();
  const dim = (h: string) => {
    const n = Math.round(Number(req.headers.get(h)));
    return Number.isFinite(n) && n > 0 && n < 100_000 ? n : null;
  };
  const width = dim("x-width");
  const height = dim("x-height");

  const res = await withScope(user.scope, async (tx) => {
    const ev = await one<{ id: number; mall_id: number; created_by: number }>(tx, sql`select id, mall_id, created_by from field_evidence where client_id = ${clientId}`);
    if (!ev || ev.created_by !== user.id) return null;
    const rows = await tx.execute(
      sql`insert into field_evidence_photos (evidence_id, mall_id, sha256, mime, size_bytes, width, height, taken_at, content)
          values (${ev.id}, ${ev.mall_id}, ${sha}, ${mime}, ${buf.length}, ${width}, ${height}, ${taken.toISOString()}, ${buf})
          on conflict (evidence_id, sha256) do nothing returning id`,
    );
    return { evidenceId: ev.id, sha256: sha, duplicate: rows.length === 0 };
  });
  if (!res) return Response.json({ error: "Kayıt bulunamadı" }, { status: 404 });
  return Response.json(res, { status: res.duplicate ? 200 : 201 });
}
