import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, parseBody, serverError } from "@/lib/api-helpers";
import { verifyToken } from "@/lib/totp";

const schema = z.object({ code: z.string().regex(/^\d{6}$/) });

// POST — verify a 6-digit TOTP code for the logged-in (password-verified) user.
// The actual JWT flip to `authenticated` is done client-side via session.update
// (which re-verifies the code server-side inside the NextAuth jwt callback).
export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = await parseBody(request, schema);
    if ("error" in parsed) return parsed.error;

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser?.totpSecret || !dbUser.totpEnabled) {
      return NextResponse.json(
        { error: "TOTP is not enabled for this account" },
        { status: 400 }
      );
    }

    if (!verifyToken(parsed.data.code, dbUser.totpSecret)) {
      return NextResponse.json({ error: "Invalid code" }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e);
  }
}
