import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { parseEvidenceWorkbook } from "@/domain/import/evidence";
import { TextEncodingError } from "@/lib/text-decode";
import { readEvidenceFile, runEvidenceImport } from "@/server/services/evidence-import";

export const maxDuration = 300;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Z raporu ve POS gün sonu toplu aktarımı (.xlsx ya da .csv). `kip=kontrol` aynı işlemi çalıştırıp geri alır,
 * `kip=aktar` kaydeder. Analiz burada çalışmaz: AI koşusunun analiz adımı yeni kayıt geldiğini görüp yeniden çalıştırır.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Oturumunuz sona erdi, yeniden giriş yapın" }, 401);
  if (!can(user.role, "mutabakat.yonet")) return json({ error: "Bu işlem için yetkiniz yok" }, 403);
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return json({ error: "Geçersiz istek kaynağı" }, 403);

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const mode = form?.get("kip") === "aktar" ? "aktar" : "kontrol";
  if (!(file instanceof File) || file.size === 0) return json({ error: "Bir .xlsx ya da .csv dosyası seçin" }, 400);
  if (!/\.(xlsx|csv|txt)$/i.test(file.name)) return json({ error: "Yalnız .xlsx ya da .csv yüklenebilir" }, 400);
  if (file.size > 10 * 1024 * 1024) return json({ error: "Dosya 10 MB'tan büyük olamaz" }, 400);

  let read;
  try {
    read = await readEvidenceFile(Buffer.from(await file.arrayBuffer()), file.name);
  } catch (e) {
    return json({ error: e instanceof TextEncodingError ? e.message : "Dosya okunamadı. Şablonu kullandığınızdan emin olun." }, 400);
  }
  if (!Object.keys(read.input).length) {
    return json({ error: `Z raporu ya da POS gün sonu sayfası bulunamadı. Sayfa adları ve başlıklar şablondaki gibi olmalı${read.unknown.length ? ` (dosyada: ${read.unknown.join(", ")})` : ""}.` }, 400);
  }
  const parsed = parseEvidenceWorkbook(read.input, { rows: 5_000 });
  const report = await runEvidenceImport(user, parsed, { mode, fileName: file.name.slice(0, 200) });
  if (mode === "aktar" && report.changes) revalidatePath("/", "layout");
  return json(report);
}
