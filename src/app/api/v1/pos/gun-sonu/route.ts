import { authenticate, apiError, readJson, runAsClient } from "@/server/api/auth";
import { posEodSchema } from "@/domain/ingest/schemas";
import { insertPosEod } from "@/server/services/ingest";

/** Banka POS gün sonu (batch) özeti alımı. */
export async function POST(req: Request) {
  const client = await authenticate(req, "pos:gun_sonu");
  if (client instanceof Response) return client;
  const body = await readJson(req, posEodSchema);
  if ("error" in body) return body.error;
  const res = await runAsClient(client, (tx) => insertPosEod(tx, { tenantId: client.tenantId, mallIds: [client.mallId], userId: null }, body.data, "api"));
  if (!res.ok) return apiError(res.status, res.error);
  return Response.json({ durum: "alindi", kanitId: res.id }, { status: 201 });
}
