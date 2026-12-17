import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { toId } from "@/lib/utils";
import { BANK_FILE_RE, decodeStatement, runBankImport } from "@/server/services/bank-import";

export const maxDuration = 120;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const MAX_FILES = 30;
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Banka ekstresi toplu yükleme (MT940 ya da CSV, birden çok dosya). Mağaza seçilmezse her dosyanın mağazası
 * POS terminalinden, VKN'den ya da dosya adındaki birim kodundan bulunur. `kip=kontrol` kaydetmeden gösterir.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Oturumunuz sona erdi, yeniden giriş yapın" }, 401);
  if (!can(user.role, "mutabakat.yonet")) return json({ error: "Bu işlem için yetkiniz yok" }, 403);
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return json({ error: "Geçersiz istek kaynağı" }, 403);

  const form = await req.formData().catch(() => null);
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  const mode = form?.get("kip") === "aktar" ? "aktar" : "kontrol";
  if (!files.length) return json({ error: "En az bir ekstre dosyası seçin (MT940 ya da CSV)" }, 400);
  if (files.length > MAX_FILES) return json({ error: `Bir seferde en çok ${MAX_FILES} ekstre yüklenebilir` }, 400);
  const bad = files.find((f) => !BANK_FILE_RE.test(f.name));
  if (bad) return json({ error: `${bad.name}: yalnız MT940 (.sta, .940) ya da CSV/TXT ekstre yüklenebilir` }, 400);
  const big = files.find((f) => f.size > MAX_BYTES);
  if (big) return json({ error: `${big.name}: dosya 5 MB'tan büyük olamaz` }, 400);

  const unitId = toId(form?.get("unitId") ?? "");
  const bank = String(form?.get("bank") ?? "").trim().slice(0, 120) || null;
  const input = await Promise.all(files.map(async (f) => ({ name: f.name.slice(0, 200), content: decodeStatement(Buffer.from(await f.arrayBuffer())) })));
  const report = await runBankImport(user, input, { mode, unitId, bank });
  if (mode === "aktar" && report.saved) revalidatePath("/", "layout");
  return json(report);
}
