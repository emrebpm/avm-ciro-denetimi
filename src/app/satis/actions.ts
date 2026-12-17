"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SALES_COOKIE, salesKeyOk, salesToken } from "./key";

/** /satis ekranının anahtar formu: doğruysa 30 gün geçerli, yalnız /satis yoluna giden çerez yazar. */
export async function openSales(_p: { error?: string }, formData: FormData): Promise<{ error?: string }> {
  const given = String(formData.get("anahtar") ?? "");
  if (!salesKeyOk(given)) return { error: "Anahtar hatalı." };
  (await cookies()).set(SALES_COOKIE, salesToken()!, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/satis", maxAge: 30 * 86400 });
  redirect("/satis");
}
