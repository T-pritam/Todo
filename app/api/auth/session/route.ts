import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { verifyJwt, signToken } from "@/lib/jwt";
import { verifyToken as verifyTotpCode } from "@/lib/totp";
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE,
  sessionCookieBase,
  deriveFlags,
} from "@/lib/auth-shared";
import { serverError } from "@/lib/api-helpers";

const bodySchema = z.object({
  totpCode: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});

// POST /api/auth/session
// Re-reads the DB, optionally verifies a TOTP code, re-signs the JWT with
// updated flags, sets the new cookie, and returns the fresh session data.
// This replaces NextAuth's session.update({ totpCode }) mechanism.
export async function POST(request: Request) {
  try {
    const cookieStore = cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    const current = await verifyJwt(rawToken);
    if (!current?.uid) {
      return NextResponse.json(
        { error: "Invalid or expired session" },
        { status: 401 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    // Always re-fetch to pick up DB changes (e.g. totpEnabled just set to true
    // by the setup-totp POST that ran immediately before this call).
    const dbUser = await prisma.user.findUnique({ where: { id: current.uid } });
    if (!dbUser) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Carry over any existing verification; upgrade to true if a valid code is supplied.
    let totpVerified = current.totpVerified;
    const { totpCode } = parsed.data;
    if (totpCode && dbUser.totpSecret && verifyTotpCode(totpCode, dbUser.totpSecret)) {
      totpVerified = true;
    }

    const newToken = await signToken({
      uid: dbUser.id,
      email: dbUser.email,
      totpEnabled: dbUser.totpEnabled,
      totpVerified,
    });

    const flags = deriveFlags(dbUser.totpEnabled, totpVerified);
    const sessionData = {
      user: {
        id: dbUser.id,
        email: dbUser.email,
        totpEnabled: dbUser.totpEnabled,
        totpVerified,
        ...flags,
      },
    };

    const res = NextResponse.json(sessionData);
    res.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: newToken,
      ...sessionCookieBase(),
      maxAge: SESSION_MAX_AGE,
    });
    return res;
  } catch (e) {
    return serverError(e);
  }
}
