import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/rbac";

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  // E-postadaki bağlantının kaynak kodu (?k=) açılış sayfasına taşınır (demo girişi sayımı).
  const k = (await searchParams).k;
  redirect(user ? homePath(user.role) : typeof k === "string" && k ? `/giris?k=${encodeURIComponent(k)}` : "/giris");
}
