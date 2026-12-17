import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { homePath } from "@/lib/auth/rbac";

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getSessionUser();
  if (user?.mustChangePassword) redirect("/sifre-belirle");
  // E-postadaki bağlantının kaynak kodu (?k=) açılış sayfasına taşınır (demo girişi sayımı).
  const k = (await searchParams).k;
  redirect(user ? homePath(user.role) : typeof k === "string" && k ? `/giris?k=${encodeURIComponent(k)}` : "/giris");
}
