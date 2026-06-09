import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, parseBody, serverError } from "@/lib/api-helpers";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: authed.user.id },
      select: {
        email: true,
        totpEnabled: true,
        emailDailyReport: true,
        emailTomorrowPreview: true,
      },
    });

    return NextResponse.json({ ...user, emailTo: env.EMAIL_TO });
  } catch (e) {
    return serverError(e);
  }
}

const schema = z.object({
  emailDailyReport: z.boolean().optional(),
  emailTomorrowPreview: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const parsed = await parseBody(request, schema);
    if ("error" in parsed) return parsed.error;

    const user = await prisma.user.update({
      where: { id: authed.user.id },
      data: parsed.data,
      select: {
        emailDailyReport: true,
        emailTomorrowPreview: true,
      },
    });

    return NextResponse.json(user);
  } catch (e) {
    return serverError(e);
  }
}
