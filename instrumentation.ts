/**
 * Next.js instrumentation hook — runs once when the server boots.
 * We start the cron scheduler here (Node runtime only).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { initCron } = await import("@/lib/cron");
    initCron();
  }
}
