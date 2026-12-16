import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { rows } from "@/server/queries/common";

/** Saha fotoğrafı (yalnız AVM personeli; RLS kapsamı). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Oturum gerekli", { status: 401 });
  if (!can(user.role, "denetim.gor") && !can(user.role, "saha.yonet")) return new Response("Yetki yok", { status: 403 });
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("Geçersiz", { status: 400 });
  const [f] = await withScope(user.scope, (tx) => rows<{ mime: string; content: Buffer; sha256: string }>(tx, sql`select mime, content, sha256 from field_evidence_photos where id = ${id}`));
  if (!f) return new Response("Bulunamadı", { status: 404 });
  return new Response(new Uint8Array(f.content), {
    headers: { "Content-Type": f.mime, "X-Content-SHA256": f.sha256, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
