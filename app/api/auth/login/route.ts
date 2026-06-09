import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { rateLimit, resetRateLimit } from "@/lib/rate-limit";
import { signToken } from "@/lib/jwt";
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE,
  sessionCookieBase,
} from "@/lib/auth-shared";
import "@/lib/env"; // triggers env validation

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  const { email, password } = parsed.data;
  const key = `login:${email.toLowerCase()}`;

  try {
    const rl = rateLimit(key, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: "Too many login attempts. Try again later.",
          retryAfter: rl.retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });

    // Same response for missing user and wrong password — no user enumeration.
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    resetRateLimit(key);

    const token = await signToken({
      uid: user.id,
      email: user.email,
      totpEnabled: user.totpEnabled,
      totpVerified: false,
    });

    const res = NextResponse.json({ ok: true });
    res.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: token,
      ...sessionCookieBase(),
      maxAge: SESSION_MAX_AGE,
    });
    return res;
  } catch (e) {
    console.error("[auth/login]", e);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
