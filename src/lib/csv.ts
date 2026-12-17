/**
 * CSV hücresi (noktalı virgül ayraçlı). Excel'de formül olarak çalışabilecek metin (= + - @ sekme, satır başı ile
 * başlayan) başına tek tırnak alır; sayılar ("-1234,56", "12.5") olduğu gibi kalır. Ayraç, tırnak ve satır sonu
 * içeren hücre tırnaklanır.
 */
export function csvCell(value: unknown): string {
  if (value == null) return "";
  let s = value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)*$/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
