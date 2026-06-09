import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, parseBody, serverError } from "@/lib/api-helpers";
import {
  generateSecret,
  buildOtpAuthUrl,
  buildQrDataUrl,
  verifyToken,
} from "@/lib/totp";

// GET — return (or create) a provisioning secret + QR code for the current user.
export async function GET(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const force = new URL(request.url).searchParams.get("regenerate") === "1";

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Reuse an existing unconfirmed secret so the QR stays stable across
    // re-renders; generate a fresh one when none exists or when forced.
    let secret = dbUser.totpSecret ?? "";
    if (!secret || force || dbUser.totpEnabled) {
      secret = generateSecret();
      await prisma.user.update({
        where: { id: user.id },
        data: { totpSecret: secret, totpEnabled: force ? false : dbUser.totpEnabled },
      });
    }

    const otpauthUrl = buildOtpAuthUrl(dbUser.email, secret);
    const qrDataUrl = await buildQrDataUrl(otpauthUrl);
    return NextResponse.json({ otpauthUrl, qrDataUrl, secret });
  } catch (e) {
    return serverError(e);
  }
}

const confirmSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

// POST — confirm the provisioning code and enable TOTP.
export async function POST(request: Request) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const parsed = await parseBody(request, confirmSchema);
    if ("error" in parsed) return parsed.error;

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser?.totpSecret) {
      return NextResponse.json(
        { error: "No TOTP secret to confirm. Reload the setup page." },
        { status: 400 }
      );
    }

    if (!verifyToken(parsed.data.code, dbUser.totpSecret)) {
      return NextResponse.json({ error: "Invalid code" }, { status: 400 });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { totpEnabled: true },
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e);
  }
}
