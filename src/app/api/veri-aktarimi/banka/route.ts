import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { toId } from "@/lib/utils";
import { BANK_UPLOAD_LIMITS, checkBankUpload, totalLimitMessage } from "@/lib/upload-limits";
import { BANK_FILE_RE, BankImportError, decodeStatement, runBankImport } from "@/server/services/bank-import";

export const maxDuration = 120;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const MAX_TOTAL = BANK_UPLOAD_LIMITS.maxTotalBytes;
const tooLarge = () => json({ error: totalLimitMessage() }, 413);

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

  // Toplam sınır (K09): istek gövdesi proxy ve sunucu eylemi sınırının (25 MB, next.config.ts) altında kalmalı; aşan
  // istek form ayrıştırılmadan 413 ile reddedilir, ayrıştırma hatası "dosya seçin" diye yanlış söylenmez.
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_TOTAL + 1024 * 1024) return tooLarge();
  const form = await req.formData().catch(() => null);
  if (!form) return declared > MAX_TOTAL ? tooLarge() : json({ error: "Yükleme okunamadı; sayfayı yenileyip dosyaları yeniden seçin." }, 400);
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const mode = form.get("kip") === "aktar" ? "aktar" : "kontrol";
  if (!files.length) return json({ error: "En az bir ekstre dosyası seçin (MT940 ya da CSV)" }, 400);
  const bad = files.find((f) => !BANK_FILE_RE.test(f.name));
  if (bad) return json({ error: `${bad.name}: yalnız MT940 (.sta, .940) ya da CSV/TXT ekstre yüklenebilir` }, 400);
  const limit = checkBankUpload(files);
  if (!limit.ok) return json({ error: limit.error }, limit.status);

  const unitId = toId(form.get("unitId") ?? "");
  const bank = String(form.get("bank") ?? "").trim().slice(0, 120) || null;
  const input: { name: string; content: string }[] = [];
  for (const f of files) {
    const name = f.name.slice(0, 200);
    try {
      input.push({ name, content: decodeStatement(Buffer.from(await f.arrayBuffer())) });
    } catch (e) {
      if (e instanceof BankImportError) return json({ error: `${name}: ${e.message}` }, 400);
      throw e;
    }
  }
  const report = await runBankImport(user, input, { mode, unitId, bank });
  if (mode === "aktar" && report.saved) revalidatePath("/", "layout");
  return json(report);
}
