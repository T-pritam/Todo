import { generateSecret as otpGenerateSecret, generateURI, verifySync } from "otplib";
import QRCode from "qrcode";
import { env } from "@/lib/env";

export function generateSecret(): string {
  return otpGenerateSecret();
}

export function buildOtpAuthUrl(email: string, secret: string): string {
  return generateURI({ secret, label: email, issuer: env.TOTP_APP_NAME });
}

export async function buildQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl, { margin: 1, width: 240 });
}

export function verifyToken(token: string, secret: string): boolean {
  if (!token || !secret) return false;
  try {
    // Allow ±30s (one time-step) so slightly out-of-sync clocks still validate.
    const result = verifySync({ token: token.trim(), secret, epochTolerance: 30 });
    return Boolean(result?.valid);
  } catch {
    return false;
  }
}
