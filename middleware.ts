import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import {
  SESSION_COOKIE_NAME,
  USE_SECURE_COOKIES,
  deriveFlags,
} from "@/lib/auth-shared";

const AUTH_PAGES = ["/login", "/setup-totp", "/verify-totp"];

function isAuthPage(pathname: string) {
  return AUTH_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  const secret =
    process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "";

  const token = await getToken({
    req,
    secret,
    salt: SESSION_COOKIE_NAME,
    cookieName: SESSION_COOKIE_NAME,
    secureCookie: USE_SECURE_COOKIES,
  });

  // ---- Not logged in ----
  if (!token) {
    if (isAuthPage(pathname)) return NextResponse.next();
    if (isApi) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const url = new URL("/login", req.url);
    return NextResponse.redirect(url);
  }

  const { needsSetup, needsVerify, authenticated } = deriveFlags(
    Boolean(token.totpEnabled),
    Boolean(token.totpVerified)
  );

  // ---- Logged in but TOTP not yet set up ----
  if (needsSetup) {
    if (pathname.startsWith("/setup-totp")) return NextResponse.next();
    if (isApi) {
      // setup-totp API must be reachable; everything else is gated.
      if (pathname.startsWith("/api/auth")) return NextResponse.next();
      return NextResponse.json({ error: "TOTP setup required" }, { status: 403 });
    }
    return NextResponse.redirect(new URL("/setup-totp", req.url));
  }

  // ---- Logged in, TOTP enabled but not verified this session ----
  if (needsVerify) {
    if (pathname.startsWith("/verify-totp")) return NextResponse.next();
    if (isApi) {
      if (pathname.startsWith("/api/auth")) return NextResponse.next();
      return NextResponse.json(
        { error: "TOTP verification required" },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL("/verify-totp", req.url));
  }

  // ---- Fully authenticated ----
  if (authenticated && isAuthPage(pathname)) {
    return NextResponse.redirect(new URL("/board", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api/auth|_next/static|_next/image|favicon.ico|fonts|.*\\.svg$).*)",
  ],
};
