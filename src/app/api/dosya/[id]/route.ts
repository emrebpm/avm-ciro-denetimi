import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { withScope } from "@/db/scoped";
import { rows } from "@/server/queries/common";

/** Yüklenmiş belgeyi indirir. Erişim RLS ile kullanıcının AVM, kiracı ve mağaza kapsamına bağlıdır. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Oturum gerekli", { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("Geçersiz dosya", { status: 400 });
  const [f] = await withScope(user.scope, (tx) =>
    rows<{ file_name: string; mime: string; content: Buffer; sha256: string }>(tx, sql`select file_name, mime, content, sha256 from stored_files where id = ${id}`),
  );
  if (!f) return new Response("Dosya bulunamadı", { status: 404 });
  return new Response(new Uint8Array(f.content), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.file_name)}`,
      "X-Content-SHA256": f.sha256,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
