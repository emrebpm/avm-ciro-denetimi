import type { Metadata, Viewport } from "next";
import { requirePermission } from "@/lib/auth/session";
import { getFieldAppData } from "@/server/queries/field-evidence";
import { FieldApp } from "@/components/field/field-app";

export const metadata: Metadata = {
  title: "Saha formu",
  manifest: "/saha.webmanifest",
  appleWebApp: { capable: true, title: "Saha formu", statusBarStyle: "default" },
  icons: { apple: "/saha-icon-192.png" },
};

export const viewport: Viewport = { themeColor: "#0f1b33", width: "device-width", initialScale: 1 };

/** Denetçinin telefondan açtığı saha formu: çevrimdışı çalışır (service worker + IndexedDB kuyruğu). */
export default async function FieldAppPage() {
  const user = await requirePermission("saha.yonet");
  const { units, tasks } = await getFieldAppData(user);
  return (
    <main className="min-h-dvh bg-canvas">
      <FieldApp units={units} tasks={tasks} userName={user.name} />
    </main>
  );
}
