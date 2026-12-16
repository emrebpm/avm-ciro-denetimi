import { authenticate, apiError, readJson, runAsClient } from "@/server/api/auth";
import { zReportSchema } from "@/domain/ingest/schemas";
import { insertZReport } from "@/server/services/ingest";

/** ÖKC Z raporu alımı (yazarkasa üreticisi veya kiracı ERP'si gönderir). */
export async function POST(req: Request) {
  const client = await authenticate(req, "okc:z_raporu");
  if (client instanceof Response) return client;
  const body = await readJson(req, zReportSchema);
  if ("error" in body) return body.error;
  const res = await runAsClient(client, (tx) => insertZReport(tx, { tenantId: client.tenantId, mallIds: [client.mallId], userId: null }, body.data, "api"));
  if (!res.ok) return apiError(res.status, res.error);
  return Response.json({ durum: "alindi", kanitId: res.id }, { status: 201 });
}
