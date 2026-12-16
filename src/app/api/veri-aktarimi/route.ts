import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { withScope } from "@/db/scoped";
import { addMonths, todayIstanbul, addDays } from "@/lib/dates";
import { parseWorkbook } from "@/domain/import/sheets";
import { readWorkbook, runImport } from "@/server/services/import";
import { runAndStoreAnalysis } from "@/server/services/analysis";
import { audit } from "@/server/audit";

export const maxDuration = 120;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * AVM tarafı toplu veri aktarımı. `kip=kontrol` aynı işlemi çalıştırıp geri alır (önizleme), `kip=aktar` kaydeder.
 * Beyan eklendiyse analiz kendiliğinden yeniden çalışır.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Oturumunuz sona erdi, yeniden giriş yapın" }, 401);
  if (!can(user.role, "sozlesme.yonet")) return json({ error: "Bu işlem için yetkiniz yok" }, 403);
  // Başka siteden gönderilen isteği reddet (çerez SameSite=Lax; ek önlem).
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return json({ error: "Geçersiz istek kaynağı" }, 403);

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const mode = form?.get("kip") === "aktar" ? "aktar" : "kontrol";
  if (!(file instanceof File) || file.size === 0) return json({ error: "Bir .xlsx dosyası seçin" }, 400);
  if (!file.name.toLowerCase().endsWith(".xlsx")) return json({ error: "Yalnız .xlsx biçimi desteklenir (Excel'de Farklı Kaydet → Excel Çalışma Kitabı)" }, 400);
  if (file.size > 15 * 1024 * 1024) return json({ error: "Dosya 15 MB'tan büyük olamaz" }, 400);

  let read;
  try {
    read = await readWorkbook(Buffer.from(await file.arrayBuffer()));
  } catch {
    return json({ error: "Dosya okunamadı. Şablonu kullandığınızdan ve dosyanın .xlsx olduğundan emin olun." }, 400);
  }
  if (!Object.keys(read.input).length) {
    return json({ error: `Tanınan sayfa yok. Sayfa adları şablondaki gibi olmalı (AVM'ler, Mağazalar, Kiracılar, Sözleşmeler, Beyanlar)${read.unknown.length ? `; dosyadaki sayfalar: ${read.unknown.join(", ")}` : ""}.` }, 400);
  }
  const parsed = parseWorkbook(read.input);
  const report = await runImport(user, parsed, { mode, fileName: file.name });

  if (mode === "aktar" && report.changes) {
    if (report.counts.beyan.eklenen > 0 || report.counts.sozlesme.eklenen > 0) {
      try {
        const today = todayIstanbul();
        const toMonth = `${addMonths(today, -1).slice(0, 7)}-01`;
        // Analiz kuruluşun tüm AVM'leri için tek sürüm üretir (yetkisi bir AVM'yle sınırlı kullanıcı aktarım yapsa da).
        const [{ ids }] = await withScope(user.scope, (tx) => tx.execute<{ ids: number[] }>(sql`select app.org_mall_ids(${user.orgId}) as ids`));
        report.analysis = await withScope({ orgId: user.orgId, userId: user.id, mallIds: ids, tenantIds: "*", unitIds: "*" }, async (tx) => {
          const r = await runAndStoreAnalysis(tx, user.orgId, { fromMonth: addMonths(toMonth, -17), toMonth, lastDataDate: addDays(today, -1), triggeredBy: user.id });
          await audit(tx, user, { action: "analiz.calistir", entity: "analysis_runs", entityId: r.runId, after: { bulgu: r.findings, neden: "veri aktarımı" } });
          return { runId: r.runId, findings: r.findings };
        });
      } catch (e) {
        console.error("[veri-aktarimi] analiz çalışmadı", e);
        report.analysis = { error: "Veriler kaydedildi ancak analiz çalışmadı; Model doğrulama sayfasından yeniden çalıştırın." };
      }
    }
    revalidatePath("/", "layout");
  }
  return json(report);
}
