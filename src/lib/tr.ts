/**
 * Türkçe sayı ekleri. Ek, sayının okunuşundaki son sözcüğe göre seçilir:
 * "%7,0" yedi virgül sıfır → "%7,0'ı"; "4" dört → "4'ü"; "%62" altmış iki → "%62'si".
 * Sayı Türkiye biçiminde yazılır (binlik ayırıcı nokta, ondalık virgül).
 */
const DIGITS = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];

/** Tamsayı rakam dizisinin okunuşundaki son sözcük. */
function lastWordOfDigits(digits: string): string {
  if (!/[1-9]/.test(digits)) return "sıfır";
  let zeros = 0;
  let i = digits.length - 1;
  while (digits[i] === "0") {
    zeros++;
    i--;
  }
  const d = Number(digits[i]);
  if (zeros === 0) return DIGITS[d];
  if (zeros === 1) return TENS[d];
  if (zeros === 2) return "yüz";
  if (zeros < 6) return "bin";
  if (zeros < 9) return "milyon";
  if (zeros < 12) return "milyar";
  return "trilyon";
}

/** Sayı metninin (ör. "%7,0", "1.250", "23") okunuşundaki son sözcük. */
export function lastSpokenWord(text: string): string {
  const t = text.replace(/[^\d,.]/g, "");
  const [whole, decimals] = t.split(",");
  if (decimals) return lastWordOfDigits(decimals);
  return lastWordOfDigits((whole ?? "").replace(/\./g, "") || "0");
}

const LAST_VOWEL = /[aeıioöuü](?=[^aeıioöuü]*$)/;
const HARMONY: Record<string, string> = { a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" };

/** Üçüncü tekil iyelik eki: "4" → "4'ü", "%7,0" → "%7,0'ı", "%62" → "%62'si". */
export function possessive(numberText: string): string {
  const word = lastSpokenWord(numberText);
  const vowel = LAST_VOWEL.exec(word)?.[0] ?? "i";
  const endsWithVowel = /[aeıioöuü]$/.test(word);
  return `${numberText}'${endsWithVowel ? "s" : ""}${HARMONY[vowel]}`;
}

/** Cümleyi tek noktayla bitirir: "… A.Ş." sonuna ikinci nokta eklenmez. */
export function withPeriod(text: string): string {
  const t = text.trimEnd();
  return /[.!?…]$/.test(t) ? t : `${t}.`;
}
