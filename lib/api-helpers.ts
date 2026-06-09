import { NextResponse } from "next/server";
import { ZodError, type ZodSchema } from "zod";
import { cookies } from "next/headers";
import { verifyJwt } from "@/lib/jwt";
import { SESSION_COOKIE_NAME, deriveFlags } from "@/lib/auth-shared";

export interface SessionUser {
  id: string;
  email: string;
  totpEnabled: boolean;
  totpVerified: boolean;
  authenticated: boolean;
  needsSetup: boolean;
  needsVerify: boolean;
}

/** Returns the session user if logged in (password-only is OK), else null. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;

  const payload = await verifyJwt(raw);
  if (!payload?.uid) return null;

  const flags = deriveFlags(
    Boolean(payload.totpEnabled),
    Boolean(payload.totpVerified)
  );
  return {
    id: payload.uid,
    email: payload.email,
    totpEnabled: Boolean(payload.totpEnabled),
    totpVerified: Boolean(payload.totpVerified),
    ...flags,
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
