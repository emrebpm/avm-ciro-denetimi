import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { toId } from "@/lib/utils";
import { getSelectedMallIds } from "@/server/context";
import { buildFile, type BuiltFile } from "@/server/wizard/package";
import { fileResponse } from "@/server/wizard/documents";
import { audit } from "@/server/audit";
import { withScope } from "@/db/scoped";

/**
 * Sihirbaz belgeleri: rapor.docx (denetim raporu), sunum.pptx (yönetim sunumu), calisma.xlsx (çalışma dosyası),
 * magaza.docx?sozlesme=ID (mağaza denetim notu). ?hedef=yonetim AVM yönetimine giden rapor sürümü.
 * Her indirme denetim izine yazılır.
 */
const FILES: Record<string, BuiltFile["kind"]> = {
  "rapor.docx": "rapor_docx",
  "sunum.pptx": "sunum_pptx",
  "calisma.xlsx": "calisma_xlsx",
  "magaza.docx": "magaza_docx",
};

export async function GET(req: NextRequest, ctx: { params: Promise<{ belge: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Oturum gerekli", { status: 401 });
  if (!can(user.role, "sihirbaz.kullan")) return new Response("Yetkisiz", { status: 403 });
  const kind = FILES[(await ctx.params).belge];
  if (!kind) return new Response("Bulunamadı", { status: 404 });
  const sp = req.nextUrl.searchParams;
  const leaseId = kind === "magaza_docx" ? toId(sp.get("sozlesme") ?? "") : null;
  if (kind === "magaza_docx" && !leaseId) return new Response("Sözleşme seçilmedi", { status: 400 });
  const { ids } = await getSelectedMallIds(user);
  const file = await buildFile(user, ids, kind, { leaseId, audience: sp.get("hedef") === "yonetim" ? "yonetim" : "ic" });
  if (!file) return new Response("Bulunamadı", { status: 404 });
  await withScope(user.scope, (tx) =>
    audit(tx, user, { action: "sihirbaz.belge", entity: "rapor", entityId: leaseId ? `magaza:${leaseId}` : kind, mallId: ids.length === 1 ? ids[0] : null, after: { dosya: file.filename, sha256: file.sha256, boyut: file.buf.length } }),
  );
  return fileResponse(file.buf, file.filename, file.mime);
}
