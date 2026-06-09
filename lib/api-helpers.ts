import { NextResponse } from "next/server";
import { ZodError, type ZodSchema } from "zod";
import { auth } from "@/lib/auth";

export interface SessionUser {
  id: string;
  email: string;
  totpEnabled: boolean;
  totpVerified: boolean;
  authenticated: boolean;
  needsSetup: boolean;
  needsVerify: boolean;
}

/** Returns the session user if logged in, else null. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  return {
    id: session.user.id,
    email: session.user.email ?? "",
    totpEnabled: session.user.totpEnabled,
    totpVerified: session.user.totpVerified,
    authenticated: session.user.authenticated,
    needsSetup: session.user.needsSetup,
    needsVerify: session.user.needsVerify,
  };
}

/** Require a fully-authenticated (password + TOTP) user for data routes. */
export async function requireAuth(): Promise<
  { user: SessionUser } | { error: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!user.authenticated) {
    return {
      error: NextResponse.json(
        { error: "Two-factor authentication required" },
        { status: 403 }
      ),
    };
  }
  return { user };
}

export async function parseBody<T>(
  request: Request,
  schema: ZodSchema<T>
): Promise<{ data: T } | { error: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      error: NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }),
    };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      error: NextResponse.json(
        { error: "Validation failed", issues: flattenZod(result.error) },
        { status: 422 }
      ),
    };
  }
  return { data: result.data };
}

function flattenZod(err: ZodError) {
  return err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

export function serverError(e: unknown) {
  console.error("[api] server error:", e);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}
