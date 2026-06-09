import { SignJWT, jwtVerify } from "jose";
import { SESSION_MAX_AGE } from "@/lib/auth-shared";

export interface JwtPayload {
  uid: string;
  email: string;
  totpEnabled: boolean;
  totpVerified: boolean;
}

function getSecret(): Uint8Array {
  const s = process.env.JWT_SECRET ?? "";
  if (!s) throw new Error("JWT_SECRET is not configured");
  return new TextEncoder().encode(s);
}

export async function signToken(payload: JwtPayload): Promise<string> {
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(getSecret());
}

export async function verifyJwt(token: string): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (
      typeof payload.uid !== "string" ||
      typeof payload.email !== "string"
    ) {
      return null;
    }
    return payload as unknown as JwtPayload;
  } catch {
    return null;
  }
}
