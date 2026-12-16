"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";

const MALL_COOKIE = "avm_secim";

export async function setMallFilter(value: string) {
  const user = await getCurrentUser();
  if (!user) return;
  const v = value === "tum" || user.mallIds.includes(Number(value)) ? value : "tum";
  (await cookies()).set(MALL_COOKIE, v, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 180 });
  revalidatePath("/", "layout");
}
