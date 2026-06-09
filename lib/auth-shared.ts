/**
 * Edge-safe auth constants shared between lib/jwt.ts (node), the middleware
 * (edge), and API route handlers. Must NOT import Prisma or anything Node-only.
 */

export const USE_SECURE_COOKIES = process.env.NODE_ENV === "production";

export const SESSION_COOKIE_NAME = USE_SECURE_COOKIES
  ? "__Secure-session-token"
  : "session-token";

export const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days in seconds

export interface AuthFlags {
  needsSetup: boolean;
  needsVerify: boolean;
  authenticated: boolean;
}

export function deriveFlags(
  totpEnabled: boolean,
  totpVerified: boolean
): AuthFlags {
  return {
    needsSetup: !totpEnabled,
    needsVerify: totpEnabled && !totpVerified,
    authenticated: totpEnabled && totpVerified,
  };
}

/** Shared cookie attributes used by login / logout / session routes. */
export function sessionCookieBase() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    path: "/",
    secure: USE_SECURE_COOKIES,
  };
}
