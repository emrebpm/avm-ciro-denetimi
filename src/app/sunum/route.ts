import { NextResponse } from "next/server";
import { PRESENTATION_COOKIE } from "@/lib/presentation";

/** /sunum sunum modunu bu tarayıcıda açar, /sunum?kapat kapatır; ardından giriş ekranına döner. */
export function GET(request: Request) {
  const off = new URL(request.url).searchParams.has("kapat");
  const res = new NextResponse(null, { status: 303, headers: { Location: "/giris" } });
  if (off) {
    res.cookies.delete(PRESENTATION_COOKIE);
  } else {
    res.cookies.set(PRESENTATION_COOKIE, "1", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "true",
      maxAge: 60 * 60 * 24 * 90,
    });
  }
  return res;
}
