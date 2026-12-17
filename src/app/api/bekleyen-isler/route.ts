import { getCurrentUser } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getInbox } from "@/server/queries/inbox";

/** Üst çubuktaki "Bekleyen işler" düğmesi: kullanıcının rolüne göre yapılacak işler ve sayıları. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ items: [] }, { status: 401 });
  const { ids } = await getSelectedMallIds(user);
  const items = await getInbox(user, ids);
  return Response.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}
