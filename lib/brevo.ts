import { env } from "@/lib/env";

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

const PLACEHOLDER_KEYS = new Set([
  "",
  "your_brevo_api_key_here",
  "dev_placeholder_brevo_key",
]);

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
}

/**
 * Send a transactional email via Brevo's REST API (raw fetch, no SDK).
 * No-ops gracefully when the API key is a placeholder so dev/CI never crash.
 */
export async function sendEmail({
  to,
  subject,
  html,
}: SendEmailInput): Promise<{ ok: boolean; skipped?: boolean }> {
  const apiKey = env.BREVO_API_KEY;
  if (PLACEHOLDER_KEYS.has(apiKey)) {
    console.warn(
      `[brevo] Skipping email "${subject}" — BREVO_API_KEY is not configured.`
    );
    return { ok: false, skipped: true };
  }
  if (!env.EMAIL_FROM || !to) {
    console.warn("[brevo] Missing EMAIL_FROM or recipient; skipping send.");
    return { ok: false, skipped: true };
  }

  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { email: env.EMAIL_FROM, name: env.TOTP_APP_NAME },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`[brevo] Send failed (${res.status}): ${text}`);
      return { ok: false };
    }
    return { ok: true };
  } catch (e) {
    console.error("[brevo] Send error:", e);
    return { ok: false };
  }
}
