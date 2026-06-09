/**
 * Centralised environment-variable access with startup validation.
 * Throws early (at import time on the server) if a required var is missing,
 * so the app fails fast instead of misbehaving later.
 */

const REQUIRED = [
  "DATABASE_URL",
  "NEXTAUTH_SECRET",
  "NEXTAUTH_URL",
] as const;

function read(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return v;
}

// Validate the hard-required vars at module load (server only). Skip during the
// production *build* phase, where env/DB are intentionally absent — validation
// still runs at runtime when the server boots.
const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";
if (typeof window === "undefined" && !isBuildPhase) {
  for (const key of REQUIRED) {
    if (!process.env[key]) {
      throw new Error(
        `Missing required environment variable: ${key}. ` +
          `Copy .env.example to .env and fill in the values.`
      );
    }
  }
  // NextAuth v5 reads AUTH_SECRET; mirror NEXTAUTH_SECRET if not set.
  if (!process.env.AUTH_SECRET && process.env.NEXTAUTH_SECRET) {
    process.env.AUTH_SECRET = process.env.NEXTAUTH_SECRET;
  }
}

export const env = {
  DATABASE_URL: process.env.DATABASE_URL ?? "",
  NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET ?? "",
  NEXTAUTH_URL: process.env.NEXTAUTH_URL ?? "http://localhost:3000",
  // Email + TOTP are needed at runtime for those features but not to boot.
  BREVO_API_KEY: process.env.BREVO_API_KEY ?? "",
  EMAIL_FROM: process.env.EMAIL_FROM ?? "",
  EMAIL_TO: process.env.EMAIL_TO ?? "",
  TOTP_APP_NAME: process.env.TOTP_APP_NAME ?? "Jarvis",
  TZ: process.env.TZ ?? "Asia/Kolkata",
  APP_DOMAIN: process.env.APP_DOMAIN ?? "",
  NODE_ENV: process.env.NODE_ENV ?? "development",
};

export const IST_TIMEZONE = "Asia/Kolkata";

export function requireEmailEnv() {
  return {
    apiKey: read("BREVO_API_KEY"),
    from: read("EMAIL_FROM"),
    to: read("EMAIL_TO"),
  };
}
