import "server-only";
import { createHash } from "node:crypto";
import { storedFiles } from "@/db/schema";
import type { Tx } from "@/db/scoped";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };

export type FileCheck = { ok: true } | { ok: false; error: string };

/** Yüklenen dosyanın boyut ve türünü denetler (PDF, JPG, PNG; en çok 5 MB). */
export function checkUpload(file: File): FileCheck {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!ALLOWED[ext]) return { ok: false, error: `${file.name}: yalnız PDF, JPG ve PNG yüklenebilir` };
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: `${file.name}: dosya 5 MB'tan büyük olamaz` };
  return { ok: true };
}

/** Seçilmiş dosyaları (boş olanlar hariç) döndürür. */
export const filesOf = (formData: FormData, name: string) => formData.getAll(name).filter((f): f is File => f instanceof File && f.size > 0);

/**
 * Dosyayı veritabanına yazar (SHA-256 ile). Kayıt değiştirilemez ve silinemez: uygulama rolünün
 * stored_files üzerinde UPDATE/DELETE yetkisi yok. Erişim RLS ile kiracı ve mağaza kapsamına bağlı.
 */
export async function storeFile(tx: Tx, owner: { mallId: number; tenantId: number; unitId?: number | null; userId: number }, file: File) {
  const buf = Buffer.from(await file.arrayBuffer());
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  const [row] = await tx
    .insert(storedFiles)
    .values({
      mallId: owner.mallId,
      tenantId: owner.tenantId,
      unitId: owner.unitId ?? null,
      sha256: createHash("sha256").update(buf).digest("hex"),
      fileName: file.name.slice(0, 200),
      mime: ALLOWED[ext] ?? "application/octet-stream",
      sizeBytes: buf.length,
      content: buf,
      uploadedBy: owner.userId,
    })
    .returning({ id: storedFiles.id, sha256: storedFiles.sha256 });
  return row;
}
