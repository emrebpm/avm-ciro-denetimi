/**
 * Toplu banka yüklemesi sınırları: istemci (bank-import-panel), uç nokta (api/veri-aktarimi/banka) ve next.config.ts'teki
 * 25 MB istek gövdesi sınırı aynı değerlere dayanır (K09). Toplam 20 MB, form alanları ve çok parçalı gövde ekleriyle
 * 25 MB'ın altında kalır.
 */
export const BANK_UPLOAD_LIMITS = { maxFiles: 30, maxFileBytes: 5 * 1024 * 1024, maxTotalBytes: 20 * 1024 * 1024 } as const;

export type UploadCheck = { ok: true } | { ok: false; error: string; status: 400 | 413 };

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Seçilen dosyaların sınır denetimi: istemcide gönderimden önce, sunucuda formdan sonra aynı kural. */
export function checkBankUpload(files: { name: string; size: number }[]): UploadCheck {
  const { maxFiles, maxFileBytes, maxTotalBytes } = BANK_UPLOAD_LIMITS;
  if (files.length > maxFiles) return { ok: false, status: 400, error: `Bir seferde en çok ${maxFiles} ekstre yüklenebilir` };
  const big = files.find((f) => f.size > maxFileBytes);
  if (big) return { ok: false, status: 400, error: `${big.name}: dosya ${mb(maxFileBytes)}'tan büyük olamaz` };
  if (files.reduce((s, f) => s + f.size, 0) > maxTotalBytes) return { ok: false, status: 413, error: totalLimitMessage() };
  return { ok: true };
}

export const totalLimitMessage = () => `Bir seferde yüklenen ekstrelerin toplamı ${mb(BANK_UPLOAD_LIMITS.maxTotalBytes)}'ı aşamaz. Dosyaları birkaç gruba bölerek yükleyin.`;
