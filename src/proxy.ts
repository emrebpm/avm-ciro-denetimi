import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_PATHS = ["/giris", "/kurulum", "/aydinlatma", "/sunum", "/api/v1", "/api/zamanli", "/favicon.ico", "/_next", "/saha-sw.js", "/saha.webmanifest"];

/**
 * İyimser kontrol: oturum çerezi yoksa giriş ekranına yönlendirir.
 * Asıl oturum doğrulaması ve yetki kontrolü sunucu bileşenlerinde ve Server Action'larda yapılır.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (!request.cookies.get("avm_oturum")) {
    const url = request.nextUrl.clone();
    url.pathname = "/giris";
    url.search = pathname === "/" ? "" : `?donus=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico|woff2?)$).*)"],
};
