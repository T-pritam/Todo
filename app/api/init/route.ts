import { NextResponse } from "next/server";
import { initCron } from "@/lib/cron";

export const dynamic = "force-dynamic";

// GET /api/init — idempotently ensures the cron singleton is running.
// Called via the instrumentation hook on boot; also safe to hit manually.
export async function GET() {
  initCron();
  return NextResponse.json({ ok: true });
}
