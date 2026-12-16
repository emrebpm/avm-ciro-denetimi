import { appSql } from "@/db/client";

export async function GET() {
  try {
    await appSql`select 1`;
    return Response.json({ durum: "calisiyor", surum: "0.1.0", zaman: new Date().toISOString() });
  } catch {
    return Response.json({ durum: "veritabani_hatasi" }, { status: 503 });
  }
}
