import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, sessionCookieBase } from "@/lib/auth-shared";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    ...sessionCookieBase(),
    maxAge: 0,
  });
  return res;
}
