import { authenticate, apiError, readJson, runAsClient } from "@/server/api/auth";
import { dailySalesSchema } from "@/domain/ingest/schemas";
import { insertDailySales, storeRaw } from "@/server/services/ingest";

/** Günlük ciro beyanı (kiracı ERP / POS yazılımı). Aynı gün ikinci kez gönderilirse 409 döner. */
export async function POST(req: Request) {
  const client = await authenticate(req, "beyan:gunluk");
  if (client instanceof Response) return client;
  const body = await readJson(req, dailySalesSchema);
  if ("error" in body) return body.error;
  const res = await runAsClient(client, async (tx) => {
    const r = await insertDailySales(tx, { tenantId: client.tenantId, mallIds: [client.mallId], userId: null }, body.data, "api");
    if (r.ok) await storeRaw(tx, { mallId: client.mallId, tenantId: client.tenantId }, "api_pos", { tur: "beyan", ...body.data });
    return r;
  });
  if (!res.ok) return apiError(res.status, res.error);
  return Response.json({ durum: "alindi", beyanId: res.id, gecBeyan: res.isLate ?? false }, { status: 201 });
}
