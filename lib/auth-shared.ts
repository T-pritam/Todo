/**
 * Edge-safe auth constants shared between the NextAuth config (node) and the
 * middleware (edge). Must NOT import Prisma or anything Node-only.
 */

export const USE_SECURE_COOKIES =
  process.env.NODE_ENV === "production" &&
  (process.env.NEXTAUTH_URL ?? "").startsWith("https://");

export const SESSION_COOKIE_NAME = USE_SECURE_COOKIES
  ? "__Secure-authjs.session-token"
  : "authjs.session-token";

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
