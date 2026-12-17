/** Yüklenen metin dosyasının (CSV, TXT, MT940) karakter kodlaması tanınamadı. */
export class TextEncodingError extends Error {}

const UTF8 = new TextDecoder("utf-8", { fatal: true });
const CP1254 = new TextDecoder("windows-1254");
/** Metin dosyasında olmaması gereken denetim karakterleri: varsa dosya ikili (ör. .xlsx) ya da kodlaması başka. */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u0080-\u009F\uFFFD]/;

/**
 * Türk bankalarının ve kasa yazılımlarının dışa aktarımları UTF-8, UTF-16 (Excel "Unicode metin") ya da Windows-1254
 * gelir (K10). Sıra: bayt sırası işareti (BOM), katı UTF-8, Windows-1254. Latin-1 kullanılmaz: "İ, ş, ğ, ı" Latin-1'de
 * başka harflere döner ve "İşlem tarihi" gibi başlıklar tanınmaz. Sonuçta denetim karakteri kalırsa dosya reddedilir.
 */
export function decodeTurkishText(buf: Buffer | Uint8Array): string {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  let text: string;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) text = utf8Strict(b.subarray(3));
  else if (b[0] === 0xff && b[1] === 0xfe) text = new TextDecoder("utf-16le").decode(b.subarray(2));
  else if (b[0] === 0xfe && b[1] === 0xff) text = new TextDecoder("utf-16be").decode(b.subarray(2));
  else {
    try {
      text = UTF8.decode(b);
    } catch {
      text = CP1254.decode(b);
    }
  }
  if (CONTROL.test(text)) throw new TextEncodingError("Dosyanın karakter kodlaması tanınamadı. Dosyayı UTF-8 ya da Windows-1254 (Türkçe) metin olarak kaydedip yeniden yükleyin.");
  return text;
}

function utf8Strict(b: Buffer) {
  try {
    return UTF8.decode(b);
  } catch {
    throw new TextEncodingError("Dosya UTF-8 olarak işaretli ama içinde UTF-8 olmayan karakterler var. Dosyayı yeniden dışa aktarın.");
  }
}
