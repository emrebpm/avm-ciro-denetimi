/**
 * İndirme başlığı. HTTP başlığında yalnız ASCII olabilir: Türkçe karakterli dosya adı (ör. AVM kodu "ÇRŞ") doğrudan
 * yazılırsa yanıt hata verir. ASCII karşılığı `filename`, özgün ad `filename*` (RFC 6266 / 5987) ile gönderilir.
 */
const TR: Record<string, string> = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U" };

export function asciiFilename(name: string): string {
  const ascii = name
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR[c] ?? c)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  return ascii.trim() || "dosya";
}

export function attachmentHeader(filename: string): string {
  return `attachment; filename="${asciiFilename(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
