import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireAuth, parseBody, serverError } from "@/lib/api-helpers";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(100),
});

export async function POST(request: Request) {
  try {
    const authed = await requireAuth();
    if ("error" in authed) return authed.error;

    const parsed = await parseBody(request, schema);
    if ("error" in parsed) return parsed.error;

    const dbUser = await prisma.user.findUnique({
      where: { id: authed.user.id },
    });
    if (!dbUser) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const ok = await bcrypt.compare(parsed.data.currentPassword, dbUser.password);
    if (!ok) {
      return NextResponse.json(
        { error: "Current password is incorrect" },
        { status: 400 }
      );
    }

    const hashed = await bcrypt.hash(parsed.data.newPassword, 10);
    await prisma.user.update({
      where: { id: authed.user.id },
      data: { password: hashed },
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e);
  }
}
