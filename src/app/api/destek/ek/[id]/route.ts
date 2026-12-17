import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { rows } from "@/server/queries/common";
import { isParty, supportAccess } from "@/server/queries/support";

/**
 * Destek yazışmasındaki eki indirir. Kiracı kapsamı ve iç not ekleri RLS ile, talebin görünürlüğü (kendi talebi,
 * denetim ekibi, izleyen yönetim) uygulamada denetlenir.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Oturum gerekli", { status: 401 });
  if (!can(user.role, "destek.kullan")) return new Response("Yetkiniz yok", { status: 403 });
  const id = Number((await ctx.params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return new Response("Geçersiz dosya", { status: 400 });
  const access = supportAccess(user);
  const [f] = await withScope(user.scope, (tx) =>
    rows<{ file_name: string; mime: string; content: Buffer; sha256: string; internal: boolean; tenant_id: number | null; requester_id: number }>(
      tx,
      sql`select a.file_name, a.mime, a.content, a.sha256, a.internal, t.tenant_id, t.requester_id
          from support_attachments a join support_tickets t on t.id = a.ticket_id where a.id = ${id}`,
    ),
  );
  if (!f || (f.internal && !access.manage) || !(access.manage || access.watch || isParty(user, f))) return new Response("Dosya bulunamadı", { status: 404 });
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
