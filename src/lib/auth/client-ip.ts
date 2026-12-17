/**
 * İstemci IP'si: önce X-Real-IP (Railway kenarı kendisi yazar, istemcinin gönderdiğini değiştirir). Yoksa
 * X-Forwarded-For'da en sağdaki değerleri güvenilir vekiller ekler, soldakileri istemci kendisi yazabilir:
 * GUVENILIR_VEKIL_SAYISI (varsayılan 1) kadar sağdan sayılan değer alınır.
 */
export function forwardedIp(xff: string | null | undefined): string | null {
  if (!xff) return null;
  const parts = xff.split(",").map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  const hops = Math.max(1, Number(process.env.GUVENILIR_VEKIL_SAYISI ?? 1) || 1);
  return (parts[Math.max(0, parts.length - hops)] ?? null)?.slice(0, 64) ?? null;
}
