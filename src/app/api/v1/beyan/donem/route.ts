import { authenticate, apiError, readJson, runAsClient } from "@/server/api/auth";
import { declarationSchema } from "@/domain/ingest/schemas";
import { insertDeclaration, storeRaw } from "@/server/services/ingest";

/**
 * Dönem ciro beyanı (kiracı ERP / muhasebe yazılımı): aylık, 3 aylık ya da yıllık.
 * Aynı birim ve dönem ikinci kez gönderilirse 409 döner; değişiklik düzeltme talebiyle yapılır.
 */
export async function POST(req: Request) {
  const client = await authenticate(req, "beyan:donem");
  if (client instanceof Response) return client;
  const body = await readJson(req, declarationSchema);
  if ("error" in body) return body.error;
  const res = await runAsClient(client, async (tx) => {
    const r = await insertDeclaration(tx, { tenantId: client.tenantId, mallIds: [client.mallId], userId: null }, body.data, "api");
    if (r.ok) await storeRaw(tx, { mallId: client.mallId, tenantId: client.tenantId }, "api_pos", { tur: "donem_beyani", ...body.data });
    return r;
  });
  if (!res.ok) return apiError(res.status, res.error);
  return Response.json({ durum: "alindi", beyanId: res.id, gecBeyan: res.isLate ?? false }, { status: 201 });
}
